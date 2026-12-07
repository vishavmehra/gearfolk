// Push reminders (P2): a player opts in from the score card, and when the day's race post goes up everyone who opted in here gets one notification that links to it.
// Who "opted in here" is this installation's own sorted set (`remind:users`): the SDK does not say whether `listOptedInUsers` is per installation or app-wide, and if it
// were app-wide every install would notify every player of every install. So the set decides who is a candidate and `isOptedIn` confirms they still are.
// The notifications API is a Reddit beta and may be refused for this app: then the opt-in answers `{ available: false }`, the client hides its toggle, and nothing
// else changes. Reminders are never required and every failure is logged and swallowed.

import { notifications, redis } from '@devvit/web/server';
import type { DayKey, RemindResponse } from '../../shared/api';
import { ApiError } from './errors';
import { k } from './keys';
import { needUser, viewerName } from './post';
import { touch } from './store';
import { blankUser, loadUser, saveUser, shownStreak } from './user';

/** The most recipients one `enqueue` call takes. */
const BATCH = 1000;
/** How many records are read (and opt-in checks made) at once. */
const READ = 50;
/** ponytail: ten pages (10,000 opted-in players) per post, so the daily job stays well inside the request time limit; raise it, or page across several jobs, if more ever opt in. */
const MAX_PAGES = 10;

/** `userId -> when they opted in here`: this installation's reminder list. Holds user ids, so it expires like the records do (see `touch`), and a player Reddit reports as no longer opted in is dropped from it. */
const USERS = 'remind:users';

/** Set for an hour after Reddit refuses a notifications call, so the toggle is not offered to everyone and then dropped on the first tap. */
const OFF = 'remind:off';
const OFF_SECONDS = 3600;

/** `POST /api/remind`: opt the player in or out of push reminders. A refusal (the beta is closed to this app) or any failure answers `{ available: false }`. */
export async function setRemind(on: unknown): Promise<RemindResponse> {
  if (typeof on !== 'boolean') throw new ApiError(400, 'on must be true or false');
  const uid = needUser();
  if (!on) await redis.zRem(USERS, [uid]); // whatever Reddit answers, this install stops reminding them
  try {
    const res = on ? await notifications.optInCurrentUser() : await notifications.optOutCurrentUser();
    if (!res.success) throw new Error(res.message ?? 'refused');
  } catch (e) {
    if (!(await redis.get(OFF))) console.error('push reminders are not available here', e); // logged once an hour, not once a tap
    await redis.set(OFF, '1');
    await redis.expire(OFF, OFF_SECONDS);
    return { available: false };
  }
  await saveUser(uid, (await loadUser(uid)) ?? blankUser(await viewerName())); // an opt-in from a player with no record yet creates a blank one, as the flair does
  await redis.hSet(k.user(uid), { remind: on ? '1' : '0' });
  if (on) await redis.zAdd(USERS, { member: uid, score: Date.now() });
  await touch(k.user(uid), USERS);
  return { available: true, on };
}

/** What `/api/init` adds to the viewer: whether they opted in, or that reminders are unavailable. Never throws. */
export async function remindState(uid: string): Promise<{ remind?: true; remindUnavailable?: true }> {
  try {
    const [mine, off] = await Promise.all([redis.hGet(k.user(uid), 'remind'), redis.get(OFF)]);
    return off ? { remindUnavailable: true } : mine === '1' ? { remind: true } : {};
  } catch {
    return {};
  }
}

/** Sends one batch (at most 1000 recipients, one body); a failure is logged and the next batch still goes out. Returns how many were queued. */
async function send(body: string, recipients: { userId: `t2_${string}`; link: `t3_${string}`; data: { [key: string]: string } }[]): Promise<number> {
  if (recipients.length === 0) return 0;
  try {
    const res = await notifications.enqueue({ title: 'Gearfolk', body, recipients });
    if (res.failureCount > 0) console.error(`reminders: ${res.failureCount} of ${recipients.length} were not queued`, res.errors.slice(0, 3));
    return res.successCount;
  } catch (e) {
    console.error('reminders: enqueue failed', e);
    return 0;
  }
}

const BODY = "Today's race is up.";
const BODY_STREAK = "Today's race is up. Keep your {{streak}}-day streak.";

/**
 * Tells everyone who opted in here that `day`'s race is up, linking to `postId`. The candidates are this installation's own list, in pages of 1000; each is checked
 * with `isOptedIn` (a player who has opted out on Reddit since is dropped from the list and not told). A player with a live streak is told to keep it (a second batch
 * with its own wording, the number filled in from each recipient's data). Returns how many reminders were queued. Never throws: a refusal or an outage is logged.
 */
export async function remindOptedIn(postId: `t3_${string}`, day: DayKey): Promise<number> {
  let queued = 0;
  const gone: string[] = [];
  let unsure = 0;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const rows = await redis.zRange(USERS, page * BATCH, page * BATCH + BATCH - 1, { by: 'rank' });
      const ids = rows.map((r) => r.member).filter((id): id is `t2_${string}` => id.startsWith('t2_'));
      const told: { userId: `t2_${string}`; streak: number }[] = [];
      for (let at = 0; at < ids.length; at += READ) {
        await Promise.all(
          ids.slice(at, at + READ).map(async (userId) => {
            const on = await notifications.isOptedIn(userId).catch(() => undefined);
            if (on === undefined) unsure++;
            else if (!on) gone.push(userId);
            else told.push({ userId, streak: shownStreak(await loadUser(userId), day) });
          }),
        );
      }
      const plain = told.filter((t) => t.streak <= 0).map(({ userId }) => ({ userId, link: postId, data: {} }));
      const kept = told.filter((t) => t.streak > 0).map(({ userId, streak }) => ({ userId, link: postId, data: { streak: String(streak) } }));
      queued += (await send(BODY, plain)) + (await send(BODY_STREAK, kept));
      if (rows.length < BATCH) break;
    }
    if (gone.length > 0) await redis.zRem(USERS, gone);
    if (unsure > 0) console.error(`reminders: could not check ${unsure} players, so they were skipped`);
  } catch (e) {
    console.error('reminders: could not read the reminder list', e);
  }
  return queued;
}
