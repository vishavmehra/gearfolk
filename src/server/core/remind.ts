// Push reminders (P2): a player opts in from the score card, and when the day's race post goes up everyone who opted in gets one notification that links to it.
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
/** How many opted-in users are listed per request, and how many records are read at once. */
const READ = 50;
/** ponytail: ten pages (10,000 opted-in players) per post, so the daily job stays well inside the request time limit; raise it, or page across several jobs, if more ever opt in. */
const MAX_PAGES = 10;

/** Set for an hour after Reddit refuses a notifications call, so the toggle is not offered to everyone and then dropped on the first tap. */
const OFF = 'remind:off';
const OFF_SECONDS = 3600;

/** `POST /api/remind`: opt the player in or out of push reminders. A refusal (the beta is closed to this app) or any failure answers `{ available: false }`. */
export async function setRemind(on: unknown): Promise<RemindResponse> {
  if (typeof on !== 'boolean') throw new ApiError(400, 'on must be true or false');
  const uid = needUser();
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
  await touch(k.user(uid));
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
 * Tells everyone who opted in that `day`'s race is up, linking to `postId`. A player with a live streak is told to keep it (a second batch with its own
 * wording, the number filled in from each recipient's data). Returns how many reminders were queued. Never throws: a refusal or an outage is logged.
 */
export async function remindOptedIn(postId: `t3_${string}`, day: DayKey): Promise<number> {
  let queued = 0;
  try {
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { userIds, next } = await notifications.listOptedInUsers({ limit: BATCH, after });
      const ids = userIds.filter((id): id is `t2_${string}` => id.startsWith('t2_'));
      const streaks: number[] = [];
      for (let at = 0; at < ids.length; at += READ) {
        streaks.push(...(await Promise.all(ids.slice(at, at + READ).map(async (id) => shownStreak(await loadUser(id), day)))));
      }
      const plain = ids.flatMap((userId, i) => ((streaks[i] ?? 0) > 0 ? [] : [{ userId, link: postId, data: {} }]));
      const kept = ids.flatMap((userId, i) => ((streaks[i] ?? 0) > 0 ? [{ userId, link: postId, data: { streak: String(streaks[i]) } }] : []));
      queued += (await send(BODY, plain)) + (await send(BODY_STREAK, kept));
      if (!next || userIds.length === 0) break;
      after = next;
    }
  } catch (e) {
    console.error('reminders: could not list the opted-in players', e);
  }
  return queued;
}
