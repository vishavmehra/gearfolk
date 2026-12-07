import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse } from '../../src/shared/api';
import type { EncoreBoardResponse, EncoreStageResponse, EncoreStartResponse } from '../../src/shared/encore-api';
import { badgesOf } from '../../src/server/core/badges';
import { challengeOf } from '../../src/server/core/challenge';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { challengeFor, isGrandBuildDay } from '../../src/shared/race';
import { ENCORE_HELPER_MS, ENCORE_MAX_WRONG, ENCORE_WRONG_RUN_MS, encorePlan } from '../../src/shared/race/encore';
import type { EncoreStage } from '../../src/shared/race/encore';
import { call } from './call';
import { advance, fake, keysWithoutTtl, login, logout, openPost, resetWorld, uidOf } from './harness';

// Encore through the real race core (the real generator, checker and scorer; only the Devvit services are fake): refused before the ranked finish, every stage judged by
// `checkBuild`, the best time of the day kept, every key expiring within 30 days.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());

const noon = (day: string): string => `${day}T12:00:00.000Z`;
const dayAt = (i: number): string => new Date(Date.UTC(2026, 11, 8 + i)).toISOString().slice(0, 10);

/** The first day from Dec 8 whose Encore has `want` (default: three different sockets), so a stage's fix cannot also mend another stage. */
function pickDay(want: (plan: EncoreStage[]) => boolean = (p) => new Set(p.map((s) => s.fault.socket)).size === 3): string {
  for (let i = 0; i < 90; i++) {
    const day = dayAt(i);
    const plan = isGrandBuildDay(day) ? null : encorePlan(challengeFor(day, day));
    if (plan && want(plan)) return day;
  }
  throw new Error('no suitable day');
}
const DAY = pickDay();
const PLAN = encorePlan(challengeFor(DAY, DAY))!;
const fixOf = (s: EncoreStage): Record<string, string> => ({ [s.fault.socket]: getBlueprint(s.challenge.machine)!.intended[s.fault.socket] });
const stageBody = (n: number, over: Record<string, unknown> = {}) => ({ day: DAY, stage: n, build: fixOf(PLAN[n - 1]), wrongRuns: 0, helpers: 0, ...over });

/** Player `n` makes today's ranked finish with the real fix, `ms` after the start. */
async function rankedFinish(n: number, ms = 30_000, day = DAY): Promise<void> {
  const c = await challengeOf(day);
  login(n);
  await call('POST', '/api/race/start');
  advance(ms);
  const done = await call<FinishResponse>('POST', '/api/race/finish', { day, build: { [c.faultySocket]: getBlueprint(c.machine)!.intended[c.faultySocket] }, swaps: 1, runs: 1, helper: false });
  expect(done.json.card.ranked, 'the ranked finish went through').toBe(true);
}

/** Player `n` (already finished today) plays a whole Encore, `gaps` milliseconds before each stage. */
async function playEncore(n: number, gaps: [number, number, number], over: Record<string, unknown> = {}): Promise<EncoreStageResponse> {
  login(n);
  expect((await call<EncoreStartResponse>('POST', '/api/encore/start')).status).toBe(200);
  let last!: EncoreStageResponse;
  for (const [i, gap] of gaps.entries()) {
    advance(gap);
    last = (await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(i + 1, i === 2 ? over : {}))).json;
  }
  return last;
}

beforeEach(() => {
  resetWorld(noon(DAY));
  openPost('t3_encore', 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the day for these tests', () => {
  it('has an Encore of three different faults, and is not a Grand Build Sunday', () => {
    expect(PLAN).toHaveLength(3);
    expect(isGrandBuildDay(DAY)).toBe(false);
  });
});

describe('POST /api/encore/start', () => {
  it('is refused until the ranked finish, and writes nothing', async () => {
    login(1);
    const before = fake.redis.size();
    const r = await call<ErrorResponse>('POST', '/api/encore/start');
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/finish today's ranked repair first/);
    expect(fake.redis.size()).toBe(before);
    const stage = await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(1));
    expect(stage.status).toBe(403);
  });

  it('is refused when the practice run is the only one: a ranked card must exist', async () => {
    login(1);
    const c = await challengeOf(DAY);
    // No start stamp, so the finish is a 409 and no ranked card is stored: the player has not finished a ranked run.
    const fin = await call('POST', '/api/race/finish', { day: DAY, build: { [c.faultySocket]: getBlueprint(c.machine)!.intended[c.faultySocket] }, swaps: 1, runs: 1, helper: false });
    expect(fin.status).toBe(409);
    expect((await call('POST', '/api/encore/start')).status).toBe(403);
  });

  it('answers 401 logged out', async () => {
    logout();
    expect((await call('POST', '/api/encore/start')).status).toBe(401);
    expect((await call('POST', '/api/encore/stage', stageBody(1))).status).toBe(401);
  });

  it('stamps the server clock after the ranked finish, and a second start begins again', async () => {
    await rankedFinish(1);
    const t0 = Date.now();
    const r = await call<EncoreStartResponse>('POST', '/api/encore/start');
    expect(r.json).toEqual({ ranked: true, startedAt: t0 });
    await call('POST', '/api/encore/stage', stageBody(1));
    advance(5_000);
    const again = await call<EncoreStartResponse>('POST', '/api/encore/start');
    expect(again.json.startedAt).toBe(t0 + 5_000);
    const attempt = await fake.redis.hGetAll(`encrun:${DAY}:${uidOf(1)}`);
    expect(attempt).toMatchObject({ start: String(t0 + 5_000), stage: '0' });
  });

  it('is refused on a past day (an Encore is ranked only on the day it is set), on a Grand Build Sunday and on a machine with no Encore', async () => {
    await rankedFinish(1);
    openPost('t3_old', 'race', '2026-12-07');
    expect((await call<ErrorResponse>('POST', '/api/encore/start')).status).toBe(409);
    const sunday = '2026-12-13';
    resetWorld(noon(sunday));
    openPost('t3_sun', 'race', sunday);
    login(1);
    expect((await call<ErrorResponse>('POST', '/api/encore/start')).json.error).toMatch(/no Encore today/);
    // A gazette post is no race.
    openPost('t3_gaz', 'gazette', DAY);
    expect((await call<ErrorResponse>('POST', '/api/encore/start')).status).toBe(409);
    // A machine whose pool has under three other faults (the belfry) has none.
    let belfry: string | undefined;
    for (let i = 0; i < 60 && !belfry; i++) if (!isGrandBuildDay(dayAt(i)) && challengeFor(dayAt(i), dayAt(i)).machine === 'belfry') belfry = dayAt(i);
    expect(belfry, 'a belfry day within 60 days').toBeDefined();
    resetWorld(noon(belfry!));
    openPost('t3_belfry', 'race', belfry!);
    await rankedFinish(1, 30_000, belfry!);
    expect((await call<ErrorResponse>('POST', '/api/encore/start')).status).toBe(409);
  });
});

describe('POST /api/encore/stage', () => {
  beforeEach(async () => {
    await rankedFinish(1);
    await call('POST', '/api/encore/start');
  });

  it('accepts the stages in order, each judged by the checker, and the third ends the attempt on the server\'s clock', async () => {
    const t0 = Date.now();
    advance(10_000);
    expect((await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(1))).json).toEqual({ stage: 1, done: false });
    advance(12_000);
    expect((await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(2))).json).toEqual({ stage: 2, done: false });
    advance(8_000);
    const last = await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(3));
    expect(last.status).toBe(200);
    expect(last.json).toEqual({ stage: 3, done: true, ms: 30_000, best: 30_000, rank: 1, improved: true, newBadges: ['encore'] });
    expect(Date.now() - t0).toBe(30_000);
  });

  it('refuses a build that does not mend that stage (422) and does not move on', async () => {
    const faulty = PLAN[0].fault;
    const wrong = await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(1, { build: { [faulty.socket]: faulty.faultyPartId } }));
    expect(wrong.status).toBe(422);
    expect(wrong.json.reason).toBe('not_running');
    expect((await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(1, { build: { not_a_socket: 'x' } }))).json.reason).toBe('socket');
    expect((await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(1, { build: { [faulty.socket]: 'no_such_part' } }))).json.reason).toBe('part');
    expect(await fake.redis.hGet(`encrun:${DAY}:${uidOf(1)}`, 'stage')).toBe('0');
    // The build that mended stage 1 does not mend stage 2: its own fault is still in the machine.
    await call('POST', '/api/encore/stage', stageBody(1));
    const stale = await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(2, { build: fixOf(PLAN[0]) }));
    expect(stale.status).toBe(422);
    expect((await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(2))).json).toEqual({ stage: 2, done: false });
  });

  it('refuses a stage out of order, and a stage before the start', async () => {
    expect((await call('POST', '/api/encore/stage', stageBody(2))).status).toBe(409);
    expect((await call('POST', '/api/encore/stage', stageBody(3))).status).toBe(409);
    await call('POST', '/api/encore/stage', stageBody(1));
    expect((await call('POST', '/api/encore/stage', stageBody(3))).status).toBe(409);
    login(2);
    await rankedFinish(2);
    expect((await call<ErrorResponse>('POST', '/api/encore/stage', stageBody(1))).json.error).toMatch(/start the Encore/); // player 2 never started: player 1's attempt is not theirs
  });

  it('answers 400 for a body that is not a stage, and 409 for another day', async () => {
    for (const bad of [{ ...stageBody(1), stage: 0 }, { ...stageBody(1), stage: 4 }, { ...stageBody(1), stage: 1.5 }, { ...stageBody(1), stage: '1' }, { ...stageBody(1), day: 'today' }, { ...stageBody(1), build: [] }, { ...stageBody(1), build: { s: 3 } }]) {
      expect((await call('POST', '/api/encore/stage', bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await call('POST', '/api/encore/stage', 'not json')).status).toBe(400);
    expect((await call('POST', '/api/encore/stage', stageBody(1, { day: '2026-12-07' }))).status).toBe(409);
  });

  it('answers a repeat of the stage just accepted again, without a second write', async () => {
    await call('POST', '/api/encore/stage', stageBody(1));
    expect((await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(1))).json).toEqual({ stage: 1, done: false });
    await call('POST', '/api/encore/stage', stageBody(2));
    advance(20_000);
    const first = (await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(3))).json;
    advance(60_000);
    const repeat = (await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(3))).json;
    expect(repeat).toEqual(first);
    expect(await fake.redis.zCard(`enc:${DAY}`)).toBe(1);
  });
});

describe('the time', () => {
  it('adds ten seconds for each wrong Run and thirty for each Helper call, and clamps what a client may claim', async () => {
    await rankedFinish(1);
    const r = await playEncore(1, [5_000, 5_000, 5_000], { wrongRuns: 2, helpers: 1 });
    expect(r.ms).toBe(15_000 + 2 * ENCORE_WRONG_RUN_MS + ENCORE_HELPER_MS);
    await rankedFinish(2);
    const wild = await playEncore(2, [1_000, 1_000, 1_000], { wrongRuns: 99_999, helpers: 0 });
    expect(wild.ms).toBe(3_000 + ENCORE_MAX_WRONG * ENCORE_WRONG_RUN_MS);
  });

  it('only ever grows: a later stage that names fewer penalties keeps the earlier count', async () => {
    await rankedFinish(1);
    await call('POST', '/api/encore/start');
    advance(1_000);
    await call('POST', '/api/encore/stage', stageBody(1, { wrongRuns: 3 }));
    await call('POST', '/api/encore/stage', stageBody(2, { wrongRuns: 0 }));
    const last = await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(3, { wrongRuns: 1 }));
    expect(last.json.ms).toBe(1_000 + 3 * ENCORE_WRONG_RUN_MS);
  });
});

describe('the best time of the day', () => {
  it('keeps the fastest attempt per player: a slower one is not on the board, a faster one replaces it', async () => {
    await rankedFinish(1);
    const first = await playEncore(1, [20_000, 20_000, 20_000]);
    expect(first).toMatchObject({ ms: 60_000, best: 60_000, rank: 1, improved: true });
    const slower = await playEncore(1, [30_000, 30_000, 30_000]);
    expect(slower).toMatchObject({ ms: 90_000, best: 60_000, rank: 1, improved: false });
    const faster = await playEncore(1, [10_000, 10_000, 10_000]);
    expect(faster).toMatchObject({ ms: 30_000, best: 30_000, rank: 1, improved: true });
    const board = (await call<EncoreBoardResponse>('GET', `/api/encore/board?day=${DAY}`)).json;
    expect(board.rows).toEqual([{ rank: 1, name: 'player1', ms: 30_000 }]);
    expect(board.racers).toBe(1);
  });

  it('ranks the players against each other, fastest first, with ties kept apart by the player', async () => {
    for (const [n, gap] of [[1, 30_000], [2, 10_000], [3, 20_000]] as const) {
      await rankedFinish(n);
      await playEncore(n, [gap, 0, 0]);
    }
    login(2);
    const board = (await call<EncoreBoardResponse>('GET', `/api/encore/board?day=${DAY}`)).json;
    expect(board.rows.map((r) => [r.rank, r.name, r.ms])).toEqual([[1, 'player2', 10_000], [2, 'player3', 20_000], [3, 'player1', 30_000]]);
    expect(board.me).toEqual({ rank: 1, name: 'player2', ms: 10_000 });
  });

  it('shows the top ten and the viewer\'s own row below them', async () => {
    for (let n = 1; n <= 12; n++) {
      await rankedFinish(n);
      await playEncore(n, [n * 1_000, 0, 0]);
    }
    login(12);
    const board = (await call<EncoreBoardResponse>('GET', `/api/encore/board?day=${DAY}`)).json;
    expect(board.rows).toHaveLength(10);
    expect(board.rows[0]).toMatchObject({ rank: 1, name: 'player1' });
    expect(board.rows[9]).toMatchObject({ rank: 10, name: 'player10' });
    expect(board.me).toEqual({ rank: 12, name: 'player12', ms: 12_000 });
    expect(board.racers).toBe(12);
    logout();
    const guest = (await call<EncoreBoardResponse>('GET', `/api/encore/board?day=${DAY}`)).json;
    expect(guest.me).toBeUndefined();
    expect(guest.rows).toHaveLength(10);
  });

  it('answers an empty board for a day nobody played, and 400 for a bad day', async () => {
    expect((await call<EncoreBoardResponse>('GET', '/api/encore/board?day=2026-11-01')).json).toEqual({ day: '2026-11-01', rows: [], racers: 0 });
    expect((await call('GET', '/api/encore/board?day=soon')).status).toBe(400);
  });
});

describe('the Encore badge of the cabinet', () => {
  it('is earned by a completed ranked Encore: named in the answer to the third stage, held in the cabinet, and not said again by a repeat attempt', async () => {
    await rankedFinish(1);
    const first = await playEncore(1, [5_000, 5_000, 5_000]);
    expect(first.newBadges).toEqual(['encore']);
    expect(await badgesOf(uidOf(1))).toMatchObject({ encore: DAY });
    const again = await playEncore(1, [4_000, 4_000, 4_000]);
    expect(again.newBadges).toBeUndefined();
  });

  it('is not earned before the third stage', async () => {
    await rankedFinish(1);
    login(1);
    await call('POST', '/api/encore/start');
    advance(5_000);
    const one = await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(1));
    const two = await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(2));
    expect(one.json.newBadges).toBeUndefined();
    expect(two.json.newBadges).toBeUndefined();
    expect(await badgesOf(uidOf(1))).not.toHaveProperty('encore');
  });

  it('says so again when the third stage is asked for again (a lost answer), and never awards twice', async () => {
    await rankedFinish(1);
    const first = await playEncore(1, [5_000, 5_000, 5_000]);
    const repeat = (await call<EncoreStageResponse>('POST', '/api/encore/stage', stageBody(3))).json;
    expect(repeat).toEqual(first);
    expect(repeat.newBadges).toEqual(['encore']);
  });

  it('never costs the player the Encore when the cabinet cannot be written', async () => {
    await rankedFinish(1);
    const real = fake.redis.hSetNX.bind(fake.redis);
    vi.spyOn(fake.redis, 'hSetNX').mockImplementation(async (key, field, value) => {
      if (key.startsWith('cabinet:')) throw new Error('cabinet store down');
      return real(key, field, value);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const done = await playEncore(1, [5_000, 5_000, 5_000]);
    expect(done).toMatchObject({ done: true, ms: 15_000, rank: 1, improved: true });
    expect(done.newBadges).toBeUndefined();
  });
});

describe('what is kept', () => {
  it('lets every Encore key expire within 30 days, and none holds more than the attempt and the best time', async () => {
    await rankedFinish(1);
    await playEncore(1, [1_000, 1_000, 1_000]);
    expect(keysWithoutTtl()).toEqual([]);
    expect(fake.redis.ttl.get(`enc:${DAY}`)).toBe(2_592_000);
    expect(fake.redis.ttl.get(`encrun:${DAY}:${uidOf(1)}`)).toBe(2_592_000);
    const attempt = await fake.redis.hGetAll(`encrun:${DAY}:${uidOf(1)}`);
    expect(Object.keys(attempt).sort()).toEqual(['badge', 'helpers', 'improved', 'ms', 'stage', 'start', 'wrong']);
  });
});
