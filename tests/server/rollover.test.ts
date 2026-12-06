import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GazetteData, GazetteResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, goodFinish, playRanked } from './call';
import { advance, at, DAY, fake, keysWithoutTtl, login, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);
const MIDNIGHT = `${NEXT}T00:00:00.000Z`;
const racePosts = () => fake.reddit.posts.filter((p) => p.postData?.kind === 'race');
const gazettePosts = () => fake.reddit.posts.filter((p) => p.postData?.kind === 'gazette');

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {}); // today's race post, as the install trigger makes it
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('install and upgrade', () => {
  it('starts the season today and posts the first race with its sticky comment', async () => {
    expect(await fake.redis.hGet('cfg', 'seasonStart')).toBe(DAY);
    expect(racePosts()).toHaveLength(1);
    expect(racePosts()[0]).toMatchObject({ entry: 'default', postData: { kind: 'race', day: DAY } });
    expect(racePosts()[0]!.textFallback?.text).toContain('Old Hob');
    expect(fake.reddit.comments).toHaveLength(1);
    expect(await fake.redis.hGet(`post:${racePosts()[0]!.id}`, 'sticky')).toBe(fake.reddit.comments[0]!.id);
  });

  it('is safe to repeat: install again and upgrade add no second post', async () => {
    await call('POST', '/internal/triggers/install', {});
    await call('POST', '/internal/triggers/upgrade', {});
    expect(racePosts()).toHaveLength(1);
    expect(fake.reddit.comments).toHaveLength(1);
    expect(await fake.redis.hGet('cfg', 'seasonStart')).toBe(DAY);
  });

  it('logs a failed install and still answers 200', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    at(MIDNIGHT);
    fake.reddit.submitCustomPost = async () => {
      throw new Error('down');
    };
    expect((await call('POST', '/internal/triggers/install', {})).status).toBe(200);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('gives a post that lost its sticky comment a new one', async () => {
    await fake.redis.hDel(`post:${racePosts()[0]!.id}`, ['sticky']);
    await call('POST', '/internal/triggers/upgrade', {});
    expect(fake.reddit.comments).toHaveLength(2);
    expect(racePosts()).toHaveLength(1);
  });
});

describe('daily rollover', () => {
  it('run twice, gives exactly one race post and one Gazette post', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    await playRanked(2, 41_000);
    at(MIDNIGHT);
    const first = await call<{ status: string }>('POST', '/internal/cron/rollover');
    const second = await call<{ status: string }>('POST', '/internal/cron/rollover');
    expect(first.json.status).toBe('done');
    expect(second.json.status).toBe('already done');
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
    expect(gazettePosts()).toHaveLength(1);
    expect(gazettePosts()[0]).toMatchObject({ entry: 'gazette', postData: { kind: 'gazette', day: DAY } });
    // the new race post got its own sticky comment: one per race post
    expect(fake.reddit.comments.filter((c) => c.runAs === 'APP')).toHaveLength(2);
  });

  it('can be repeated by hand after a failure, because each post has its own guard', async () => {
    at(MIDNIGHT);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const real = fake.reddit.submitCustomPost.bind(fake.reddit);
    let n = 0;
    fake.reddit.submitCustomPost = async (o) => {
      if (n++ === 1) throw new Error('boom'); // the Gazette goes up, the race post fails
      return real(o);
    };
    expect((await call('POST', '/internal/cron/rollover')).status).toBe(500);
    fake.reddit.submitCustomPost = real;
    expect((await call('POST', '/internal/cron/rollover')).status).toBe(200);
    expect(gazettePosts()).toHaveLength(1);
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
    err.mockRestore();
  });

  it('makes no Gazette for a day that had no race post', async () => {
    at(`${addDays(DAY, 3)}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(gazettePosts()).toHaveLength(0);
    expect(racePosts()).toHaveLength(2);
  });

  it('keeps every key within the 30-day expiry', async () => {
    await playRanked(1, 20_000);
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    expect(keysWithoutTtl()).toEqual([]);
  });
});

describe('the Gazette', () => {
  it('has the podium, the honours and no link in its Markdown', async () => {
    await playRanked(1, 20_000, { swaps: 0 }); // 730
    await playRanked(2, 41_000); // 300+209+100+85 = 694
    await playRanked(3, 60_000, { swaps: 4 }); // 300+190+100+40 = 630
    await playRanked(4, 90_000, { swaps: 6 }); // 300+160+100+10 = 570 (off the podium)
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    const md = gazettePosts()[0]!.textFallback!.text;
    expect(md).toContain(`Gearfolk Gazette: ${DAY}`);
    expect(md).toContain('| 1 | player1 | 730 | 0:20 |');
    expect(md).toContain('| 2 | player2 | 694 | 0:41 |');
    expect(md).toContain('| 3 | player3 | 630 | 1:00 |');
    expect(md).not.toContain('player4 |');
    expect(md).toContain('**Fastest hands:** player1, 0:20');
    expect(md).toContain('**Truest tick:**');
    expect(md).toContain('4 pairs of hands');
    expect(md).not.toMatch(/https?:|www\.|\]\(|u\/|r\/|\.com/i);
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette as GazetteData;
    expect(g).toMatchObject({ day: DAY, machine: 'belfry', racers: 4, fastestHands: { name: 'player1', value: 20_000 } });
    expect(g.podium.map((r) => r.name)).toEqual(['player1', 'player2', 'player3']);
  });

  it('reports a quiet day without an empty table', async () => {
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    const md = gazettePosts()[0]!.textFallback!.text;
    expect(md).toContain('Nobody mended the Belfry');
    expect(md).not.toContain('| Place |');
  });

  it('escapes Markdown characters in names', async () => {
    login(1, 'a_b*c');
    await call('POST', '/api/race/start');
    advance(20_000);
    await call('POST', '/api/race/finish', goodFinish());
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    expect(gazettePosts()[0]!.textFallback!.text).toContain(String.raw`a\_b\*c`);
  });

  it('shows the streak honours of players on a run of two days or more', async () => {
    await playRanked(1, 20_000);
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    openPost(fake.reddit.posts.find((p) => p.postData?.day === NEXT)!.id, 'race', NEXT);
    await playRanked(1, 20_000, { day: NEXT });
    at(`${addDays(NEXT, 1)}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${NEXT}`)).json.gazette as GazetteData;
    expect(g.streaks).toEqual([{ name: 'player1', value: 2 }]);
    expect(gazettePosts()).toHaveLength(2);
  });

  it('reads the Gazette of a gazette post without a day parameter, and null before it exists', async () => {
    expect((await call<GazetteResponse>('GET', '/api/gazette?day=2026-01-01')).json.gazette).toBeNull();
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    openPost(gazettePosts()[0]!.id, 'gazette', DAY);
    expect((await call<GazetteResponse>('GET', '/api/gazette')).json.gazette?.day).toBe(DAY);
    expect((await call('GET', '/api/gazette?day=bad')).status).toBe(400);
  });

  it('honours ?day= over the default: a race post defaults to yesterday, the named day wins', async () => {
    await playRanked(1, 20_000);
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover'); // writes the Gazette of DAY; today is now NEXT
    expect((await call<GazetteResponse>('GET', '/api/gazette')).json.gazette?.day).toBe(DAY); // yesterday
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette?.day).toBe(DAY);
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${NEXT}`)).json.gazette).toBeNull(); // named, and not written yet: not the default's
    openPost(gazettePosts()[0]!.id, 'gazette', DAY);
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${NEXT}`)).json.gazette).toBeNull(); // a gazette post obeys it too
  });
});

describe('mod menu', () => {
  it('"post today\'s race now" creates the post once', async () => {
    at(MIDNIGHT);
    const a = await call<{ showToast: string }>('POST', '/internal/menu/post-race');
    const b = await call<{ showToast: string }>('POST', '/internal/menu/post-race');
    expect(a.json.showToast).toMatch(/is up/);
    expect(b.json.showToast).toMatch(/already exists/);
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
  });

  it('"close a day now" posts today\'s Gazette once and the midnight job does not repeat it', async () => {
    await playRanked(1, 20_000);
    const a = await call<{ showToast: string }>('POST', '/internal/menu/close-day');
    const b = await call<{ showToast: string }>('POST', '/internal/menu/close-day');
    expect(a.json.showToast).toMatch(/is up/);
    expect(b.json.showToast).toMatch(/already exists/);
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    expect(gazettePosts()).toHaveLength(1);
  });

  it('reports a failure as a toast instead of an error page', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    at(MIDNIGHT);
    fake.reddit.submitCustomPost = async () => {
      throw new Error('down');
    };
    const r = await call<{ showToast: string }>('POST', '/internal/menu/post-race');
    expect(r.status).toBe(200);
    expect(r.json.showToast).toMatch(/Could not/);
    err.mockRestore();
  });
});
