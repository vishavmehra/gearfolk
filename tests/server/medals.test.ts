import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command, FinishResponse } from '../../src/shared/api';
import { CLEAN_BONUS } from '../../src/shared/race';
import { call, goodFinish, playRanked } from './call';
import { DAY, fake, fakeScore, logout, openPost, resetWorld, uidOf } from './harness';

// Medals and the Clean Repair bonus through the server: the card the server lays over a finish. The fake day is a Belfry repair with one socket and one tray part, so its
// par is the floor, 0:45 (the Speed row's full-marks time): Gold to 0:45, Silver to 1:07.5 and Bronze after.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const PAR = 45_000;

beforeEach(() => {
  resetWorld();
  openPost('t3_post1', 'race', DAY);
});
afterEach(() => vi.useRealTimers());

const card = async (n: number, ms: number, over: Record<string, unknown> = {}) => (await playRanked(n, ms, over)).json.card;
const act = (kind: 'helper' | 'run', t: number): Command => ({ t, kind });

describe('the medal', () => {
  it('is Gold, Silver or Bronze from the server\'s own time against the day\'s par, and the card carries the par', async () => {
    expect(await card(1, 30_000)).toMatchObject({ par: PAR, medal: 'gold', ms: 30_000 });
    expect(await card(2, PAR)).toMatchObject({ medal: 'gold' });
    expect(await card(3, 60_000)).toMatchObject({ medal: 'silver' });
    expect(await card(4, 67_500)).toMatchObject({ medal: 'silver' });
    expect(await card(5, 67_501)).toMatchObject({ medal: 'bronze' });
    expect(await card(6, 400_000)).toMatchObject({ medal: 'bronze' });
  });

  it('does not take a ranked run\'s time from the client: a 1-second clientMs on a 100-second run is still Bronze', async () => {
    expect(await card(1, 100_000, { clientMs: 1_000 })).toMatchObject({ ms: 100_000, medal: 'bronze' });
  });

  it('is earned by a practice run too, timed by the client\'s own figure, and a practice run writes nothing', async () => {
    logout();
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ clientMs: 40_000, xrays: 0 }));
    expect(r.json.card).toMatchObject({ practice: true, ranked: false, ms: 40_000, par: PAR, medal: 'gold', clean: CLEAN_BONUS });
    expect(fake.redis.size()).toBe(0);
  });

  it('is kept with the stored card: finishing again returns the first run\'s medal, and the board and the season hold its total', async () => {
    const first = await playRanked(1, 30_000, { xrays: 0 });
    const again = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ xrays: 0, helper: true }));
    expect(again.json.card).toMatchObject({ medal: 'gold', clean: CLEAN_BONUS, total: first.json.card.total });
    expect(await fake.redis.zScore(`lb:${DAY}`, uidOf(1))).toBeGreaterThan(first.json.card.total * 1_000_000 - 1);
  });
});

describe('the Clean Repair bonus', () => {
  const base = (ms: number, swaps = 1): number => fakeScore({ ms, swaps, runs: 1, helper: false } as never).total;

  it('is a fixed 50 points for a finish that reports no X-ray, no Helper and one Run, and it is in the total and on the board', async () => {
    const c = await card(1, 30_000, { xrays: 0 });
    expect(c.clean).toBe(CLEAN_BONUS);
    expect(c.total).toBe(base(30_000) + CLEAN_BONUS);
    expect(c.total).toBeLessThanOrEqual(base(30_000) + 50); // the cap
    const board = (await call<{ board: Array<{ total: number }> }>('GET', '/api/board')).json.board;
    expect(board[0].total).toBe(c.total);
  });

  it('is not earned by a request that reports no X-ray count at all: no report, no bonus', async () => {
    const c = await card(1, 30_000);
    expect(c.clean).toBeUndefined();
    expect(c.total).toBe(base(30_000));
    expect(c.medal).toBe('gold'); // the medal needs no report
  });

  it('is lost to the X-ray, the Helper and a wrong Run, as the client reports them', async () => {
    expect((await card(1, 30_000, { xrays: 1 })).clean).toBeUndefined();
    expect((await card(2, 30_000, { xrays: 0, helper: true })).clean).toBeUndefined();
    expect((await card(3, 30_000, { xrays: 0, runs: 2 })).clean).toBeUndefined();
    expect((await card(4, 30_000, { xrays: 0, runs: 3, helper: true })).clean).toBeUndefined();
  });

  it('cannot be reported past the record: a lens, a Helper press or two Runs in the actions spoil a clean report', async () => {
    expect((await card(1, 30_000, { xrays: 0, actions: [{ t: 2_000, kind: 'xray', on: true }] })).clean).toBeUndefined();
    expect((await card(2, 30_000, { xrays: 0, actions: [act('helper', 3_000)] })).clean).toBeUndefined();
    expect((await card(3, 30_000, { xrays: 0, runs: 1, actions: [act('run', 3_000), act('run', 9_000)] })).clean).toBeUndefined();
    // the same press reported twice in 250 ms is one Run, as on the client
    expect((await card(4, 30_000, { xrays: 0, runs: 1, actions: [act('run', 3_000), act('run', 3_100)] })).clean).toBe(CLEAN_BONUS);
    // an X-ray that was switched off again was still used
    expect((await card(5, 30_000, { xrays: 0, actions: [{ t: 1, kind: 'xray', on: true }, { t: 2, kind: 'xray', on: false }] })).clean).toBeUndefined();
  });

  it('never takes a bonus, a medal or a total from the request', async () => {
    const c = await card(1, 100_000, { xrays: 1, clean: 9_999, bonus: 500, total: 99_999, medal: 'gold', par: 1, rank: 1 });
    expect(c).toMatchObject({ medal: 'bronze', par: PAR });
    expect(c.clean).toBeUndefined();
    expect(c.total).toBe(base(100_000));
    const d = await card(2, 100_000, { xrays: 0, clean: 9_999, bonus: 500, total: 99_999 });
    expect(d.clean).toBe(CLEAN_BONUS);
    expect(d.total).toBe(base(100_000) + CLEAN_BONUS);
  });

  it('survives bad X-ray figures: a huge, negative, fractional or text count is clamped or ignored, and is never a free bonus', async () => {
    expect((await card(1, 30_000, { xrays: 1e9 })).clean).toBeUndefined();
    expect((await card(2, 30_000, { xrays: -4 })).clean).toBe(CLEAN_BONUS); // clamped to 0 like every other count
    expect((await card(3, 30_000, { xrays: 0.9 })).clean).toBe(CLEAN_BONUS); // truncated to 0
    expect((await card(4, 30_000, { xrays: 'none' })).clean).toBeUndefined(); // not a number: nothing reported
    expect((await card(5, 30_000, { xrays: null })).clean).toBeUndefined();
  });

  it('is kept in the stored card the close and the badges read', async () => {
    await playRanked(1, 30_000, { xrays: 0 });
    const stored = JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'card')) ?? '{}') as { clean?: number; medal?: string; par?: number };
    expect(stored).toMatchObject({ clean: CLEAN_BONUS, medal: 'gold', par: PAR });
  });
});
