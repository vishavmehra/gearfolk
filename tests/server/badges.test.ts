import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GazetteResponse, InitResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, fakeRace, login, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);
const AFTER = addDays(DAY, 2);
const rollover = (day: string) => {
  at(`${day}T00:00:00.000Z`);
  return call('POST', '/internal/cron/rollover');
};
const flairTexts = () => fake.reddit.setUserFlair.mock.calls.map((c) => (c[0] as { username: string; text: string }));
const optIn = async (n: number) => {
  login(n);
  await call('POST', '/api/flair', { on: true });
};

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

/** player1 is champion (730), player2 the fastest hands (635), player3 the truest tick (715, precision 150). */
async function threeWinners(): Promise<void> {
  await optIn(1);
  await optIn(2);
  await playRanked(1, 20_000, { swaps: 0 });
  await playRanked(2, 15_000, { swaps: 7 });
  fakeRace.precision = 150;
  await playRanked(3, 40_000, { swaps: 3 });
}

describe('category flair badges (P1.6)', () => {
  it('gives each category winner a badge, writes it for the ones who opted in, and lists them in the Gazette', async () => {
    await threeWinners();
    fake.reddit.setUserFlair.mockClear();
    await rollover(NEXT);
    expect(flairTexts()).toEqual([
      { subredditName: 'gearfolk_race_dev', username: 'player1', text: 'Gearfolk 1-day streak - Champion' },
      { subredditName: 'gearfolk_race_dev', username: 'player2', text: 'Gearfolk 1-day streak - Fastest Hands' },
    ]); // player3 did not opt in: nothing is written for them
    expect(await fake.redis.hGet(`user:${uidOf(3)}`, 'badge')).toBe('truest');
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.badges).toEqual([
      { badge: 'champion', name: 'player1' },
      { badge: 'fastest', name: 'player2' },
      { badge: 'truest', name: 'player3' },
    ]);
  });

  it('shows the badge in the init of the day after, and only to a player who opted in', async () => {
    await threeWinners();
    await rollover(NEXT);
    openPost('t3_next', 'race', NEXT);
    login(1);
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.badge).toBe('champion');
    login(2);
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.badge).toBe('fastest');
    login(3);
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.badge).toBeUndefined();
    at(`${AFTER}T08:00:00.000Z`); // a day later still, the badge is gone from the init even before the next close
    login(1);
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.badge).toBeUndefined();
  });

  it('clears yesterday\'s badge at the next rollover, flair and record, even when nobody raced', async () => {
    await threeWinners();
    await rollover(NEXT);
    fake.reddit.setUserFlair.mockClear();
    await rollover(AFTER); // the close of NEXT: nobody raced that day
    expect(flairTexts()).toEqual([
      { subredditName: 'gearfolk_race_dev', username: 'player1', text: 'Gearfolk apprentice' },
      { subredditName: 'gearfolk_race_dev', username: 'player2', text: 'Gearfolk apprentice' },
    ]);
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'badge')).toBeUndefined();
    expect(await fake.redis.hGet(`user:${uidOf(3)}`, 'badge')).toBeUndefined();
  });

  it('puts one badge on a player who won several categories: the first of the list', async () => {
    await optIn(1);
    await playRanked(1, 20_000, { swaps: 0 }); // champion, fastest and truest at once
    await playRanked(2, 30_000, { swaps: 1 });
    fake.reddit.setUserFlair.mockClear();
    await rollover(NEXT);
    expect(flairTexts().map((f) => f.text)).toEqual(['Gearfolk 1-day streak - Champion']);
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.badges?.map((b) => b.badge)).toEqual(['champion', 'fastest', 'truest']);
  });

  it('awards the longest streak once someone is on two days, and the rare build to the odd one out', async () => {
    await playRanked(1, 20_000);
    await rollover(NEXT);
    openPost('t3_next', 'race', NEXT);
    await playRanked(1, 20_000, { day: NEXT });
    await playRanked(2, 30_000, { day: NEXT });
    await playRanked(3, 31_000, { day: NEXT });
    await playRanked(4, 32_000, { day: NEXT, build: { s1: 'p_near' } });
    await rollover(AFTER);
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${NEXT}`)).json.gazette!;
    expect(g.badges).toEqual(expect.arrayContaining([{ badge: 'streak', name: 'player1' }, { badge: 'rare', name: 'player4' }]));
  });
});
