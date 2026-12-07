import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GazetteResponse, InitResponse, RemindResponse } from '../../src/shared/api';
import type { ShowMessage, ShowResponse } from '../../src/shared/show';
import { guildScore } from '../../src/server/core/guild';
import { call, playRanked } from './call';
import { advance, DAY, fake, login, openPost, resetWorld } from './harness';

// The three Reddit-side features a moderator verifies by hand after an upload (notes/GX_VERIFY.md): the Town League through the close-day menu item, the push reminder
// toggle when Reddit refuses it, and the opening-night menu item. Each of them here goes through the same entry point the moderator uses.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const WEEK = '2026-W50';
const MINE = 'gearfolk_race_dev';
const global = () => fake.redis.global!;
const closeDayMenu = () => call<{ showToast: string }>('POST', '/internal/menu/close-day', {});

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the Town League, through the "close a day now" menu item', () => {
  it('writes this subreddit\'s day score to the global league, says so in the toast, and the Gazette shows one clean row', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    const total = (await call<{ board: { total: number }[] }>('GET', `/api/board?day=${DAY}`)).json.board[0]!.total;
    const toast = (await closeDayMenu()).json.showToast;
    expect(toast).toBe("Today's Gazette is up. League: on, 1 town");
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBe(guildScore([total], 1));
    expect(await global().hGetAll(`leaguemeta:${MINE}`)).toMatchObject({ town: 'tockton', fin: '1', finWeek: WEEK, lastDay: DAY });
    const league = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.league;
    expect(league).toMatchObject({ subreddit: MINE, towns: 1, rank: 1, week: WEEK });
    expect(league?.rows).toEqual([{ rank: 1, subreddit: MINE, town: 'tockton', score: Math.round(guildScore([total], 1)), finishers: 1 }]);
    expect(league?.you).toBeUndefined(); // alone, inside the top ten: no second row
    expect((await closeDayMenu()).json.showToast).toBe("Today's Gazette already exists. League: on, 1 town");
  });

  it('tells a moderator why there is no league: a private subreddit, the setting off, or nobody has finished', async () => {
    expect((await closeDayMenu()).json.showToast).toBe("Today's Gazette is up. League: public, but nobody has finished yet");
    await playRanked(1, 20_000, { swaps: 0 });
    fake.reddit.subredditType = 'private'; // a playtest subreddit is private when Reddit makes it
    expect((await closeDayMenu()).json.showToast).toBe("Today's Gazette already exists. League: not shown, this subreddit is not public");
    fake.reddit.subredditType = 'public';
    fake.settings.values.joinLeague = false;
    expect((await closeDayMenu()).json.showToast).toMatch(/League: off in the app settings$/);
    fake.settings.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await closeDayMenu()).json.showToast).toMatch(/League: the setting could not be read$/);
    expect(await global().zScore(`league:${WEEK}`, MINE)).toBeUndefined(); // none of that wrote the subreddit's name
  });
});

describe('the push reminder toggle when Reddit refuses it', () => {
  it('answers quietly (200, available: false, no error page), hides the toggle for everybody, and queues nothing for the next race post', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    login(1);
    fake.notifications.mode = 'refuse';
    const tap = await call<RemindResponse>('POST', '/api/remind', { on: true });
    expect(tap).toEqual({ status: 200, json: { available: false } });
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.remindUnavailable).toBe(true);
    login(2);
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.remindUnavailable).toBe(true);
    await call('POST', '/internal/menu/post-race', {});
    expect(fake.notifications.enqueued).toHaveLength(0);
  });
});

describe('the opening-night menu item', () => {
  it('sends the synced show now, and a post opened a few seconds later is told the same start time', async () => {
    await call('POST', '/internal/menu/opening-night', {});
    const sent = fake.realtime.sent as { channel: string; msg: ShowMessage }[];
    expect(sent).toHaveLength(1);
    expect(sent[0]!.channel).toBe('gearfolk_show');
    const { startAt } = sent[0]!.msg.show;
    advance(5_000);
    const late = (await call<ShowResponse>('GET', '/api/show')).json;
    expect(late.show?.startAt).toBe(startAt);
    expect(late.now).toBeLessThan(startAt); // still to come: the page waits and plays in step with everyone
  });
});
