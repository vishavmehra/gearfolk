import { context, redis } from '@devvit/web/server';
import type {
  BoardResponse,
  Command,
  DayKey,
  GazetteResponse,
  GuildResponse,
  InitResponse,
  ReplayResponse,
  StatsResponse,
  UserState,
} from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { BOARD_N, readBoard, readLive, readRow, TOP_N } from './board';
import { ApiError } from './errors';
import { readGazette } from './gazette';
import { k } from './keys';
import { challengeOf, resolvePost, viewerName } from './post';
import { touch } from './store';
import { addDays, today } from './time';
import { blankUser, daysAt, isGuild, loadUser, saveUser, shownStreak } from './user';

/** Reads a `day` query parameter: absent gives the fallback, malformed is a 400. */
export function dayParam(raw: string | undefined, fallback: DayKey): DayKey {
  if (raw === undefined || raw === '') return fallback;
  if (!isDateKey(raw)) throw new ApiError(400, 'day must be YYYY-MM-DD');
  return raw;
}

const needUser = (): string => {
  const uid = context.userId;
  if (!uid) throw new ApiError(401, 'log in first');
  return uid;
};

/** `GET /api/init`: everything the first paint needs. Read-only, so a logged-out viewer writes nothing. */
export async function init(): Promise<InitResponse> {
  const post = await resolvePost();
  const t = today();
  const uid = context.userId;
  const [challenge, live, board] = await Promise.all([challengeOf(post.day), readLive(post.day), readBoard(post.day, TOP_N)]);
  let user: UserState | null = null;
  if (uid) {
    const [rec, finished, name] = await Promise.all([loadUser(uid), redis.hGet(k.run(post.day, uid), 'finish'), viewerName()]);
    user = {
      name,
      rankedDone: !!finished,
      streak: shownStreak(rec, t),
      best: rec?.best ?? 0,
      flairOn: rec?.flairOn ?? false,
      guild: rec?.guild,
    };
  }
  return { today: t, postDay: post.day, postKind: post.kind, challenge, user, live, board };
}

/** `GET /api/board`: the top rows, the live line, and the viewer's own row when they have a ranked run that day. */
export async function board(day: DayKey): Promise<BoardResponse> {
  const uid = context.userId;
  const [rows, live, me] = await Promise.all([readBoard(day, BOARD_N), readLive(day), uid ? readRow(day, uid) : undefined]);
  return me ? { day, board: rows, live, me } : { day, board: rows, live };
}

/** `GET /api/gazette`: a gazette post defaults to its own day, anything else to yesterday. */
export async function gazette(rawDay: string | undefined): Promise<GazetteResponse> {
  const post = await resolvePost();
  const day = dayParam(rawDay, post.kind === 'gazette' ? post.day : addDays(today(), -1));
  return { gazette: await readGazette(day) };
}

/** `GET /api/replay` (P1.12, simple form): the top finisher's recorded actions, only once the day is over so it cannot leak the fix. */
export async function replay(rawDay: string | undefined): Promise<ReplayResponse> {
  const day = dayParam(rawDay, addDays(today(), -1));
  if (day >= today()) throw new ApiError(403, 'replays open when the day is over');
  const [top] = await redis.zRange(k.lb(day), 0, 0, { by: 'rank', reverse: true });
  if (!top) throw new ApiError(404, 'nobody finished that day');
  const [raw, name] = await Promise.all([redis.hGet(k.run(day, top.member), 'actions'), redis.hGet(k.names(day), top.member)]);
  return { day, name: name ?? 'anonymous', actions: raw ? (JSON.parse(raw) as Command[]) : [] };
}

/** `POST /api/guild` (P1.4, storage only): the choice is saved on the player's record; nothing is scored by it yet. */
export async function setGuild(guild: unknown): Promise<GuildResponse> {
  const uid = needUser();
  if (guild !== null && !isGuild(guild)) throw new ApiError(400, 'unknown guild');
  const rec = (await loadUser(uid)) ?? blankUser(await viewerName());
  await saveUser(uid, rec);
  if (guild === null) await redis.hDel(k.user(uid), ['guild']);
  else await redis.hSet(k.user(uid), { guild });
  await touch(k.user(uid));
  return { guild };
}

/** `GET /api/stats` (P1.10, one season): the player's totals and the last 14 days. */
export async function stats(): Promise<StatsResponse> {
  const uid = needUser();
  const rec = (await loadUser(uid)) ?? blankUser('');
  return {
    season: 1,
    daysRaced: rec.daysRaced,
    seasonTotal: rec.seasonTotal,
    best: rec.best,
    longestStreak: rec.longest,
    last14: [...daysAt(rec, today())].map((c) => c === '1'),
  };
}
