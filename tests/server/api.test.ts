import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardResponse, ErrorResponse, GuildResponse, InitResponse, ReplayResponse, StatsResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, login, logout, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/init', () => {
  it('gives a logged-out viewer the challenge, the live line and the board, and writes nothing', async () => {
    await playRanked(1, 20_000);
    logout();
    const before = JSON.stringify([...fake.redis.hashes.entries()].map(([k, h]) => [k, [...h]]));
    const r = await call<InitResponse>('GET', '/api/init');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ today: DAY, postDay: DAY, postKind: 'race', user: null, live: { racers: 1, bestMs: 20_000 } });
    expect(r.json.challenge).toMatchObject({ day: DAY, seasonDay: 1, machine: 'belfry' });
    expect(r.json.board).toHaveLength(1);
    expect(JSON.stringify([...fake.redis.hashes.entries()].map(([k, h]) => [k, [...h]]))).toBe(before);
  });

  it('gives a logged-in viewer their standing', async () => {
    login(1);
    const fresh = await call<InitResponse>('GET', '/api/init');
    expect(fresh.json.user).toEqual({ name: 'player1', rankedDone: false, streak: 0, best: 0, flairOn: false });
    await playRanked(1, 20_000);
    const done = await call<InitResponse>('GET', '/api/init');
    expect(done.json.user).toMatchObject({ name: 'player1', rankedDone: true, streak: 1, best: 715 });
  });

  it('pins the challenge to the post day, not to today', async () => {
    at(`${addDays(DAY, 2)}T09:00:00.000Z`);
    openPost('t3_old', 'race', DAY);
    const r = await call<InitResponse>('GET', '/api/init');
    expect(r.json).toMatchObject({ today: addDays(DAY, 2), postDay: DAY });
    expect(r.json.challenge.day).toBe(DAY);
  });

  it('reports a gazette post', async () => {
    openPost('t3_gaz', 'gazette', DAY);
    expect((await call<InitResponse>('GET', '/api/init')).json.postKind).toBe('gazette');
  });

  it('falls back to the post mapping in Redis when the platform sends no post data', async () => {
    fake.context.postData = undefined;
    const r = await call<InitResponse>('GET', '/api/init');
    expect(r.json.postDay).toBe(DAY);
  });
});

describe('GET /api/board', () => {
  it('gives a ranked viewer their own row, even below the rows the board lists', async () => {
    await playRanked(1, 300_000); // the slowest of 26: place 26, one below the 25 rows
    for (let n = 2; n <= 26; n++) await playRanked(n, 20_000);
    login(1);
    const r = await call<BoardResponse>('GET', '/api/board');
    expect(r.json.board).toHaveLength(25);
    expect(r.json.board.some((row) => row.name === 'player1')).toBe(false);
    expect(r.json.me).toMatchObject({ rank: 26, name: 'player1', ms: 300_000 });
    expect(r.json.me?.total).toBeGreaterThan(0);
    login(2);
    expect((await call<BoardResponse>('GET', '/api/board')).json.me).toMatchObject({ name: 'player2', ms: 20_000 });
  });

  it('leaves `me` out for a logged-out viewer and for a player with no ranked run', async () => {
    await playRanked(1, 20_000);
    logout();
    expect('me' in (await call<BoardResponse>('GET', '/api/board')).json).toBe(false);
    login(2);
    expect('me' in (await call<BoardResponse>('GET', '/api/board')).json).toBe(false);
  });

  it('answers for the day asked: a row on another day is not shown', async () => {
    await playRanked(1, 20_000);
    login(1);
    expect((await call<BoardResponse>('GET', `/api/board?day=${DAY}`)).json.me?.rank).toBe(1);
    expect((await call<BoardResponse>('GET', `/api/board?day=${addDays(DAY, -1)}`)).json.me).toBeUndefined();
  });
});

describe('GET /api/replay', () => {
  it('opens only after the day is over and returns the top finisher\'s actions', async () => {
    await playRanked(1, 20_000, { actions: [{ t: 500, kind: 'seat', partId: 'p_good', socket: 's1' }] });
    expect((await call<ErrorResponse>('GET', `/api/replay?day=${DAY}`)).status).toBe(403);
    at(`${addDays(DAY, 1)}T01:00:00.000Z`);
    const r = await call<ReplayResponse>('GET', `/api/replay?day=${DAY}`);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ day: DAY, name: 'player1', actions: [{ t: 500, kind: 'seat', partId: 'p_good', socket: 's1' }] });
    expect((await call('GET', '/api/replay?day=2026-01-01')).status).toBe(404);
  });
});

describe('guild and stats', () => {
  it('stores a guild on the player\'s record and clears it', async () => {
    login(1);
    expect((await call<GuildResponse>('POST', '/api/guild', { guild: 'brass' })).json).toEqual({ guild: 'brass' });
    expect(((await call<InitResponse>('GET', '/api/init')).json.user)?.guild).toBe('brass');
    expect((await call<GuildResponse>('POST', '/api/guild', { guild: null })).json).toEqual({ guild: null });
    expect(((await call<InitResponse>('GET', '/api/init')).json.user)?.guild).toBeUndefined();
    expect((await call('POST', '/api/guild', { guild: 'purple' })).status).toBe(400);
    logout();
    expect((await call('POST', '/api/guild', { guild: 'teal' })).status).toBe(401);
  });

  it('adds the season totals and the last 14 days', async () => {
    await playRanked(1, 20_000);
    const s = await call<StatsResponse>('GET', '/api/stats');
    expect(s.json).toMatchObject({ season: 1, daysRaced: 1, seasonTotal: 715, best: 715, longestStreak: 1 });
    expect(s.json.last14).toHaveLength(14);
    expect(s.json.last14.at(-1)).toBe(true);
    expect(s.json.last14.filter(Boolean)).toHaveLength(1);
    logout();
    expect((await call('GET', '/api/stats')).status).toBe(401);
  });
});

describe('errors', () => {
  it('answers an unexpected failure with a plain 500 body', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(fake.redis, 'hGetAll').mockRejectedValue(new Error('redis down'));
    const r = await call<ErrorResponse>('GET', '/api/init');
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: 'server error' });
    err.mockRestore();
    vi.restoreAllMocks();
  });
});
