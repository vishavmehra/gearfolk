import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, StatsResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playOn, playRanked } from './call';
import { DAY, fake, login, logout, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/stats (P1.10)', () => {
  it('adds up the season: days, total, average, best streak, calendar, place and the table', async () => {
    await playOn(DAY, 1, 20_000); // 715
    await playOn(addDays(DAY, 1), 1, 21_000); // 714
    await playOn(addDays(DAY, 3), 1, 22_000); // 713, after a gap
    await playOn(DAY, 2, 25_000); // player 2: 710
    login(1);
    const s = (await call<StatsResponse>('GET', '/api/stats')).json;
    expect(s).toMatchObject({ season: 1, daysRaced: 3, seasonTotal: 2142, average: 714, best: 715, longestStreak: 2, seasonRank: 1 });
    expect(s.last14).toHaveLength(14);
    expect(s.seasonBoard).toEqual([
      { rank: 1, name: 'player1', total: 2142, ms: 0 },
      { rank: 2, name: 'player2', total: 710, ms: 0 },
    ]);
    login(2);
    const two = (await call<StatsResponse>('GET', '/api/stats')).json;
    expect(two).toMatchObject({ seasonRank: 2, daysRaced: 1, average: 710 });
  });

  it('says nothing of a place or an average for a player who has not raced, and still shows the table', async () => {
    await playRanked(1, 20_000);
    login(9);
    const s = (await call<StatsResponse>('GET', '/api/stats')).json;
    expect(s).toMatchObject({ daysRaced: 0, seasonTotal: 0 });
    expect(s.seasonRank).toBeUndefined();
    expect(s.average).toBeUndefined();
    expect(s.seasonBoard).toHaveLength(1);
  });

  it('puts the guild on the season table and refuses a logged-out viewer', async () => {
    login(1);
    await call('POST', '/api/guild', { guild: 'teal' });
    await playRanked(1, 20_000);
    expect((await call<StatsResponse>('GET', '/api/stats')).json.seasonBoard?.[0]?.guild).toBe('teal');
    logout();
    expect((await call<ErrorResponse>('GET', '/api/stats')).status).toBe(401);
  });
});
