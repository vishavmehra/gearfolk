import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishResponse, InitResponse, StartResponse } from '../../src/shared/api';
import type { SharpEyeResponse } from '../../src/shared/sharp-eye';
import { SHARP_EYE_BONUS } from '../../src/shared/sharp-eye';
import { challengeOf } from '../../src/server/core/challenge';
import { checkBuild } from '../../src/shared/race';
import { call } from './call';
import { advance, login, openPost, resetWorld } from './harness';

// Sharp Eye through the real core: the real generator picks the machine and the fault, the real checker accepts the fix, the real scorer scores it.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());

const MON = '2026-12-14';
const SUN = '2026-12-13';

/** A clean world at noon on the Monday, with the Monday's race post open. */
const fresh = (): void => {
  resetWorld(`${MON}T12:00:00.000Z`);
  openPost('t3_mon', 'race', MON);
};
beforeEach(fresh);
afterEach(() => vi.useRealTimers());

/** Player `n` guesses `id` (when given), starts, takes 60 s and finishes with the part that mends the day's machine. */
async function race(n: number, id?: string): Promise<FinishResponse> {
  const c = await challengeOf(MON);
  const fix = c.tray.find((t) => checkBuild(c, { [c.faultySocket]: t.partId }).ok)!.partId;
  login(n);
  if (id) expect((await call('POST', '/api/sharp-eye', { pick: id })).status).toBe(200);
  expect((await call<StartResponse>('POST', '/api/race/start')).json.ranked).toBe(true);
  advance(60_000);
  const r = await call<FinishResponse>('POST', '/api/race/finish', { day: MON, build: { [c.faultySocket]: fix }, swaps: 1, runs: 1, helper: false });
  expect(r.status).toBe(200);
  return r.json;
}

describe('the day\'s real machine', () => {
  it('offers four sockets of it, the faulty one among them, and rewards the correct call by the capped bonus on top of the real score', async () => {
    const c = await challengeOf(MON);
    login(1);
    const state = (await call<SharpEyeResponse>('GET', '/api/sharp-eye')).json;
    expect(state.status).toBe('open');
    expect(state.options).toHaveLength(4);
    expect(state.options!.map((o) => o.id)).toContain(c.faultySocket);
    expect(JSON.stringify(state)).not.toContain(c.faultyPartId);

    const right = await race(1, c.faultySocket);
    fresh(); // the same day, as another player
    login(2);
    const wrongPick = (await call<SharpEyeResponse>('GET', '/api/sharp-eye')).json.options!.find((o) => o.id !== c.faultySocket)!.id;
    const wrong = await race(2, wrongPick);
    expect(right.card.sharpEye).toEqual({ called: true, bonus: SHARP_EYE_BONUS, answer: c.faultySocket });
    expect(wrong.card.sharpEye).toEqual({ called: false, bonus: 0, answer: c.faultySocket });
    expect(right.card.total - wrong.card.total).toBe(SHARP_EYE_BONUS); // the same 60 s run, the same fix: only the call differs
  });
});

describe('the real answer stays out of the inline card, and opening the workshop shuts the guess', () => {
  const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

  it('has no string anywhere in the inline init equal to the faulty socket or part, on every day of three weeks', async () => {
    for (let n = 0; n < 21; n++) {
      const d = new Date(Date.UTC(2026, 11, 14 + n));
      const day = d.toISOString().slice(0, 10);
      resetWorld(`${day}T12:00:00.000Z`);
      openPost(`t3_${day}`, 'race', day);
      login(1);
      const c = await challengeOf(day);
      const inline = (await call<InitResponse>('GET', '/api/init/inline')).json;
      expect(inline.challenge.faultySocket).toBe('');
      expect(inline.challenge.faultyPartId).toBe('');
      const seen = strings(inline);
      if (!c.grand) for (const secret of [c.faultySocket, c.faultyPartId]) expect(seen, `${day} ${secret}`).not.toContain(secret);
    }
  });

  it('refuses the guess after the real full init, and that run earns no bonus', async () => {
    const c = await challengeOf(MON);
    login(1);
    expect((await call<InitResponse>('GET', '/api/init')).json.challenge.faultySocket).toBe(c.faultySocket);
    expect((await call<SharpEyeResponse>('GET', '/api/sharp-eye')).json.status).toBe('locked');
    expect((await call('POST', '/api/sharp-eye', { pick: c.faultySocket })).status).toBe(409);
    expect((await race(1)).card.sharpEye).toBeUndefined();
  });
});

describe('a Sunday Grand Build', () => {
  it('has no Sharp Eye: there is no one faulty part', async () => {
    resetWorld(`${SUN}T12:00:00.000Z`);
    openPost('t3_sun', 'race', SUN);
    login(1);
    expect((await call<SharpEyeResponse>('GET', '/api/sharp-eye')).json).toEqual({ day: SUN, status: 'off' });
    expect((await call('POST', '/api/sharp-eye', { pick: 'arbor' })).status).toBe(409);
  });
});
