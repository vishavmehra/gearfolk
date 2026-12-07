import { context, reddit, redis } from '@devvit/web/server';
import type { DayKey, ScoreCard, ShareResponse } from '../../shared/api';
import { rankOf, readLive } from './board';
import { ApiError } from './errors';
import { k } from './keys';
import { challengeOf } from './challenge';
import { resolvePost } from './post';
import { touch } from './store';
import { today } from './time';
import { loadUser, shownStreak } from './user';

/** Display names of the machines, for the share line (the ids are internal). */
export const MACHINE_NAMES: Readonly<Record<string, string>> = {
  music_box: 'Music Box',
  carousel: 'Carousel',
  windmill: 'Windmill',
  clock_tower: 'Clock Tower',
  well: 'Well',
  belfry: 'Belfry',
};

/** 41230 becomes `0:41`. */
export const clock = (ms: number): string => {
  const s = Math.floor(Math.max(ms, 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The comment body: spoiler-free (no parts, no sockets) and without a URL or a user mention. */
export function shareText(i: { seasonDay: number; day: DayKey; machine: string; card: ScoreCard; rank?: number; racers: number; streak: number }): string {
  const place = i.rank ? `, place ${i.rank} of ${i.racers}` : '';
  const streak = i.streak > 1 ? ` ${i.streak}-day streak.` : '';
  return `Gearfolk day ${i.seasonDay} (${i.day}): mended the ${MACHINE_NAMES[i.machine] ?? 'machine'}. ${i.card.total} points in ${clock(i.card.ms)}${place}.${streak}`;
}

/** `POST /api/share`: replies to the day's sticky comment as the player, once a day. */
export async function shareScore(): Promise<ShareResponse> {
  const uid = context.userId;
  if (!uid) throw new ApiError(401, 'log in to share your score');
  const post = await resolvePost();
  if (post.kind !== 'race') throw new ApiError(400, 'only a race post has a score thread');
  if (!post.stickyId) throw new ApiError(404, 'this post has no score thread');
  const raw = await redis.hGet(k.run(post.day, uid), 'card');
  if (!raw) throw new ApiError(400, 'finish a ranked run first');

  const shareKey = k.share(post.day);
  if (!(await redis.hSetNX(shareKey, uid, 'pending'))) throw new ApiError(409, 'you already shared today');

  try {
    const [challenge, rank, live, rec] = await Promise.all([challengeOf(post.day), rankOf(post.day, uid), readLive(post.day), loadUser(uid)]);
    const text = shareText({
      seasonDay: challenge.seasonDay,
      day: post.day,
      machine: challenge.machine,
      card: JSON.parse(raw) as ScoreCard,
      rank,
      racers: live.racers,
      streak: shownStreak(rec, today()),
    });
    const comment = await reddit.submitComment({ id: post.stickyId as `t1_${string}`, text, runAs: 'USER' });
    await redis.hSet(shareKey, { [uid]: comment.id });
    await touch(shareKey);
  } catch (e) {
    await redis.hDel(shareKey, [uid]); // give the slot back: nothing was posted
    console.error('share failed', e);
    throw new ApiError(502, 'the reply could not be posted');
  }
  return { ok: true };
}

/** `onCommentDelete`: forget a deleted score reply (the player may share again) or a deleted sticky prompt. */
export async function dropComment(commentId: string, postId: string): Promise<void> {
  const info = await redis.hGetAll(k.post(postId));
  if (!info.day) return;
  await redis.del(k.tip(info.day)); // a deleted comment may have been the cached tip: the next bench asks again
  if (info.sticky === commentId) await redis.hDel(k.post(postId), ['sticky']);
  const shares = await redis.hGetAll(k.share(info.day));
  const gone = Object.keys(shares).filter((uid) => shares[uid] === commentId);
  if (gone.length > 0) await redis.hDel(k.share(info.day), gone);
}
