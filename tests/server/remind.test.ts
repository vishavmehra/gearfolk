import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitResponse, RemindResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, login, logout, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);
const note = fake.notifications;
const silent = (): ReturnType<typeof vi.spyOn> => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const remind = (on: unknown) => call<RemindResponse>('POST', '/api/remind', { on });
const initOf = async () => (await call<InitResponse>('GET', '/api/init')).json;

/** These players opted in through this installation: Reddit knows them (`isOptedIn`) and so does this install's own reminder list. */
const optIn = (...ids: string[]): Promise<number> => {
  note.optedIn = [...new Set([...note.optedIn, ...ids])];
  return fake.redis.zAdd('remind:users', ...ids.map((member, i) => ({ member, score: i })));
};

/** A player's record as the close writes it: `streak` ending on `last`. */
const player = (id: string, streak: number, last: string) =>
  fake.redis.hSet(`user:${id}`, { name: id, streak: String(streak), best: '500', last, days: '0'.repeat(14), flairOn: '0', seasonTotal: '0', daysRaced: '1', longest: String(streak) });

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('POST /api/remind', () => {
  it('needs a login and a true or false', async () => {
    expect((await remind(true)).status).toBe(401);
    login(1);
    expect((await remind('yes')).status).toBe(400);
    expect((await call('POST', '/api/remind', 'not json')).status).toBe(400);
    expect(note.optInCurrentUser).not.toHaveBeenCalled();
  });

  it('opts the player in and out, and stores the choice in their record', async () => {
    login(1);
    expect((await remind(true)).json).toEqual({ available: true, on: true });
    expect(note.optInCurrentUser).toHaveBeenCalledTimes(1);
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'remind')).toBe('1');
    expect(await fake.redis.zScore('remind:users', uidOf(1))).toBe(Date.now()); // this installation's own list
    expect(fake.redis.ttl.get('remind:users')).toBe(2_592_000);
    expect((await initOf()).user?.remind).toBe(true);
    expect((await remind(false)).json).toEqual({ available: true, on: false });
    expect(note.optOutCurrentUser).toHaveBeenCalledTimes(1);
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'remind')).toBe('0');
    expect(await fake.redis.zScore('remind:users', uidOf(1))).toBeUndefined(); // turned off: gone from the list
    expect((await initOf()).user?.remind).toBeUndefined();
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'name')).toBe('player1'); // a blank record was made for a player with none, and it expires like any
    expect(fake.redis.ttl.get(`user:${uidOf(1)}`)).toBe(2_592_000);
  });

  it.each(['refuse', 'throw'] as const)('answers { available: false } when Reddit says %s, logs it once, and stops offering the toggle', async (mode) => {
    const err = silent();
    note.mode = mode;
    login(1);
    expect((await remind(true)).json).toEqual({ available: false });
    expect((await remind(true)).json).toEqual({ available: false });
    expect(err).toHaveBeenCalledTimes(1);
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'remind')).toBeUndefined();
    expect(await fake.redis.zScore('remind:users', uidOf(1))).toBeUndefined(); // a refused opt-in is not on the list
    expect((await initOf()).user?.remindUnavailable).toBe(true);
    login(2);
    expect((await initOf()).user?.remindUnavailable).toBe(true); // everyone, not only the one who asked
    expect(fake.redis.ttl.get('remind:off')).toBe(3600); // an hour on the flag is gone: the app may be in the beta by then
    await fake.redis.del('remind:off');
    note.mode = 'ok';
    expect((await initOf()).user?.remindUnavailable).toBeUndefined();
  });

  it('takes a player off the list of this installation when they turn reminders off, even when Reddit refuses the opt-out', async () => {
    silent();
    login(1);
    await remind(true);
    note.mode = 'refuse';
    expect((await remind(false)).json).toEqual({ available: false });
    expect(await fake.redis.zScore('remind:users', uidOf(1))).toBeUndefined();
    note.mode = 'ok';
    note.optedIn = [uidOf(1)]; // Reddit still has them, but this install does not
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(note.enqueue).not.toHaveBeenCalled();
  });

  it('shows no reminder fields to a logged-out viewer', async () => {
    logout();
    expect((await initOf()).user).toBeNull();
  });
});

describe('the reminders when the race post goes up', () => {
  const people = 2500;
  const ids = Array.from({ length: people }, (_, i) => `t2_fan${i}`);

  /** Each fifth player raced yesterday with a streak of 4; each seventh has an old streak that has run out. */
  async function crowd(): Promise<void> {
    for (const [i, id] of ids.entries()) {
      if (i % 5 === 0) await player(id, 4, DAY);
      else if (i % 7 === 0) await player(id, 9, addDays(DAY, -5));
    }
    await optIn(...ids);
  }

  it('queues one reminder for each opted-in player, in batches of at most 1000, with the streak in the wording when it is alive', async () => {
    await crowd();
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const post = fake.reddit.posts.find((p) => p.postData?.kind === 'race' && p.postData.day === NEXT)!;
    expect(note.enqueued.every((e) => e.title === 'Gearfolk' && e.recipients.length >= 1 && e.recipients.length <= 1000)).toBe(true);
    const all = note.enqueued.flatMap((e) => e.recipients.map((r) => ({ ...r, body: e.body })));
    expect(all).toHaveLength(people);
    expect(new Set(all.map((r) => r.userId)).size).toBe(people);
    expect(all.every((r) => r.link === post.id)).toBe(true);
    const kept = all.filter((r) => r.body === "Today's race is up. Keep your {{streak}}-day streak.");
    const plain = all.filter((r) => r.body === "Today's race is up.");
    expect(kept.length + plain.length).toBe(people);
    expect(kept).toHaveLength(people / 5);
    expect(kept.every((r) => r.data.streak === '4')).toBe(true);
    expect(plain.every((r) => Object.keys(r.data).length === 0)).toBe(true);
    expect(note.isOptedIn).toHaveBeenCalledTimes(people); // each one on this install's list is checked, nobody else
    expect(note.listOptedInUsers).not.toHaveBeenCalled(); // the app-wide list is never read
  });

  it('is sent once for a post: the same day again, or the install trigger repeated, queues nothing more', async () => {
    await optIn('t2_a');
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    await call('POST', '/internal/cron/rollover');
    await call('POST', '/internal/menu/post-race', {});
    expect(note.enqueued.flatMap((e) => e.recipients)).toHaveLength(1);
  });

  it('tells a player who has no streak just that the race is up', async () => {
    await optIn('t2_new');
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(note.enqueued).toHaveLength(1);
    expect(note.enqueued[0]).toMatchObject({ body: "Today's race is up.", recipients: [{ userId: 't2_new', data: {} }] });
  });

  it('sends nothing when nobody opted in', async () => {
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(note.enqueue).not.toHaveBeenCalled();
  });

  it('a player who raced before opting in gets their own streak from the real finish', async () => {
    await playRanked(1, 20_000, { swaps: 0 });
    await optIn(uidOf(1));
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(note.enqueued.at(-1)).toMatchObject({ body: "Today's race is up. Keep your {{streak}}-day streak.", recipients: [{ userId: uidOf(1), data: { streak: '1' } }] });
  });

  it('logs and carries on when Reddit will not list the opted-in players: the post is still made and the job answers', async () => {
    const err = silent();
    await optIn('t2_a');
    note.mode = 'throw';
    at(`${NEXT}T00:00:00.000Z`);
    expect((await call<{ status: string }>('POST', '/internal/cron/rollover')).json.status).toBe('done');
    expect(fake.reddit.posts.filter((p) => p.postData?.kind === 'race')).toHaveLength(2);
    expect(note.enqueue).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('could not check 1'));
    expect(await fake.redis.zScore('remind:users', 't2_a')).toBeDefined(); // not knowing is not a reason to forget them
  });

  it('logs and carries on when the reminder list itself cannot be read', async () => {
    const err = silent();
    const real = fake.redis.zRange.bind(fake.redis);
    vi.spyOn(fake.redis, 'zRange').mockImplementation(async (...a: Parameters<typeof real>) => {
      if (a[0] === 'remind:users') throw new Error('redis down');
      return real(...a);
    });
    at(`${NEXT}T00:00:00.000Z`);
    expect((await call<{ status: string }>('POST', '/internal/cron/rollover')).json.status).toBe('done');
    expect(err).toHaveBeenCalledWith('reminders: could not read the reminder list', expect.anything());
  });

  it('a refused batch is logged and the other batch still goes out', async () => {
    const err = silent();
    await player('t2_streaky', 3, DAY);
    await optIn('t2_streaky', 't2_plain');
    note.enqueue.mockRejectedValueOnce(new Error('rate limited'));
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(note.enqueue).toHaveBeenCalledTimes(2);
    expect(note.enqueued).toHaveLength(1);
    expect(err).toHaveBeenCalled();
  });

  it('counts failures Reddit reports without throwing', async () => {
    const err = silent();
    await optIn('t2_a', 't2_b');
    note.enqueue.mockResolvedValueOnce({ successCount: 1, failureCount: 1, errors: [{ userId: 't2_b', message: 'opted out' }] });
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(err).toHaveBeenCalledWith(expect.stringContaining('1 of 2'), expect.anything());
  });
});

describe('reminders belong to the installation (the SDK does not say its opted-in list is per install)', () => {
  const told = (): string[] => note.enqueued.flatMap((e) => e.recipients.map((r) => r.userId));
  const rollover = async (): Promise<void> => {
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
  };

  it('never notifies a player who opted in through another installation, though Reddit lists them as opted in', async () => {
    await optIn('t2_here');
    note.optedIn.push('t2_elsewhere', 't2_far_away'); // on the app-wide list, not on this install's
    await rollover();
    expect(told()).toEqual(['t2_here']);
    expect(note.isOptedIn.mock.calls.map((c) => c[0])).toEqual(['t2_here']); // the others were not even looked at
  });

  it('drops a player who has since opted out on Reddit: not told, and gone from the list for the next day', async () => {
    await optIn('t2_here', 't2_left');
    note.optedIn = ['t2_here'];
    await rollover();
    expect(told()).toEqual(['t2_here']);
    expect(await fake.redis.zScore('remind:users', 't2_left')).toBeUndefined();
    expect(await fake.redis.zScore('remind:users', 't2_here')).toBeDefined();
  });

  it('does what the player did in the app: turn on, get told; turn off, not told', async () => {
    login(1);
    await remind(true);
    login(2);
    await remind(true);
    await remind(false);
    note.optedIn.push('t2_elsewhere');
    await rollover();
    expect(told()).toEqual([uidOf(1)]);
  });
});
