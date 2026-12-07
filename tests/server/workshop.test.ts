import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse, InitResponse } from '../../src/shared/api';
import type { ConditionId } from '../../src/shared/race';
import { call, goodFinish } from './call';
import { advance, DAY, fakeChallenge, fakeRace, login, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

// A workshop condition is part of the day's challenge: the server serves it, scores a run on it, and refuses what the day does not allow (the Helper under
// "The helper is out"). The race core is the harness's stand-in here; the real generator's conditions are tested in tests/shared/race/conditions.test.ts.

const withCondition = (condition?: ConditionId): void => {
  fakeRace.challengeFor.mockImplementation((day, start) => ({ ...fakeChallenge(day, start), ...(condition ? { condition } : {}) }));
};

beforeEach(() => {
  resetWorld();
  openPost('t3_post1', 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the condition on the challenge', () => {
  it('is served with the day\'s challenge, so every player and the client see the same one', async () => {
    withCondition('low_lamp');
    login(1);
    const a = await call<InitResponse>('GET', '/api/init');
    login(2);
    const b = await call<InitResponse>('GET', '/api/init');
    expect(a.json.challenge.condition).toBe('low_lamp');
    expect(b.json.challenge.condition).toBe('low_lamp');
  });

  it('is absent on a day without one', async () => {
    withCondition();
    login(1);
    const a = await call<InitResponse>('GET', '/api/init');
    expect(a.json.challenge.condition).toBeUndefined();
  });

  it('cannot be picked by a client: a finish names no condition, and the score uses the day\'s own', async () => {
    withCondition('fog');
    login(1);
    await call('POST', '/api/race/start');
    advance(40_000);
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ condition: 'low_lamp' }));
    expect(r.status).toBe(200);
    expect(fakeRace.scoreRun).toHaveBeenLastCalledWith(expect.objectContaining({ challenge: expect.objectContaining({ condition: 'fog' }) }));
  });
});

describe('The helper is out', () => {
  it('refuses a finish that says the Helper was used, with a reason, and writes nothing for it', async () => {
    withCondition('no_helper');
    login(1);
    await call('POST', '/api/race/start');
    advance(40_000);
    const r = await call<ErrorResponse>('POST', '/api/race/finish', goodFinish({ helper: true }));
    expect(r.status).toBe(422);
    expect(r.json.error).toMatch(/helper is out/i);
    // the player can still finish the run without it
    const ok = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ helper: false }));
    expect(ok.status).toBe(200);
    expect(ok.json.card.ranked).toBe(true);
  });

  it('is no rule on any other day: the Helper is allowed, and costs its thrift points as ever', async () => {
    for (const condition of [undefined, 'low_lamp', 'fog', 'stiff_key', 'crowded_tray'] as const) {
      resetWorld();
      openPost('t3_post1', 'race', DAY);
      withCondition(condition);
      login(1);
      await call('POST', '/api/race/start');
      advance(40_000);
      const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ helper: true }));
      expect(r.status, String(condition)).toBe(200);
      expect(fakeRace.scoreRun).toHaveBeenLastCalledWith(expect.objectContaining({ helper: true }));
    }
  });
});
