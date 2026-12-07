import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardResponse, GazetteResponse } from '../../src/shared/api';
import { closeDay } from '../../src/server/core/close';
import { guildScore } from '../../src/server/core/guild';
import { hostedTown, readLeague, recordLeague } from '../../src/server/core/league';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);
const WEEK = '2026-W50';
const MINE = 'gearfolk_race_dev';
const global = () => fake.redis.global!;

const silent = (): ReturnType<typeof vi.spyOn> => vi.spyOn(console, 'error').mockImplementation(() => undefined);

/** Another subreddit's installation closes a day with these totals. */
async function otherTown(name: string, totals: number[], town?: string, day = DAY): Promise<void> {
  const was = fake.context.subredditName;
  fake.context.subredditName = name;
  if (town) fake.settings.values.town = [town];
  await recordLeague(day, totals);
  delete fake.settings.values.town;
  fake.context.subredditName = was;
}

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => {
  vi.restoreAllMocks(); // the spies on the global store
  vi.useRealTimers();
});

describe('the Town League: the write at the close', () => {
  it('adds the day score (the guild formula) to the week in global Redis, with the town, the finishers and a 30-day expiry', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    await playRanked(2, 41_000);
    const totals = (await call<BoardResponse>('GET', `/api/board?day=${DAY}`)).json.board.map((r) => r.total);
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const score = guildScore(totals, 2);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(score);
    expect(await global().hGetAll(`leaguemeta:${MINE}`)).toMatchObject({ town: 'tockton', fin: '2', finWeek: WEEK, lastDay: DAY });
    expect(global().ttl.get(`league:${WEEK}`)).toBe(2_592_000);
    expect(global().ttl.get(`leaguemeta:${MINE}`)).toBe(2_592_000);
    expect(fake.redis.keys().some((key) => key.startsWith('league'))).toBe(false); // nothing leaks into this installation's own store
  });

  it('is the same after a repeated close, and adds up across the days of the week', async () => {
    await recordLeague('2026-12-07', [700, 600]);
    await recordLeague('2026-12-07', [700, 600]);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([700, 600], 2));
    await recordLeague('2026-12-08', [800]);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([700, 600], 2) + guildScore([800], 1));
    expect(await global().hGet(`leaguemeta:${MINE}`, 'fin')).toBe('3');
  });

  it('a close of the real day twice leaves the league alone', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    await closeDay(DAY);
    const once = await global().zScore(`league:${WEEK}`, MINE);
    await closeDay(DAY);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(once);
  });

  it('starts a new week on Monday, and a quiet day writes nothing', async () => {
    await recordLeague('2026-12-13', [500]); // a Sunday: week 50
    await recordLeague('2026-12-14', [500]); // the Monday: week 51
    expect(await global().zScore('league:2026-W50', MINE)).toBe(guildScore([500], 1));
    expect(await global().zScore('league:2026-W51', MINE)).toBe(guildScore([500], 1));
    await recordLeague('2026-12-15', []);
    expect(await global().hGet(`leaguemeta:${MINE}`, 'd:2026-12-15')).toBeUndefined();
  });

  it('holds no user id: only subreddit names, scores and counts', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    await closeDay(DAY);
    const dump = JSON.stringify([...global().zsets, ...global().hashes, ...global().strings]);
    expect(dump).not.toMatch(/t2_|player1/);
  });

  it('never breaks the close when global Redis fails: the close finishes and the Gazette is posted without a league', async () => {
    const err = silent();
    vi.spyOn(global(), 'zIncrBy').mockRejectedValue(new Error('global is down'));
    await playRanked(1, 20_000, { swaps: 0 });
    at(`${NEXT}T00:00:00.000Z`);
    expect((await call('POST', '/internal/cron/rollover')).status).toBe(200);
    expect(fake.reddit.posts.some((p) => p.postData?.kind === 'gazette')).toBe(true);
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league).toBeUndefined();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('survives a store with no global client at all', async () => {
    const err = silent();
    const saved = fake.redis.global;
    fake.redis.global = undefined;
    await expect(recordLeague(DAY, [500])).resolves.toBeUndefined();
    await expect(readLeague(DAY)).resolves.toBeUndefined();
    fake.redis.global = saved;
    err.mockRestore();
  });
});

describe('the Town League: the town setting', () => {
  it('is Tockton unless the mod chose Saltwind (a select answers with a list of one)', async () => {
    expect(await hostedTown()).toBe('tockton');
    fake.settings.values.town = ['saltwind'];
    expect(await hostedTown()).toBe('saltwind');
    fake.settings.values.town = 'saltwind';
    expect(await hostedTown()).toBe('saltwind');
    fake.settings.values.town = ['tockton'];
    expect(await hostedTown()).toBe('tockton');
  });

  it('rotates by season (season 1 is Tockton), and falls back to Tockton when the setting cannot be read', async () => {
    fake.settings.values.town = ['rotate'];
    expect(await hostedTown()).toBe('tockton');
    fake.settings.fail = true;
    expect(await hostedTown()).toBe('tockton');
  });

  it('turns with the season of the shared calendar: 14 days each from the install, odd Tockton and even Saltwind', async () => {
    fake.settings.values.town = ['rotate'];
    expect(await hostedTown(DAY)).toBe('tockton'); // season 1
    expect(await hostedTown(addDays(DAY, 13))).toBe('tockton');
    expect(await hostedTown(addDays(DAY, 14))).toBe('saltwind'); // season 2
    expect(await hostedTown(addDays(DAY, 27))).toBe('saltwind');
    expect(await hostedTown(addDays(DAY, 28))).toBe('tockton'); // season 3
    await recordLeague(addDays(DAY, 14), [500]);
    expect(await global().hGet(`leaguemeta:${MINE}`, 'town')).toBe('saltwind'); // the close writes the town of the day it closes
  });

  it('is stored with the installation, so the table can show it', async () => {
    fake.settings.values.town = ['saltwind'];
    await recordLeague(DAY, [500]);
    expect(await global().hGet(`leaguemeta:${MINE}`, 'town')).toBe('saltwind');
  });
});

describe('the Town League: the read in the Gazette', () => {
  it('ranks the subreddits of the week, best first, with their towns and finishers, and this one is marked by name and rank', async () => {
    await otherTown('saltwind_harbour', [900, 880, 860], 'saltwind');
    await otherTown('tick_town', [300]);
    await playRanked(1, 20_000, { swaps: 0 });
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const league = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league;
    expect(league).toMatchObject({ week: WEEK, subreddit: MINE, towns: 3 });
    expect(league?.rows.map((r) => [r.rank, r.subreddit, r.town, r.finishers])).toEqual([
      [1, 'saltwind_harbour', 'saltwind', 3],
      [2, MINE, 'tockton', 1],
      [3, 'tick_town', 'tockton', 1],
    ]);
    expect(league?.rank).toBe(2);
    expect(league?.you).toBeUndefined(); // inside the top ten
  });

  it('shows the single town when it is alone', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const league = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league;
    expect(league?.towns).toBe(1);
    expect(league?.rows).toHaveLength(1);
    expect(league).toMatchObject({ rank: 1 });
  });

  it('keeps ten rows and gives this subreddit its own row when it is below them', async () => {
    for (let i = 0; i < 12; i++) await otherTown(`town_${String(i).padStart(2, '0')}`, [1000 - i * 10]);
    await recordLeague(DAY, [100]);
    const league = await readLeague(DAY);
    expect(league?.rows).toHaveLength(10);
    expect(league?.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(league).toMatchObject({ towns: 13, rank: 13 });
    expect(league?.you).toMatchObject({ rank: 13, subreddit: MINE });
  });

  it('only counts finishers of the week it is for, and a week with no scores has no league', async () => {
    await otherTown('last_week_town', [500], undefined, '2026-12-06');
    expect(await readLeague(DAY)).toBeUndefined();
    expect((await readLeague('2026-12-06'))?.rows[0]).toMatchObject({ subreddit: 'last_week_town', finishers: 1 });
  });

  it('is left out of the Gazette, not the Gazette itself, when global Redis cannot be read', async () => {
    const err = silent();
    vi.spyOn(global(), 'zRange').mockRejectedValue(new Error('global is down'));
    await recordLeague(DAY, [500]);
    await expect(readLeague(DAY)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('the Town League: privacy', () => {
  const quiet = (): void => void silent();
  const names = (): string => JSON.stringify([...global().zsets, ...global().hashes, ...global().strings]);

  it('names a public subreddit (the default) and asks Reddit for its type', async () => {
    await recordLeague(DAY, [500]);
    expect(fake.reddit.getCurrentSubreddit).toHaveBeenCalled();
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([500], 1));
  });

  it.each(['private', 'restricted', 'employees_only', 'gold_only', 'archived', 'user'])('never writes a %s subreddit, and shows it no league', async (type) => {
    await otherTown('open_town', [700]);
    fake.reddit.subredditType = type;
    await playRanked(1, 20_000, { swaps: 0 });
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(names()).not.toContain(MINE);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBeUndefined();
    expect(await global().hGetAll(`leaguemeta:${MINE}`)).toEqual({});
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league).toBeUndefined(); // not even the other towns
    expect(await readLeague(DAY)).toBeUndefined();
    expect(fake.reddit.posts.some((p) => p.postData?.kind === 'gazette')).toBe(true); // the Gazette itself is unharmed
  });

  it('writes nothing when the type cannot be read, and logs it', async () => {
    const err = silent();
    fake.reddit.subredditType = 'throw';
    await recordLeague(DAY, [500]);
    expect(names()).not.toContain(MINE);
    expect(await readLeague(DAY)).toBeUndefined();
    expect(err).toHaveBeenCalled();
  });

  it('starts when the subreddit goes public again', async () => {
    fake.reddit.subredditType = 'private';
    await recordLeague(DAY, [500]);
    expect(names()).not.toContain(MINE);
    fake.reddit.subredditType = 'public';
    await recordLeague(DAY, [500]);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([500], 1));
  });

  it('is off when the mods turn the Join setting off: nothing written, no league section, and the row it wrote this week is taken down', async () => {
    await otherTown('open_town', [700]);
    await recordLeague(DAY, [500]);
    expect((await readLeague(DAY))?.rows.map((r) => r.subreddit)).toEqual(['open_town', MINE]);
    fake.settings.values.joinLeague = false;
    await recordLeague(DAY, [900]);
    expect(names()).not.toContain(MINE);
    expect(await readLeague(DAY)).toBeUndefined();
    await playRanked(1, 20_000, { swaps: 0 });
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league).toBeUndefined();
    expect(names()).toContain('open_town'); // the others are untouched
    fake.settings.values.joinLeague = true;
    await recordLeague(DAY, [500]);
    expect((await readLeague(DAY))?.rows.map((r) => r.subreddit)).toEqual(['open_town', MINE]);
  });

  it('is on when the setting was never touched, and a public subreddit that is off never even asks Reddit for its type', async () => {
    expect(fake.settings.values.joinLeague).toBeUndefined();
    await recordLeague(DAY, [500]);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBeDefined();
    fake.reddit.getCurrentSubreddit.mockClear();
    fake.settings.values.joinLeague = false;
    await recordLeague(DAY, [500]);
    expect(fake.reddit.getCurrentSubreddit).not.toHaveBeenCalled();
  });

  it('treats an unreadable setting as off, without taking the row down', async () => {
    quiet();
    await recordLeague(DAY, [500]);
    fake.settings.fail = true;
    await recordLeague(DAY, [900]);
    expect(await readLeague(DAY)).toBeUndefined();
    fake.settings.fail = false;
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([500], 1)); // neither changed nor removed
  });
});
