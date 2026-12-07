import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse } from '../../src/shared/api';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { CLEAN_BONUS, grandChallenge, grandSockets, parFor } from '../../src/shared/race';
import { call } from './call';
import { advance, login, openPost, resetWorld } from './harness';

// A Sunday Grand Build has one par for the whole build, the sum of its stages, and its medals and Clean Repair bonus work as a repair's do (the real core, fake Devvit services).

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());

const SUN = '2026-12-13';
const bp = getBlueprint('music_box')!;
const WHOLE: Record<string, string> = Object.fromEntries(grandSockets().map((id) => [id, bp.intended[id]]));
const PAR = 190_000;

beforeEach(() => {
  resetWorld(`${SUN}T12:00:00.000Z`);
  openPost('t3_grand', 'race', SUN);
});
afterEach(() => vi.useRealTimers());

const run = async (n: number, ms: number, over: Record<string, unknown> = {}) => {
  login(n);
  await call('POST', '/api/race/start');
  advance(ms);
  return (await call<FinishResponse & ErrorResponse>('POST', '/api/race/finish', { day: SUN, build: WHOLE, swaps: 0, runs: 1, helper: false, ...over })).json.card;
};

describe('Grand Build Sunday', () => {
  it('has the sum of its seven stages for a par: 7 x 8 s, twelve parts at 10 s and 15 s to wind and Run, to the 5 s', () => {
    expect(parFor(grandChallenge(SUN, '2026-12-06'))).toBe(PAR);
  });

  it('awards Gold to par, Silver within 1.5 times par and Bronze after, from the server\'s time', async () => {
    expect(await run(1, 150_000)).toMatchObject({ par: PAR, medal: 'gold' });
    expect(await run(2, 190_000)).toMatchObject({ medal: 'gold' });
    expect(await run(3, 250_000)).toMatchObject({ medal: 'silver' });
    expect(await run(4, 285_000)).toMatchObject({ medal: 'silver' });
    expect(await run(5, 285_001)).toMatchObject({ medal: 'bronze' });
  });

  it('adds the same Clean Repair bonus, and the total can pass 800 by exactly that bonus', async () => {
    const plain = await run(1, 150_000);
    const clean = await run(2, 150_000, { xrays: 0 });
    expect(plain.clean).toBeUndefined();
    expect(clean.clean).toBe(CLEAN_BONUS);
    expect(clean.total).toBe(plain.total + CLEAN_BONUS);
    expect(clean.total).toBeLessThanOrEqual(800 + CLEAN_BONUS);
    expect((await run(3, 150_000, { xrays: 0, helper: true })).clean).toBeUndefined();
  });
});
