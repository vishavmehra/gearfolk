import { reddit, redis } from '@devvit/web/server';
import type { DayKey, TipResponse } from '../../shared/api';
import { k } from './keys';

/** How long a day's tip is cached, seconds (a miss is cached too: a post with no tip costs one Reddit call per window). */
export const TIP_TTL = 300;
export const TIP_MIN = 4;
export const TIP_MAX = 160;
/** Most comments checked against the finisher records for one pick; the top-voted ones come first. */
const MAX_CHECKS = 25;

type Tip = NonNullable<TipResponse['tip']>;

/** What the picker needs of a Reddit comment (a plain shape, so a test builds one without the Devvit model). */
export interface TipComment {
  body: string;
  authorId: string | undefined;
  authorName: string;
  score: number;
  /** Epoch milliseconds. */
  createdAt: number;
  removed: boolean;
  spam: boolean;
}

const LINK = /http|www\.|\]\(/i;
const SPOILER = />!([\s\S]+?)!</g;
const NAME = /^[\w-]{3,20}$/;
// eslint-disable-next-line no-control-regex -- control and bidi-override characters are exactly what is stripped
const ODD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The hint a comment body offers, or null when the comment is not a tip: it starts with `Tip:` (any case), carries Reddit spoiler markup `>!...!<`,
 * is one paragraph without a link, and the hint (the spoiler text; words outside it are not shown) is 4 to 160 characters.
 */
export function tipText(body: string): string | null {
  const text = body.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').trim();
  if (!/^tip:/i.test(text) || LINK.test(text) || /\n\s*\n/.test(text)) return null;
  const rest = text.replace(/^tip:/i, '').replace(/>!|!</g, '').trim();
  const hint = [...text.matchAll(SPOILER)]
    .map((m) => (m[1] ?? '').replace(/\s+/g, ' ').replace(ODD_CHARS, '').trim())
    .filter(Boolean)
    .join(' ');
  return rest.length <= TIP_MAX && hint.length >= TIP_MIN && hint.length <= TIP_MAX ? hint : null;
}

/** The best tip among `comments`: the highest score wins, the earlier comment on a tie, and its author must have finished (`finished(uid)`). */
export async function pickTip(comments: readonly TipComment[], finished: (uid: string) => Promise<boolean>): Promise<Tip | null> {
  const ranked = comments
    .flatMap((c) => {
      const text = c.removed || c.spam || !c.authorId || !NAME.test(c.authorName) ? null : tipText(c.body);
      return text && c.authorId ? [{ text, uid: c.authorId, author: c.authorName, score: c.score, at: c.createdAt }] : [];
    })
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, MAX_CHECKS);
  for (const c of ranked) if (await finished(c.uid)) return { text: c.text, author: c.author };
  return null;
}

const asTip = (v: unknown): Tip | null => {
  const t = v as Partial<Tip> | null;
  return t && typeof t.text === 'string' && typeof t.author === 'string' ? { text: t.text, author: t.author } : null;
};

/** `GET /api/tip`: the day's tip from the comments on its race post, cached for `TIP_TTL` seconds. A Reddit failure answers no tip and caches nothing. */
export async function tipFor(day: DayKey): Promise<TipResponse> {
  const cached = await redis.get(k.tip(day));
  if (cached !== undefined) {
    try {
      return { tip: asTip(JSON.parse(cached)) };
    } catch {
      // a damaged entry is a miss
    }
  }
  const postId = await redis.get(k.dayPost(day));
  if (!postId) return { tip: null };
  let tip: Tip | null;
  try {
    const list = await reddit.getComments({ postId: postId as `t3_${string}`, limit: 100, pageSize: 100, sort: 'top' }).all();
    const comments = list.map((c) => ({
      body: c.body,
      authorId: c.authorId,
      authorName: c.authorName,
      score: c.score,
      createdAt: c.createdAt.getTime(),
      removed: c.removed,
      spam: c.spam,
    }));
    tip = await pickTip(comments, async (uid) => !!(await redis.hGet(k.run(day, uid), 'finish')));
  } catch (e) {
    console.error('tip lookup failed', e);
    return { tip: null };
  }
  await redis.set(k.tip(day), JSON.stringify(tip));
  await redis.expire(k.tip(day), TIP_TTL);
  return { tip };
}
