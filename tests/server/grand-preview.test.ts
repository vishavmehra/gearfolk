import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishResponse, InitResponse, StartResponse } from '../../src/shared/api';
import { GRAND_PREVIEW_DAY } from '../../src/server/core/rollover';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { grandSockets, isGrandBuildDay } from '../../src/shared/race';
import { call } from './call';
import { advance, fake, login, openPost, resetWorld, uidOf } from './harness';

// The moderator's Grand Build preview: a practice-only post of the Sunday build for any day of the week, through the real core (only the Devvit services are fake).

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());

const MON = '2026-12-14';
const SUN = '2026-12-13';
const bp = getBlueprint('music_box')!;
const WHOLE: Record<string, string> = Object.fromEntries(grandSockets().map((id) => [id, bp.intended[id]]));
const menu = () => call<{ showToast: string }>('POST', '/internal/menu/grand-preview', {});

/** The request context of the preview post, as the platform sends it: `postData` carries the flag. */
const inPreview = (): void => {
  fake.context.postId = fake.reddit.posts[0]!.id;
  fake.context.postData = { ...fake.reddit.posts[0]!.postData };
};

beforeEach(() => resetWorld(`${MON}T12:00:00.000Z`)); // a Monday: the real Grand Build is six days away
afterEach(() => vi.useRealTimers());

describe('the mod menu item', () => {
  it('is declared in devvit.json for moderators on the subreddit', () => {
    const cfg = JSON.parse(readFileSync(new URL('../../devvit.json', import.meta.url), 'utf8')) as { menu: { items: { label: string; endpoint: string; forUserType: string; location: string }[] } };
    expect(cfg.menu.items.find((i) => i.endpoint === '/internal/menu/grand-preview')).toMatchObject({ label: 'Gearfolk: post a Grand Build preview', forUserType: 'moderator', location: 'subreddit' });
  });

  it('posts one preview, pinned to a past Sunday, with no sticky thread, no push reminder and no race-post guard for today', async () => {
    expect(isGrandBuildDay(GRAND_PREVIEW_DAY)).toBe(true);
    expect(GRAND_PREVIEW_DAY < MON).toBe(true);
    login(2);
    await fake.notifications.optInCurrentUser(); // a player who asked for reminders must not get one for a preview
    const first = await menu();
    expect(first.json.showToast).toMatch(/Grand Build preview is up \(practice only\)/);
    const second = await menu();
    expect(second.json.showToast).toMatch(/already exists/);
    expect(fake.reddit.posts).toHaveLength(1);
    const [post] = fake.reddit.posts;
    expect(post).toMatchObject({ entry: 'default', postData: { kind: 'race', day: GRAND_PREVIEW_DAY, preview: true } });
    expect(post!.title).toMatch(/Grand Build preview \(practice only\)/);
    expect(fake.reddit.comments).toHaveLength(0);
    expect(fake.notifications.enqueued).toHaveLength(0);
    expect(await fake.redis.get(`daypost:${MON}`)).toBeUndefined();
    expect(await fake.redis.hGetAll(`post:${post!.id}`)).toEqual({ kind: 'race', day: GRAND_PREVIEW_DAY, preview: '1' });
  });

  it('answers with a toast and no post when Reddit refuses', async () => {
    fake.reddit.submitCustomPost = vi.fn(async () => {
      throw new Error('reddit refused');
    });
    expect((await menu()).json.showToast).toBe('Could not post the Grand Build preview');
    expect(await fake.redis.get(`daypost:${GRAND_PREVIEW_DAY}`)).toBeUndefined();
  });

  it('can be posted again after the post is deleted, and does not disturb the day\'s real race post', async () => {
    await call('POST', '/internal/menu/post-race', {});
    await menu();
    expect(fake.reddit.posts).toHaveLength(2);
    expect(await fake.redis.get(`daypost:${MON}`)).toBe('t3_post1');
    await call('POST', '/internal/triggers/post-delete', { postId: 't3_post2' });
    expect((await menu()).json.showToast).toMatch(/is up/);
    expect(fake.reddit.posts).toHaveLength(3);
    expect(await fake.redis.get(`daypost:${MON}`)).toBe('t3_post1');
  });
});

describe('playing the preview', () => {
  beforeEach(async () => {
    await menu();
    inPreview();
  });

  it('serves the Grand Build on a Monday, marked Preview, with no ranked state and no Sharp Eye', async () => {
    login(1);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init).toMatchObject({ preview: true, isGrandBuildDay: true, postKind: 'race', postDay: GRAND_PREVIEW_DAY, today: MON, challenge: { grand: { stages: 7 } } });
    expect(init.user?.rankedDone).toBe(false);
    expect(init.live).toMatchObject({ racers: 0 });
    expect(init.board).toEqual([]);
    expect((await call('GET', '/api/sharp-eye')).json).toMatchObject({ status: 'off' });
    expect((await call<InitResponse>('GET', '/api/init/inline')).json.preview).toBe(true);
  });

  it('is never ranked: start refuses, and a finish is practice and writes no ranked data at all', async () => {
    login(1);
    await call('GET', '/api/init');
    const before = JSON.stringify([fake.redis.keys().sort(), fake.redis.global?.keys().sort()]);
    const sent = fake.realtime.sent.length;
    const started = await call<StartResponse>('POST', '/api/race/start');
    expect(started.json).toEqual({ ranked: false });
    advance(40_000);
    const done = await call<FinishResponse>('POST', '/api/race/finish', { day: GRAND_PREVIEW_DAY, build: WHOLE, swaps: 0, runs: 1, helper: false, clientMs: 40_000 });
    expect(done.status).toBe(200);
    expect(done.json.card).toMatchObject({ ranked: false, practice: true });
    expect(done.json.card.rank).toBeUndefined();
    expect(done.json.newBadges).toBeUndefined();
    expect(done.json.card.greatClock).toBeUndefined();
    // Not one key written or created anywhere, in the subreddit's Redis or the global one (the league): no board, run, streak, season, user, cabinet, Great Clock or league.
    expect(JSON.stringify([fake.redis.keys().sort(), fake.redis.global?.keys().sort()])).toBe(before);
    for (const prefix of ['lb:', 'run:', 'streaks:', 'season:', 'user:', 'cabinet:', 'gc:', 'badges:', 'stats:', 'names:', 'ms:', 'fp:', 'town', 'league']) {
      expect(fake.redis.keys().filter((key) => key.startsWith(prefix)), prefix).toEqual([]);
    }
    expect(fake.realtime.sent).toHaveLength(sent); // nothing published to the live line
    expect((await call('GET', `/api/board?day=${GRAND_PREVIEW_DAY}`)).json).toMatchObject({ board: [] });
  });

  it('is refused even if the clock says the preview day is today: the flag, not the date, keeps it practice', async () => {
    resetWorld(`${GRAND_PREVIEW_DAY}T12:00:00.000Z`);
    await menu();
    inPreview();
    login(1);
    expect((await call<StartResponse>('POST', '/api/race/start')).json).toEqual({ ranked: false });
    const done = await call<FinishResponse>('POST', '/api/race/finish', { day: GRAND_PREVIEW_DAY, build: WHOLE, swaps: 0, runs: 1, helper: false, clientMs: 30_000 });
    expect(done.json.card).toMatchObject({ ranked: false, practice: true });
    expect(fake.redis.keys().filter((key) => key.startsWith('lb:') || key.startsWith('run:') || key.startsWith('user:'))).toEqual([]);
  });
});

describe('the real Grand Build is untouched by a preview', () => {
  it('still ranks on the Sunday, and the post carries no preview flag', async () => {
    resetWorld(`${SUN}T12:00:00.000Z`);
    await menu();
    openPost('t3_real', 'race', SUN);
    login(1);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.preview).toBeUndefined();
    expect(init.isGrandBuildDay).toBe(true);
    expect((await call<StartResponse>('POST', '/api/race/start')).json.ranked).toBe(true);
    advance(60_000);
    const done = await call<FinishResponse>('POST', '/api/race/finish', { day: SUN, build: WHOLE, swaps: 0, runs: 1, helper: false });
    expect(done.json.card).toMatchObject({ ranked: true, practice: false });
    expect(await fake.redis.zScore(`lb:${SUN}`, uidOf(1))).toBeDefined();
  });
});
