import { reddit, redis } from '@devvit/web/server';
import type { DayKey, PostData } from '../../shared/api';
import { closeDay } from './close';
import { buildGazette, gazetteMarkdown, saveGazette } from './gazette';
import { k } from './keys';
import { challengeOf } from './challenge';
import { ensureSeasonStart, rememberPost } from './post';
import { remindOptedIn } from './remind';
import { postHourUtc, schedulePost } from './settings';
import { touch } from './store';
import { addDays, today } from './time';

export interface Ensured {
  postId: string;
  /** False when the post already existed and nothing was created. */
  created: boolean;
}

/** Posts the app's own sticky prompt comment under a race post and remembers its id. A failure leaves the post without a score thread. */
async function ensureSticky(postId: string, day: DayKey): Promise<void> {
  if (await redis.hGet(k.post(postId), 'sticky')) return;
  try {
    const comment = await reddit.submitComment({
      id: postId as `t3_${string}`,
      text: `Score cards for ${day} go here. Finish the repair, then use the share button in the game to reply to this comment.`,
      runAs: 'APP',
    });
    await comment.distinguish(true);
    await redis.hSet(k.post(postId), { sticky: comment.id });
  } catch (e) {
    console.error('sticky comment failed', e);
  }
}

/** Today's (or any day's) race post, created once: `daypost:{day}` is the guard. Also gives the post its sticky prompt comment. */
export async function ensureRacePost(day: DayKey): Promise<Ensured> {
  await ensureSeasonStart();
  const have = await redis.get(k.dayPost(day));
  if (have) {
    await ensureSticky(have, day);
    return { postId: have, created: false };
  }
  const c = await challengeOf(day);
  const postData: PostData = { kind: 'race', day };
  const post = await reddit.submitCustomPost({
    title: c.grand ? `Gearfolk, day ${c.seasonDay}: Grand Build Sunday` : `Gearfolk, day ${c.seasonDay}: ${c.letter.sender} needs a hand`,
    entry: 'default',
    postData,
    textFallback: { text: `Gearfolk daily repair for ${day}.\n\n${c.letter.sender} writes: ${c.letter.message}\n\nOpen this post in the Reddit app or on the new site to play.` },
  });
  await redis.set(k.dayPost(day), post.id);
  await touch(k.dayPost(day));
  await rememberPost(post.id, 'race', day);
  await ensureSticky(post.id, day);
  await remindOptedIn(post.id, day); // push reminders to the players who asked; never throws
  return { postId: post.id, created: true };
}

/** The day a Grand Build preview post is pinned to: a Sunday long before the season, so it is the Grand Build, it is never today (every run is practice) and no board, run or league data ever sits under it. */
export const GRAND_PREVIEW_DAY: DayKey = '2026-01-04';

/**
 * Mod menu "Grand Build preview": a practice-only post of the Sunday Grand Build, for any day of the week. It is the race post of `GRAND_PREVIEW_DAY`, so it is
 * created once (`daypost:` is the guard; deleting the post clears it), has no sticky score thread, sends no push reminder and never touches the ranked board,
 * streaks, league, badges or the Great Clock: a preview run is never ranked (`startRace` and `finishRace` refuse it by the `preview` flag).
 */
export async function ensurePreviewPost(): Promise<Ensured> {
  const day = GRAND_PREVIEW_DAY;
  const have = await redis.get(k.dayPost(day));
  if (have) return { postId: have, created: false };
  await ensureSeasonStart();
  const postData: PostData = { kind: 'race', day, preview: true };
  const post = await reddit.submitCustomPost({
    title: 'Gearfolk: Grand Build preview (practice only)',
    entry: 'default',
    postData,
    textFallback: { text: 'Gearfolk Grand Build preview.\n\nA practice build of the Sunday Grand Build. Nothing here is ranked.\n\nOpen this post in the Reddit app or on the new site to play.' },
  });
  await redis.set(k.dayPost(day), post.id);
  await touch(k.dayPost(day));
  await rememberPost(post.id, 'race', day, true);
  return { postId: post.id, created: true };
}

/** The Gazette of a day, posted once: `gazpost:{day}` is the guard. */
export async function ensureGazettePost(day: DayKey): Promise<Ensured> {
  const have = await redis.get(k.gazPost(day));
  if (have) return { postId: have, created: false };
  const data = await buildGazette(day, await closeDay(day));
  await saveGazette(data);
  const postData: PostData = { kind: 'gazette', day };
  const post = await reddit.submitCustomPost({
    title: `Gearfolk Gazette: ${day}`,
    entry: 'gazette',
    postData,
    textFallback: { text: gazetteMarkdown(data) },
  });
  await redis.set(k.gazPost(day), post.id);
  await touch(k.gazPost(day));
  await rememberPost(post.id, 'gazette', day);
  return { postId: post.id, created: true };
}

export interface RolloverResult {
  /** True when this call did the work; false when the day had already rolled over. */
  ran: boolean;
  gazette?: Ensured;
  race?: Ensured;
  /** True when the mod's post hour is later than now and the race post was handed to the scheduler instead of being created. */
  scheduled?: boolean;
}

/** Today's race post at the mod's chosen hour (P2): at midnight (the default, or the fallback) it goes up now; later it is left to a one-off scheduled job. */
async function openRace(day: DayKey): Promise<{ race?: Ensured; scheduled?: boolean }> {
  if (await schedulePost(day, await postHourUtc())) return { scheduled: true };
  return { race: await ensureRacePost(day) };
}

/**
 * The daily job for `newDay`: closes the day before (its Gazette) and opens `newDay` (its race post). The flag makes a repeated delivery a no-op;
 * both posts also have their own once-only guards, so a half-finished run can be repeated by hand.
 * ponytail: the flag is an atomic counter, but the post guards are check-then-create, so a mod menu click at the same instant as the job could double-post.
 */
export async function rollover(newDay: DayKey = today()): Promise<RolloverResult> {
  if ((await redis.incrBy(k.rollover(newDay), 1)) !== 1) return { ran: false };
  await touch(k.rollover(newDay));
  try {
    const prev = addDays(newDay, -1);
    const raced = !!(await redis.get(k.dayPost(prev)));
    const gazette = raced ? await ensureGazettePost(prev) : undefined; // no Gazette for a day the app had no race on
    return { ran: true, gazette, ...(await openRace(newDay)) };
  } catch (e) {
    await redis.del(k.rollover(newDay)); // let the next try start over
    throw e;
  }
}

/** Mod menu "close a day now": posts today's Gazette from the results so far (for testing and the demo). */
export const closeDayNow = (): Promise<Ensured> => ensureGazettePost(today());

/** Install: the season starts today and the first race post goes up. Upgrade runs the same steps: both are safe to repeat. */
export async function setUp(): Promise<Ensured> {
  await ensureSeasonStart();
  return ensureRacePost(today());
}
