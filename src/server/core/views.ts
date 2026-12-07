import { context, redis } from '@devvit/web/server';
import type { BoardResponse, DayKey, GazetteResponse, InitResponse, UserState } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { BOARD_N, readBoard, readLive, readRow, TOP_N } from './board';
import { challengeOf } from './challenge';
import { readGreatClock } from './clock';
import { ApiError } from './errors';
import { readGazette } from './gazette';
import { crownedGuild, standings } from './guild';
import { k } from './keys';
import { resolvePost, seasonStart, viewerName } from './post';
import { remindState } from './remind';
import { saboteurPick } from './saboteur';
import { modSettings, townField } from './settings';
import { addDays, today } from './time';
import { town } from './town';
import { activeBadge, loadUser, shownStreak } from './user';

/** Reads a `day` query parameter: absent gives the fallback, malformed is a 400. */
export function dayParam(raw: string | undefined, fallback: DayKey): DayKey {
  if (raw === undefined || raw === '') return fallback;
  if (!isDateKey(raw)) throw new ApiError(400, 'day must be YYYY-MM-DD');
  return raw;
}

/** `GET /api/init`: everything the first paint needs. Read-only, so a logged-out viewer writes nothing. */
export async function init(): Promise<InitResponse> {
  const post = await resolvePost();
  const t = today();
  const uid = context.userId;
  const start = await seasonStart();
  const clock = await readGreatClock(t);
  const [challenge, live, board, table, townNow, mod, pick] = await Promise.all([
    challengeOf(post.day),
    readLive(post.day),
    readBoard(post.day, TOP_N),
    standings(post.day),
    town(post.day, clock),
    modSettings(post.day),
    saboteurPick(post.day, start <= post.day ? start : post.day),
  ]);
  let user: UserState | null = null;
  if (uid) {
    const [rec, finished, name] = await Promise.all([loadUser(uid), redis.hGet(k.run(post.day, uid), 'finish'), viewerName()]);
    const badge = rec?.flairOn ? activeBadge(rec, t) : undefined;
    const crowned = rec?.guild !== undefined && (await crownedGuild(t)) === rec.guild;
    user = {
      name,
      rankedDone: !!finished,
      streak: shownStreak(rec, t),
      best: rec?.best ?? 0,
      flairOn: rec?.flairOn ?? false,
      guild: rec?.guild,
      ...(badge ? { badge } : {}),
      ...(crowned ? { crowned } : {}),
      ...(await remindState(uid)),
    };
  }
  return {
    today: t,
    postDay: post.day,
    postKind: post.kind,
    challenge,
    user,
    live,
    board,
    guilds: table,
    settings: mod,
    town: townNow,
    greatClock: clock,
    ...(pick ? { isSaboteurDay: true, saboteurCredit: pick.name } : {}),
    ...(challenge.grand ? { isGrandBuildDay: true } : {}),
    ...(post.preview ? { preview: true } : {}),
  };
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
  return { gazette: await readGazette(day), ...(await townField(day)) };
}
