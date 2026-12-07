import { context, redis, reddit } from '@devvit/web/server';
import type { DayKey } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { ApiError } from './errors';
import { k } from './keys';
import { today } from './time';

/** What the current request's post is: the kind and the pinned day (never trusted from the client). */
export interface PostInfo {
  kind: 'race' | 'gazette';
  day: DayKey;
  postId?: string;
  /** The app's sticky prompt comment that score replies go under. */
  stickyId?: string;
  /** True on a moderator's Grand Build preview post: nothing on it is ever ranked. */
  preview?: boolean;
}

const isKind = (v: unknown): v is PostInfo['kind'] => v === 'race' || v === 'gazette';

/** The post this request runs in. `postData` first; the `post:{id}` hash second; otherwise today's race (no post context). */
export async function resolvePost(): Promise<PostInfo> {
  const postId = context.postId;
  const pd = context.postData as { kind?: unknown; day?: unknown } | undefined;
  const hash = postId ? await redis.hGetAll(k.post(postId)) : {};
  const kind = isKind(pd?.kind) ? pd.kind : isKind(hash.kind) ? hash.kind : 'race';
  const dayRaw = isKind(pd?.kind) ? pd.day : hash.day;
  const day = isDateKey(dayRaw) ? dayRaw : today();
  const preview = kind === 'race' && (isKind(pd?.kind) ? (pd as { preview?: unknown }).preview === true : hash.preview === '1');
  return { kind, day, postId, stickyId: hash.sticky, ...(preview ? { preview } : {}) };
}

/** The day the season began. Read-only on purpose (a logged-out request must write nothing); install and upgrade write it. */
export async function seasonStart(): Promise<DayKey> {
  const have = await redis.hGet(k.cfg, 'seasonStart');
  return isDateKey(have) ? have : today();
}

/** Writes `cfg.seasonStart` once, to today, and returns it. */
export async function ensureSeasonStart(): Promise<DayKey> {
  await redis.hSetNX(k.cfg, 'seasonStart', today());
  return seasonStart();
}

/** The logged-in player's id, or a 401. */
export function needUser(): string {
  const uid = context.userId;
  if (!uid) throw new ApiError(401, 'log in first');
  return uid;
}

/** The viewer's display name, or 'anonymous' when Reddit does not give one. */
export async function viewerName(): Promise<string> {
  return context.username ?? (await reddit.getCurrentUsername()) ?? 'anonymous';
}

/** `onPostDelete`: forget the post's mapping and, for a race post, the score replies that lived under it. */
export async function dropPost(postId: string): Promise<void> {
  const info = await redis.hGetAll(k.post(postId));
  if (!info.day) return;
  await redis.del(k.post(postId));
  if (info.kind === 'race') {
    if ((await redis.get(k.dayPost(info.day))) === postId) await redis.del(k.dayPost(info.day));
    await redis.del(k.share(info.day));
  } else if ((await redis.get(k.gazPost(info.day))) === postId) {
    await redis.del(k.gazPost(info.day));
  }
}

/** Remembers a post the app created. The hash holds no user id, so it has no TTL; `onPostDelete` removes it. */
export async function rememberPost(postId: string, kind: PostInfo['kind'], day: DayKey, preview = false): Promise<void> {
  await redis.hSet(k.post(postId), { kind, day, ...(preview ? { preview: '1' } : {}) });
}
