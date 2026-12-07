// The Town League (P2): every installation of the app writes the day's score to global Redis at its close, and the Gazette reads the weekly table back.
// Global Redis is shared by every subreddit that has the app, so this needs no HTTP fetch. It is best effort: any failure is logged and the close and the
// Gazette carry on without the league. Nothing here is a user id: the keys hold subreddit names, scores and counts, and expire after 30 days like the rest.
// A subreddit's name is only ever written when the subreddit is public AND its mods have not turned the league off (`joinLeague`); a subreddit that is
// private or restricted, or whose type cannot be read, takes no part: it writes nothing and its Gazette shows no league.

import { context, reddit, redis, settings } from '@devvit/web/server';
import type { DayKey, LeagueData, LeagueRow, LeagueTown } from '../../shared/api';
import { guildScore } from './guild';
import { TTL_USER } from './keys';
import { hostTown } from './settings';
import { addDays, isoWeek, weekDays } from './time';

/** The rows the Gazette shows. */
const TOP = 10;

/** `subreddit -> that week's total`, one zset per ISO week (the week the guild cup uses). */
const boardKey = (week: string): string => `league:${week}`;
/** One subreddit's facts: `town`, `fin` and `finWeek` (finishers of that week), `lastDay`, and the per-day `d:{day}` score and `f:{day}` finishers that keep a repeated close from counting twice. */
const metaKey = (subreddit: string): string => `leaguemeta:${subreddit}`;

/** The mod setting that lets a subreddit take part (`devvit.json`, a checkbox, on by default). */
const JOIN_KEY = 'joinLeague';

/** What the mods chose: true (also when unset, the default) or false; undefined when the setting cannot be read, which counts as "no" without being taken as the mods' own choice. */
async function joinSetting(): Promise<boolean | undefined> {
  try {
    return (await settings.get<boolean>(JOIN_KEY)) !== false;
  } catch (e) {
    console.error('league setting read failed', e);
    return undefined;
  }
}

/** True when this subreddit may be named in the league: the mods have it on and the subreddit is public. A type that cannot be read counts as not public. */
async function takesPart(join: boolean | undefined): Promise<boolean> {
  if (join !== true) return false;
  try {
    return (await reddit.getCurrentSubreddit()).type === 'public';
  } catch (e) {
    console.error('league: could not read the subreddit type', e);
    return false;
  }
}

/** The town this installation hosts on `day` (default today): the `town` mod setting, read by the one resolver the race uses (`hostTown`, settings.ts). */
export const hostedTown = (day?: DayKey): Promise<LeagueTown> => hostTown(day);

/**
 * Adds `day`'s score to this subreddit's weekly total in the league. `totals` is every finisher's total for the day; the day's score is the guild formula
 * (the average of the top 10 plus the participation bonus). Repeating the close for the same day changes nothing: the day's score is remembered and only
 * the difference is added. Writes nothing for a subreddit that is not public or whose mods turned the league off (and takes this week's row back down in the
 * second case, so a mod who switches it off disappears from the table). Never throws.
 */
export async function recordLeague(day: DayKey, totals: number[]): Promise<void> {
  if (totals.length === 0) return;
  try {
    const g = redis.global;
    const sub = context.subredditName;
    const join = await joinSetting();
    if (!(await takesPart(join))) {
      if (join === false) await Promise.all([g.zRem(boardKey(isoWeek(day)), [sub]), g.del(metaKey(sub))]);
      return;
    }
    const week = isoWeek(day);
    const meta = metaKey(sub);
    const score = guildScore([...totals].sort((a, b) => b - a), totals.length);
    const before = Number((await g.hGet(meta, `d:${day}`)) ?? 0);
    await g.zIncrBy(boardKey(week), sub, score - before);
    await g.hSet(meta, { [`d:${day}`]: String(score), [`f:${day}`]: String(totals.length) });
    const fin = (await g.hMGet(meta, weekDays(day).map((d) => `f:${d}`))).reduce<number>((a, v) => a + (Number(v) || 0), 0);
    await g.hSet(meta, { town: await hostedTown(day), fin: String(fin), finWeek: week, lastDay: day });
    await g.hDel(meta, [`d:${addDays(day, -8)}`, `f:${addDays(day, -8)}`]); // a week is never closed again after this
    await Promise.all([g.expire(boardKey(week), TTL_USER), g.expire(meta, TTL_USER)]);
  } catch (e) {
    console.error('league write failed', e);
  }
}

const rowOf = (rank: number, subreddit: string, score: number, meta: Record<string, string>, week: string): LeagueRow => ({
  rank,
  subreddit,
  town: meta.town === 'saltwind' ? 'saltwind' : 'tockton',
  score: Math.round(score),
  finishers: meta.finWeek === week ? Number(meta.fin) || 0 : 0,
});

/**
 * One line a moderator reads in the toast of the close-day menu item: whether this subreddit is on the league table, and when it is not, why (so a private playtest
 * subreddit, which never writes, does not look like a bug). Never throws.
 */
export async function leagueNote(day: DayKey): Promise<string> {
  const join = await joinSetting();
  if (join === undefined) return 'League: the setting could not be read';
  if (join === false) return 'League: off in the app settings';
  if (!(await takesPart(join))) return 'League: not shown, this subreddit is not public';
  const league = await readLeague(day);
  return league ? `League: on, ${league.towns === 1 ? '1 town' : `${league.towns} towns`}` : 'League: public, but nobody has finished yet';
}

/** The league of the week `day` falls in: the top ten, and this subreddit's rank. Undefined when this subreddit takes no part (see `takesPart`), nobody has scored that week or global Redis could not be read. Never throws. */
export async function readLeague(day: DayKey): Promise<LeagueData | undefined> {
  try {
    if (!(await takesPart(await joinSetting()))) return undefined;
    const g = redis.global;
    const sub = context.subredditName;
    const week = isoWeek(day);
    const key = boardKey(week);
    const [top, towns, asc, mine] = await Promise.all([g.zRange(key, 0, TOP - 1, { by: 'rank', reverse: true }), g.zCard(key), g.zRank(key, sub), g.zScore(key, sub)]);
    if (top.length === 0) return undefined;
    const metas = await Promise.all(top.map((r) => g.hGetAll(metaKey(r.member))));
    const rows = top.map((r, i) => rowOf(i + 1, r.member, r.score, metas[i] ?? {}, week));
    const rank = asc === undefined ? undefined : towns - asc;
    const out: LeagueData = { week, subreddit: sub, towns, rows, ...(rank === undefined ? {} : { rank }) };
    if (rank !== undefined && rank > TOP && mine !== undefined) out.you = rowOf(rank, sub, mine, await g.hGetAll(metaKey(sub)), week);
    return out;
  } catch (e) {
    console.error('league read failed', e);
    return undefined;
  }
}
