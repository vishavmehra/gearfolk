import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FlairResponse, ShareResponse } from '../../src/shared/api';
import { call, playRanked } from './call';
import { DAY, fake, login, logout, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NO_LINK = /https?:|www\.|\.com\b|\]\(|u\/|r\//i;

beforeEach(async () => {
  resetWorld();
  // the app's own race post and sticky comment, as the install trigger makes them
  expect((await call('POST', '/internal/triggers/install', {})).status).toBe(200);
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

const sticky = () => fake.reddit.comments[0]!;

describe('the sticky prompt comment', () => {
  it('is posted by the app on the race post and distinguished with sticky', () => {
    expect(sticky()).toMatchObject({ parent: fake.reddit.posts[0]!.id, runAs: 'APP' });
    expect(sticky().text).toContain(DAY);
    expect(sticky().distinguish).toHaveBeenCalledWith(true);
  });
});

describe('POST /api/share', () => {
  it('replies to the sticky comment as the user with spoiler-free text and no link', async () => {
    await playRanked(1, 41_000);
    const r = await call<ShareResponse>('POST', '/api/share');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
    const reply = fake.reddit.comments[1]!;
    expect(reply.runAs).toBe('USER');
    expect(reply.parent).toBe(sticky().id);
    expect(reply.text).toContain('Belfry');
    expect(reply.text).toContain('0:41');
    expect(reply.text).toContain('place 1 of 1');
    expect(reply.text).not.toMatch(NO_LINK);
    expect(reply.text).not.toContain('p_good'); // never names the fix
    expect(await fake.redis.hGet(`share:${DAY}`, uidOf(1))).toBe(reply.id);
  });

  it('answers 409 to a second share the same day', async () => {
    await playRanked(1, 41_000);
    expect((await call('POST', '/api/share')).status).toBe(200);
    const again = await call<ErrorResponse>('POST', '/api/share');
    expect(again.status).toBe(409);
    expect(fake.reddit.comments).toHaveLength(2); // the sticky and one reply
  });

  it('needs a login and a finished ranked run', async () => {
    logout();
    expect((await call('POST', '/api/share')).status).toBe(401);
    login(2);
    const none = await call<ErrorResponse>('POST', '/api/share');
    expect(none.status).toBe(400);
    expect(fake.reddit.comments).toHaveLength(1);
  });

  it('gives the slot back when Reddit refuses the comment', async () => {
    await playRanked(1, 41_000);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fake.reddit.failNextComment = true;
    expect((await call('POST', '/api/share')).status).toBe(502);
    expect(await fake.redis.hGet(`share:${DAY}`, uidOf(1))).toBeUndefined();
    expect((await call('POST', '/api/share')).status).toBe(200);
    err.mockRestore();
  });

  it('says so when the post has no score thread', async () => {
    await playRanked(1, 41_000);
    await fake.redis.hDel(`post:${fake.reddit.posts[0]!.id}`, ['sticky']);
    expect((await call('POST', '/api/share')).status).toBe(404);
  });
});

describe('onCommentDelete', () => {
  const del = (commentId: string, postId = fake.reddit.posts[0]!.id) => call('POST', '/internal/triggers/comment-delete', { commentId, postId });

  it('removes the share mapping so the player can share again', async () => {
    await playRanked(1, 41_000);
    await call('POST', '/api/share');
    const replyId = fake.reddit.comments[1]!.id;
    expect(await fake.redis.hGet(`share:${DAY}`, uidOf(1))).toBe(replyId);
    expect((await del(replyId)).status).toBe(200);
    expect(await fake.redis.hGet(`share:${DAY}`, uidOf(1))).toBeUndefined();
    expect((await call('POST', '/api/share')).status).toBe(200);
  });

  it('forgets a deleted sticky and ignores unknown comments and posts', async () => {
    await del(sticky().id);
    expect(await fake.redis.hGet(`post:${fake.reddit.posts[0]!.id}`, 'sticky')).toBeUndefined();
    expect((await del('t1_unknown')).status).toBe(200);
    expect((await del('t1_x', 't3_stranger')).status).toBe(200);
  });
});

describe('onPostDelete', () => {
  it('removes the post mapping, the day pointer and the share mappings', async () => {
    await playRanked(1, 41_000);
    await call('POST', '/api/share');
    const postId = fake.reddit.posts[0]!.id;
    expect((await call('POST', '/internal/triggers/post-delete', { postId })).status).toBe(200);
    expect(await fake.redis.hGetAll(`post:${postId}`)).toEqual({});
    expect(await fake.redis.get(`daypost:${DAY}`)).toBeUndefined();
    expect(await fake.redis.hGetAll(`share:${DAY}`)).toEqual({});
  });
});

describe('POST /api/flair', () => {
  it('writes nothing to Reddit until the player opts in, then stores the choice', async () => {
    await playRanked(1, 41_000);
    expect(fake.reddit.setUserFlair).not.toHaveBeenCalled();
    const on = await call<FlairResponse>('POST', '/api/flair', { on: true });
    expect(on.json).toEqual({ on: true, preview: 'Gearfolk 1-day streak' });
    expect(fake.reddit.setUserFlair).toHaveBeenCalledWith({ subredditName: 'gearfolk_race_dev', username: 'player1', text: 'Gearfolk 1-day streak' });
    expect((await fake.redis.hGetAll(`user:${uidOf(1)}`)).flairOn).toBe('1');
    const off = await call<FlairResponse>('POST', '/api/flair', { on: false });
    expect(off.json.on).toBe(false);
    expect(fake.reddit.removeUserFlair).toHaveBeenCalledWith('gearfolk_race_dev', 'player1');
    expect((await fake.redis.hGetAll(`user:${uidOf(1)}`)).flairOn).toBe('0');
  });

  it('refreshes the flair after a later ranked finish only for players who opted in', async () => {
    login(1);
    await call('POST', '/api/flair', { on: true });
    fake.reddit.setUserFlair.mockClear();
    await playRanked(1, 41_000);
    expect(fake.reddit.setUserFlair).toHaveBeenCalledTimes(1);
    await playRanked(2, 41_000);
    expect(fake.reddit.setUserFlair).toHaveBeenCalledTimes(1);
  });

  it('keeps the opt-in off and answers 503 when the app cannot write the flair', async () => {
    login(1);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fake.reddit.setUserFlair.mockRejectedValueOnce(new Error('no rights'));
    expect((await call('POST', '/api/flair', { on: true })).status).toBe(503);
    expect(await fake.redis.hGetAll(`user:${uidOf(1)}`)).toEqual({});
    err.mockRestore();
  });

  it('needs a login and a boolean', async () => {
    logout();
    expect((await call('POST', '/api/flair', { on: true })).status).toBe(401);
    login(1);
    expect((await call('POST', '/api/flair', { on: 'yes' })).status).toBe(400);
  });
});
