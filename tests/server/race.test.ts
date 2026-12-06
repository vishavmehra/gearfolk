import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse, StartResponse } from '../../src/shared/api';
import { call, goodFinish, playRanked } from './call';
import { advance, at, DAY, fake, fakeRace, login, logout, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

beforeEach(() => {
  resetWorld();
  openPost('t3_post1', 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('POST /api/race/start', () => {
  it('is idempotent through hSetNX and keeps the first stamp', async () => {
    login(1);
    const spy = vi.spyOn(fake.redis, 'hSetNX');
    const first = await call<StartResponse>('POST', '/api/race/start');
    const t0 = Date.now();
    advance(5000);
    const second = await call<StartResponse>('POST', '/api/race/start');
    expect(first.json).toEqual({ ranked: true, startedAt: t0 });
    expect(second.json).toEqual({ ranked: true, startedAt: t0 });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'start')).toBe(String(t0));
  });

  it('is not ranked for a past day, and writes nothing', async () => {
    openPost('t3_old', 'race', '2026-12-07');
    login(1);
    const r = await call<StartResponse>('POST', '/api/race/start');
    expect(r.json).toEqual({ ranked: false });
    expect(fake.redis.size()).toBe(0);
  });

  it('is not ranked once the player already has a ranked run', async () => {
    await playRanked(1, 30_000);
    const r = await call<StartResponse>('POST', '/api/race/start');
    expect(r.json.ranked).toBe(false);
  });
});

describe('logged out', () => {
  it('start and finish write nothing and finish is a scored practice run', async () => {
    logout();
    const s = await call<StartResponse>('POST', '/api/race/start');
    expect(s.json).toEqual({ ranked: false });
    const f = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ actions: [{ t: 41_000, kind: 'run' }] }));
    expect(f.status).toBe(200);
    expect(f.json.card).toMatchObject({ ranked: false, practice: true, fix: 300, ms: 41_000 });
    expect(f.json.card.rank).toBeUndefined();
    expect(fake.redis.size()).toBe(0);
    expect(fake.realtime.sent).toHaveLength(0);
  });
});

describe('clientMs', () => {
  it('times a logged-out run, clamped to 1 s .. 1 h, and a missing or bad figure falls back', async () => {
    logout();
    const ms = async (clientMs: unknown, over: Record<string, unknown> = {}): Promise<number> =>
      (await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ clientMs, ...over }))).json.card.ms;
    expect(await ms(41_234)).toBe(41_234);
    expect(await ms(3)).toBe(1_000);
    expect(await ms(9_999_999)).toBe(3_600_000);
    expect(await ms(Number.NaN)).toBe(600_000); // JSON turns NaN into null: no figure, no actions
    expect(await ms('fast', { actions: [{ t: 7_000, kind: 'run' }] })).toBe(7_000); // not a number: the last action times it
    expect(await ms(12_000, { actions: [{ t: 7_000, kind: 'run' }] })).toBe(12_000); // the figure wins over the actions
  });

  it('times a logged-in practice run on a past day too', async () => {
    openPost('t3_old', 'race', '2026-12-07');
    login(1);
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ day: '2026-12-07', clientMs: 55_000 }));
    expect(r.json.card).toMatchObject({ practice: true, ranked: false, ms: 55_000 });
  });

  it('never times a ranked run: the server stamps do', async () => {
    login(1);
    await call('POST', '/api/race/start');
    advance(41_230);
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ clientMs: 5_000 }));
    expect(r.json.card).toMatchObject({ ranked: true, ms: 41_230 });
  });
});

describe('POST /api/race/finish', () => {
  it('answers 409 when the race was never started', async () => {
    login(1);
    const r = await call<ErrorResponse>('POST', '/api/race/finish', goodFinish());
    expect(r.status).toBe(409);
    expect(fake.redis.size()).toBe(0);
  });

  it('times the run from the server stamps only and ranks it', async () => {
    login(1);
    await call('POST', '/api/race/start');
    advance(41_230);
    // the client claims 1 ms: it is ignored
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ actions: [{ t: 1, kind: 'run' }] }));
    expect(r.status).toBe(200);
    expect(r.json.card).toMatchObject({ ranked: true, practice: false, ms: 41_230, rank: 1 });
    expect(r.json.board[0]).toMatchObject({ rank: 1, name: 'player1', ms: 41_230, total: r.json.card.total });
    expect(r.json.live).toEqual({ racers: 1, bestMs: 41_230 });
    expect(fakeRace.scoreRun).toHaveBeenCalledWith(expect.objectContaining({ ms: 41_230 }));
  });

  it('refuses a build that does not run with 422 and stores nothing', async () => {
    login(1);
    await call('POST', '/api/race/start');
    advance(10_000);
    const keysBefore = fake.redis.keys().sort();
    const bad = await call<ErrorResponse>('POST', '/api/race/finish', goodFinish({ build: { s1: 'p_bad' } }));
    expect(bad.status).toBe(422);
    expect(bad.json.reason).toBe('not_running');
    expect(fake.redis.keys().sort()).toEqual(keysBefore);
    expect(await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'finish')).toBeUndefined();
    expect(await fake.redis.zCard(`lb:${DAY}`)).toBe(0);
    // the player can fix the build and finish; the clock kept running from the first stamp
    const ok = await call<FinishResponse>('POST', '/api/race/finish', goodFinish());
    expect(ok.json.card).toMatchObject({ ranked: true, ms: 10_000 });
  });

  it('returns the stored card on a second finish and leaves the board unchanged', async () => {
    const first = await playRanked(1, 41_000);
    const snapshot = JSON.stringify([...fake.redis.zsets.entries()].map(([k, z]) => [k, [...z]]));
    advance(60_000);
    const second = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ swaps: 9 }));
    expect(second.status).toBe(200);
    expect(second.json.card).toEqual(first.json.card);
    expect(JSON.stringify([...fake.redis.zsets.entries()].map(([k, z]) => [k, [...z]]))).toBe(snapshot);
    expect(second.json.live.racers).toBe(1);
  });

  it('treats a day that is not today as practice and writes nothing', async () => {
    openPost('t3_old', 'race', '2026-12-07');
    login(1);
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ day: '2026-12-07' }));
    expect(r.json.card).toMatchObject({ ranked: false, practice: true });
    expect(fake.redis.size()).toBe(0);
  });

  it('treats a body day that differs from the post day as practice', async () => {
    login(1);
    await call('POST', '/api/race/start');
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ day: '2026-12-01' }));
    expect(r.json.card.practice).toBe(true);
    expect(await fake.redis.zCard(`lb:${DAY}`)).toBe(0);
  });

  it('stops ranking when midnight passes before the finish', async () => {
    login(1);
    at(`${DAY}T23:59:00.000Z`);
    await call('POST', '/api/race/start');
    advance(90_000);
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish());
    expect(r.json.card).toMatchObject({ ranked: false, practice: true });
  });

  it('rejects malformed bodies', async () => {
    login(1);
    await call('POST', '/api/race/start');
    expect((await call('POST', '/api/race/finish', 'not json')).status).toBe(400);
    expect((await call('POST', '/api/race/finish', goodFinish({ day: 'tomorrow' }))).status).toBe(400);
    expect((await call('POST', '/api/race/finish', goodFinish({ build: { s1: 5 } }))).status).toBe(400);
    expect((await call('POST', '/api/race/finish', goodFinish({ build: 'x' }))).status).toBe(400);
    expect((await call('POST', '/api/race/finish', { ...goodFinish(), pad: 'x'.repeat(17_000) })).status).toBe(413);
  });

  it('clamps the counters and keeps at most 4 KB of well-formed actions', async () => {
    login(1);
    await call('POST', '/api/race/start');
    advance(20_000);
    const actions = [
      ...Array.from({ length: 150 }, (_, i) => ({ t: i, kind: 'seat', partId: `part_${i}_${'x'.repeat(12)}`, socket: 's1' })),
      { t: -5, kind: 'run' },
      { t: 1, kind: 'dance' },
    ];
    const r = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ swaps: 1e9, runs: -4, helper: 'yes', actions }));
    expect(r.status).toBe(200);
    expect(fakeRace.scoreRun).toHaveBeenLastCalledWith(expect.objectContaining({ swaps: 200, runs: 0, helper: false }));
    const stored = JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'actions')) ?? '[]') as { kind: string }[];
    expect(stored.length).toBeGreaterThan(0);
    expect(JSON.stringify(stored).length).toBeLessThanOrEqual(4096);
    expect(stored.every((a) => a.kind === 'seat')).toBe(true);
  });
});
