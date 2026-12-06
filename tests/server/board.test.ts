import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardResponse, FinishMessage, FinishResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { flairText } from '../../src/shared/flair';
import { blankUser, daysAt, recordRankedDay, shownStreak } from '../../src/server/core/user';
import { call, goodFinish, playRanked } from './call';
import { advance, at, DAY, fake, fakeRace, keysWithoutTtl, login, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

beforeEach(() => {
  resetWorld();
  openPost('t3_post1', 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('board ordering', () => {
  it('puts the higher total first and lets the faster time break a tie', async () => {
    await playRanked(1, 60_000); // total 300+190+100+85 = 675
    await playRanked(2, 20_000, { swaps: 0 }); // 300+230+100+100 = 730
    await playRanked(3, 40_700); // 300+210+100+85 = 695
    // the same total as player 3 (the speed points tie inside one second): the faster time wins, the slower loses
    await playRanked(4, 40_100);
    await playRanked(5, 40_900);
    const r = await call<BoardResponse>('GET', `/api/board?day=${DAY}`);
    expect(r.json.board.map((b) => b.name)).toEqual(['player2', 'player4', 'player3', 'player5', 'player1']);
    expect(r.json.board.map((b) => b.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(r.json.board[1]).toMatchObject({ total: 695, ms: 40_100 });
    expect(r.json.board[2]).toMatchObject({ total: 695, ms: 40_700 });
    expect(r.json.live).toEqual({ racers: 5, bestMs: 20_000 });
  });

  it('reports the rank of the player who just finished', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    const r = await playRanked(2, 50_000);
    expect(r.json.card.rank).toBe(2);
    expect(r.json.board).toHaveLength(2);
  });

  it('defaults the board to today and refuses a malformed day', async () => {
    await playRanked(1, 30_000);
    expect(((await call<BoardResponse>('GET', '/api/board')).json).board).toHaveLength(1);
    expect((await call('GET', '/api/board?day=soon')).status).toBe(400);
    expect(((await call<BoardResponse>('GET', '/api/board?day=2026-12-01')).json).board).toEqual([]);
  });
});

describe('streaks', () => {
  it('increments on consecutive days, resets after a gap and is not counted twice in a day', () => {
    let u = blankUser('a');
    u = recordRankedDay(u, '2026-12-01', 500);
    expect(u).toMatchObject({ streak: 1, last: '2026-12-01', best: 500, daysRaced: 1 });
    u = recordRankedDay(u, '2026-12-01', 900); // same day again: only the best moves
    expect(u).toMatchObject({ streak: 1, best: 900, daysRaced: 1, seasonTotal: 500 });
    u = recordRankedDay(u, '2026-12-02', 400);
    u = recordRankedDay(u, '2026-12-03', 400);
    expect(u).toMatchObject({ streak: 3, longest: 3, best: 900 });
    u = recordRankedDay(u, '2026-12-06', 400); // two days missed
    expect(u).toMatchObject({ streak: 1, longest: 3, last: '2026-12-06' });
    expect(u.days).toBe('00000000111001'); // the 1st-3rd slid left by three days, then the 6th
  });

  it('keeps the last 14 days as a rolling window and shows a streak only while it is alive', () => {
    let u = recordRankedDay(blankUser('a'), '2026-12-01', 1);
    u = recordRankedDay(u, '2026-12-02', 1);
    expect(u.days).toBe('00000000000011');
    expect(daysAt(u, '2026-12-02')).toBe('00000000000011');
    expect(daysAt(u, '2026-12-04')).toBe('00000000001100');
    expect(daysAt(u, '2027-02-01')).toBe('0'.repeat(14));
    expect(shownStreak(u, '2026-12-03')).toBe(2); // yesterday still counts
    expect(shownStreak(u, '2026-12-04')).toBe(0);
    expect(shownStreak(null, '2026-12-04')).toBe(0);
    expect(flairText(4)).toBe('Gearfolk 4-day streak');
    expect(flairText(0)).toBe('Gearfolk apprentice');
  });

  it('counts a streak across real finishes on consecutive days and never twice in one day', async () => {
    for (let i = 0; i < 3; i++) {
      const day = addDays(DAY, i);
      at(`${day}T10:00:00.000Z`);
      openPost(`t3_day${i}`, 'race', day);
      await playRanked(1, 30_000, { day });
      // a second finish the same day (a practice replay) changes nothing
      await call('POST', '/api/race/finish', goodFinish({ day }));
    }
    const h = await fake.redis.hGetAll(`user:${uidOf(1)}`);
    expect(h).toMatchObject({ streak: '3', last: addDays(DAY, 2), daysRaced: '3', longest: '3' });
    at(`${addDays(DAY, 5)}T10:00:00.000Z`);
    openPost('t3_day5', 'race', addDays(DAY, 5));
    login(1);
    const init = await call<{ user: { streak: number } }>('GET', '/api/init');
    expect(init.json.user.streak).toBe(0); // the streak lapsed
  });
});

describe('realtime', () => {
  const msgs = () => fake.realtime.sent.map((s) => s.msg as FinishMessage);

  it('sends at most one message a second, on the day channel, under 2 KB', async () => {
    await playRanked(1, 30_000);
    expect(fake.realtime.sent).toHaveLength(1);
    expect(fake.realtime.sent[0]?.channel).toBe('race_2026_12_08');
    // three more finishes inside the same second: no more sends
    await playRanked(2, 0);
    await playRanked(3, 0);
    await playRanked(4, 0);
    expect(fake.realtime.sent).toHaveLength(1);
    // after a second the next finish is broadcast, and it carries every earlier finisher
    advance(1001);
    await playRanked(5, 0);
    expect(fake.realtime.sent).toHaveLength(2);
    const last = msgs()[1]!;
    expect(last.type).toBe('finish');
    expect(last.live.racers).toBe(5);
    expect(last.top).toHaveLength(5);
    expect(JSON.stringify(last).length).toBeLessThan(2048);
    // sends are never closer than a second apart
    expect(fake.realtime.send).toHaveBeenCalledTimes(2);
  });

  it('survives a failing broadcast', async () => {
    fake.realtime.send.mockRejectedValueOnce(new Error('down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await playRanked(1, 30_000);
    expect(r.status).toBe(200);
    err.mockRestore();
  });
});

describe('data hygiene', () => {
  it('gives every key written by a ranked finish, a share, a flair opt-in and a guild a TTL of at most 30 days', async () => {
    await fake.redis.hSet('cfg', { seasonStart: DAY });
    await fake.redis.hSet('post:t3_post1', { kind: 'race', day: DAY, sticky: 't1_sticky' });
    const r = await playRanked(1, 30_000);
    expect(r.status).toBe(200);
    expect((await call('POST', '/api/share')).status).toBe(200);
    expect((await call('POST', '/api/flair', { on: true })).status).toBe(200);
    expect((await call('POST', '/api/guild', { guild: 'teal' })).status).toBe(200);
    expect(fake.redis.size()).toBeGreaterThan(8);
    expect(keysWithoutTtl()).toEqual([]);
    for (const t of fake.redis.ttl.values()) expect(t).toBeLessThanOrEqual(2_592_000);
  });

  it('records the best marks of the day for the Gazette: fastest hands and truest tick', async () => {
    fakeRace.precision = 20;
    const r = await playRanked(1, 30_000);
    expect(r.json.card.precision).toBe(20);
    const stats = await fake.redis.hGetAll(`stats:${DAY}`);
    expect(stats).toMatchObject({ tickName: 'player1', tickPts: '20', fastName: 'player1' });
  });
});

describe('FinishResponse board', () => {
  it('lists the new row straight after a finish', async () => {
    const r: { json: FinishResponse } = await playRanked(1, 30_000);
    expect(r.json.board).toHaveLength(1);
  });
});
