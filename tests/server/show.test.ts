import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Show, ShowMessage, ShowResponse } from '../../src/shared/show';
import { SHOW_CHANNEL, SHOW_LEAD_MS, SHOW_MS, SHOW_SEATS } from '../../src/shared/show';
import { addDays } from '../../src/server/core/time';
import { call } from './call';
import { at, DAY, fake, keysWithoutTtl, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const LAST = addDays(DAY, 13); // the season began on DAY: its 14th day is the last
const EVENING = (day: string): string => `${day}T20:00:00.000Z`;
const sent = (): { channel: string; msg: ShowMessage }[] => fake.realtime.sent as { channel: string; msg: ShowMessage }[];

/** `n` players on the season table, best first, named p1..pn. */
async function seedSeason(n: number): Promise<void> {
  for (let i = 1; i <= n; i++) {
    await fake.redis.zAdd('season:1', { member: `t2_s${i}`, score: 1000 - i * 10 });
    await fake.redis.hSet('user:t2_s' + i, { name: `p${i}` });
  }
}

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the cron on the season’s last day', () => {
  it('sends nothing on an ordinary day', async () => {
    await seedSeason(3);
    for (const day of [DAY, addDays(DAY, 6), addDays(DAY, 12), addDays(DAY, 14)]) {
      at(EVENING(day));
      expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'not the last day of the season' });
    }
    expect(sent()).toEqual([]);
    expect(await fake.redis.get('show:1')).toBeUndefined();
  });

  it('names the town the subreddit hosts on the show (Saltwind when the mod picked it)', async () => {
    await seedSeason(3);
    fake.settings.values.town = 'saltwind';
    at(EVENING(LAST));
    await call('POST', '/internal/cron/opening-night', {});
    expect(sent()[0]!.msg.show.town).toBe('Saltwind');
  });

  it('writes show:{S} and sends ONE message on the installation channel, 15 s ahead, with the top 8', async () => {
    await seedSeason(10);
    fake.reddit.snoovatars = { p1: 'https://i.example/p1.png', p3: 'https://i.example/p3.png', p2: 'throw' };
    at(EVENING(LAST));
    expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'done' });
    expect(sent()).toHaveLength(1);
    const { channel, msg } = sent()[0]!;
    expect(channel).toBe('gearfolk_show');
    expect(channel).toBe(SHOW_CHANNEL);
    expect(channel).toMatch(/^[A-Za-z0-9_]+$/); // connectRealtime throws on anything else
    const t = Date.parse(EVENING(LAST));
    expect(msg).toMatchObject({ type: 'show', now: t });
    expect(msg.show).toMatchObject({ season: 1, town: 'Tockton', startAt: t + SHOW_LEAD_MS });
    expect(msg.show.top).toHaveLength(SHOW_SEATS);
    expect(msg.show.top.map((g) => g.name)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);
    expect(msg.show.top[0]).toEqual({ name: 'p1', snoovatarUrl: 'https://i.example/p1.png' });
    expect(msg.show.top[1]).toEqual({ name: 'p2' }); // the lookup failed: a monogram, not an error
    expect(msg.show.top[3]).toEqual({ name: 'p4' }); // Reddit has none
    expect(JSON.stringify(msg).length).toBeLessThan(2000);
  });

  it('stores the show with a two-day expiry, and it is the same as the message', async () => {
    await seedSeason(2);
    at(EVENING(LAST));
    await call('POST', '/internal/cron/opening-night', {});
    expect(fake.redis.ttl.get('show:1')).toBe(172_800);
    const stored = JSON.parse((await fake.redis.get('show:1'))!) as Show;
    expect(stored).toMatchObject(sent()[0]!.msg.show);
    expect(keysWithoutTtl().filter((key) => key.startsWith('show'))).toEqual([]); // the seeded season rows have no expiry here; the show's own key has
  });

  it('is safe to deliver twice: the second does nothing', async () => {
    at(EVENING(LAST));
    await call('POST', '/internal/cron/opening-night', {});
    expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'already sent today' });
    expect(sent()).toHaveLength(1);
  });

  it('plays with an empty audience when nobody has scored, and a failed send still stores the show', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fake.realtime.send.mockRejectedValueOnce(new Error('realtime down'));
    at(EVENING(LAST));
    expect((await call('POST', '/internal/cron/opening-night', {})).status).toBe(200);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    at(`${LAST}T20:00:05.000Z`);
    const show = (await call<ShowResponse>('GET', '/api/show')).json.show;
    expect(show).toMatchObject({ season: 1, top: [] });
  });

  it('counts the season from the day the app was installed', async () => {
    await fake.redis.hSet('cfg', { seasonStart: addDays(DAY, -14) });
    await seedSeason(1);
    at(EVENING(DAY)); // day 15 would be an ordinary day; day 14 was the last one
    expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'not the last day of the season' });
    at(EVENING(addDays(DAY, -1)));
    expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'done' });
  });
});

describe('the mod menu item', () => {
  it('starts a show on any day, again and again, and says so', async () => {
    await seedSeason(2);
    at(EVENING(addDays(DAY, 3)));
    const first = await call<{ showToast: string }>('POST', '/internal/menu/opening-night', {});
    expect(first.json.showToast).toBe('Opening night begins in 15 seconds');
    at(`${addDays(DAY, 3)}T20:05:00.000Z`);
    await call('POST', '/internal/menu/opening-night', {});
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.msg.show.startAt).toBe(Date.parse(`${addDays(DAY, 3)}T20:05:15.000Z`));
  });

  it('does not stop the real show of the evening', async () => {
    at(`${LAST}T19:00:00.000Z`);
    await call('POST', '/internal/menu/opening-night', {});
    at(EVENING(LAST));
    expect((await call('POST', '/internal/cron/opening-night', {})).json).toEqual({ status: 'done' });
    expect(sent()).toHaveLength(2);
  });

  it('is declared in devvit.json for moderators, with the cron at 20:00 UTC', async () => {
    const cfg = JSON.parse((await import('node:fs')).readFileSync(new URL('../../devvit.json', import.meta.url), 'utf8')) as {
      scheduler: { tasks: Record<string, { endpoint: string; cron?: string }> };
      menu: { items: { label: string; endpoint: string; forUserType: string; location: string }[] };
    };
    expect(cfg.scheduler.tasks['opening-night']).toEqual({ endpoint: '/internal/cron/opening-night', cron: '0 20 * * *' });
    const item = cfg.menu.items.find((i) => i.label === 'Gearfolk: start opening night now (test)');
    expect(item).toMatchObject({ endpoint: '/internal/menu/opening-night', forUserType: 'moderator', location: 'subreddit' });
  });
});

describe('GET /api/show', () => {
  it('answers null with the server clock when there is no show', async () => {
    const t = Date.parse(`${DAY}T12:00:00.000Z`);
    expect((await call<ShowResponse>('GET', '/api/show')).json).toEqual({ show: null, now: t });
  });

  it('serves the show from the moment it is written until it is over, and joins a post opened mid-show', async () => {
    await seedSeason(2);
    at(EVENING(LAST));
    await call('POST', '/internal/cron/opening-night', {});
    const startAt = Date.parse(EVENING(LAST)) + SHOW_LEAD_MS;
    const during = (offset: number) => {
      at(new Date(startAt + offset).toISOString());
      return call<ShowResponse>('GET', '/api/show');
    };
    const waiting = await during(-10_000);
    expect(waiting.json.show).toMatchObject({ startAt, town: 'Tockton', top: [{ name: 'p1' }, { name: 'p2' }] });
    expect(waiting.json.now).toBe(startAt - 10_000);
    expect((await during(20_000)).json.show?.startAt).toBe(startAt); // opened mid-show
    expect((await during(SHOW_MS - 1)).json.show?.startAt).toBe(startAt);
    expect((await during(SHOW_MS)).json.show).toBeNull(); // over
  });

  it('works for a logged-out viewer and writes nothing', async () => {
    const before = fake.redis.size();
    expect((await call('GET', '/api/show')).status).toBe(200);
    expect(fake.redis.size()).toBe(before);
  });

  it('ignores a corrupt record', async () => {
    await fake.redis.set('show:1', '{not json');
    expect((await call<ShowResponse>('GET', '/api/show')).json.show).toBeNull();
    await fake.redis.set('show:1', JSON.stringify({ season: 1, town: 'X', startAt: 'soon', top: [] }));
    expect((await call<ShowResponse>('GET', '/api/show')).json.show).toBeNull();
  });
});
