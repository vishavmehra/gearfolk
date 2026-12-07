// Encore (server): three more repairs on the day's machine after the ranked finish, one clock across all three, a board of its own.
//
// A ranked attempt is `POST /api/encore/start` (the server stamps the start; a refusal before the day's ranked finish), then `POST /api/encore/stage` once per stage
// with the build that fixed it. Every stage is judged by the same `checkBuild` that judges the day's repair. The time is the server's own clock from the start stamp to
// the third accepted stage, plus a penalty for each wrong Run and Helper call the client names (they only ever add time). The best time of the day is kept per player
// and every key expires within 30 days. A practice Encore (a past day, a player logged out) never calls the server and is never on the board.

import { context, redis } from '@devvit/web/server';
import type { DayKey } from '../../shared/api';
import type { EncoreBoardResponse, EncoreRow, EncoreStageResponse, EncoreStartResponse } from '../../shared/encore-api';
import { isDateKey } from '../../shared/game/date';
import { checkBuild, isToday } from '../../shared/race';
import { encorePlan, encoreTimeMs, ENCORE_MAX_HELPERS, ENCORE_MAX_WRONG, ENCORE_STAGES } from '../../shared/race/encore';
import type { EncoreStage } from '../../shared/race/encore';
import { award } from './badges';
import { challengeOf } from './challenge';
import { ApiError } from './errors';
import { k } from './keys';
import { needUser, resolvePost } from './post';
import { clampInt, isRec, stringMap } from './race';
import { touch } from './store';
import { now } from './time';

/** Rows the Encore board shows. */
export const ENCORE_TOP_N = 10;
const MAX_BUILD_ENTRIES = 40;

/** Today's post and its Encore stages, for the player `uid`; every refusal an Encore start or stage can meet before it looks at the build. */
async function gate(uid: string): Promise<{ day: DayKey; plan: EncoreStage[] }> {
  const post = await resolvePost();
  if (post.kind !== 'race') throw new ApiError(409, 'there is no Encore on this post');
  if (!isToday(post.day, now())) throw new ApiError(409, 'an Encore is ranked only on the day it is set');
  const plan = encorePlan(await challengeOf(post.day));
  if (!plan) throw new ApiError(409, 'there is no Encore today');
  if (!(await redis.hGet(k.run(post.day, uid), 'card'))) throw new ApiError(403, "finish today's ranked repair first");
  return { day: post.day, plan };
}

/** `POST /api/encore/start`: a fresh attempt: the stamp is the server's clock now, the stage count and the penalties start at nothing. */
export async function startEncore(): Promise<EncoreStartResponse> {
  const uid = needUser();
  const { day } = await gate(uid);
  const t = now();
  const key = k.encRun(day, uid);
  await redis.del(key);
  await redis.hSet(key, { start: String(t), stage: '0', wrong: '0', helpers: '0' });
  await touch(key);
  return { ranked: true, startedAt: t };
}

/** The row of `uid` on the day's Encore board, or undefined when they have no time. */
async function rowOf(day: DayKey, uid: string): Promise<EncoreRow | undefined> {
  const [score, asc, name] = await Promise.all([redis.zScore(k.enc(day), uid), redis.zRank(k.enc(day), uid), redis.hGet(k.names(day), uid)]);
  return score === undefined || asc === undefined ? undefined : { rank: asc + 1, name: name ?? 'anonymous', ms: score };
}

/**
 * `POST /api/encore/stage`. Only the next stage is accepted, and only when the build fixes that stage's fault. The third stage ends the attempt: its time goes on the
 * board when it beats the player's best of the day. A repeat of the stage just accepted (a lost answer, a retry) is answered again without a second write.
 */
export async function stageEncore(body: unknown): Promise<EncoreStageResponse> {
  if (!isRec(body)) throw new ApiError(400, 'the body must be a JSON object');
  if (!isDateKey(body.day)) throw new ApiError(400, 'day must be YYYY-MM-DD');
  const stage = body.stage;
  if (typeof stage !== 'number' || !Number.isInteger(stage) || stage < 1 || stage > ENCORE_STAGES) throw new ApiError(400, `stage must be 1 to ${ENCORE_STAGES}`);
  const build = stringMap(body.build, MAX_BUILD_ENTRIES, 'build');
  const wrongRuns = clampInt(body.wrongRuns, ENCORE_MAX_WRONG);
  const helpers = clampInt(body.helpers, ENCORE_MAX_HELPERS);

  const uid = needUser();
  const { day, plan } = await gate(uid);
  if (body.day !== day) throw new ApiError(409, 'that is not the day of this post');
  const key = k.encRun(day, uid);
  const attempt = await redis.hGetAll(key);
  if (!Number(attempt.start)) throw new ApiError(409, 'start the Encore before its stages');
  const accepted = Number(attempt.stage);
  if (stage === accepted) {
    const last = accepted === ENCORE_STAGES;
    const mine = last ? await rowOf(day, uid) : undefined;
    return { stage, done: last, ...(last ? { ms: Number(attempt.ms), best: mine?.ms, rank: mine?.rank, improved: attempt.improved === '1', ...(attempt.badge === '1' ? { newBadges: ['encore' as const] } : {}) } : {}) };
  }
  if (stage !== accepted + 1) throw new ApiError(409, 'that stage is not the next one');

  const checked = checkBuild(plan[stage - 1].challenge, build);
  if (!checked.ok) throw new ApiError(422, 'that build does not run', checked.reason);

  // Penalties only grow: a later request that names fewer than an earlier one keeps the earlier count.
  const wrong = Math.max(wrongRuns, Number(attempt.wrong));
  const helped = Math.max(helpers, Number(attempt.helpers));
  if (stage < ENCORE_STAGES) {
    await redis.hSet(key, { stage: String(stage), wrong: String(wrong), helpers: String(helped) });
    await touch(key);
    return { stage, done: false };
  }

  const ms = encoreTimeMs(now() - Number(attempt.start), wrong, helped);
  const before = await redis.zScore(k.enc(day), uid);
  const improved = before === undefined || ms < before;
  if (improved) await redis.zAdd(k.enc(day), { member: uid, score: ms });
  const fresh = await award(uid, 'encore', day); // the cabinet: a ranked Encore completed (never throws; kept on the attempt so a repeat of this answer says the same)
  await redis.hSet(key, { stage: String(stage), wrong: String(wrong), helpers: String(helped), ms: String(ms), improved: improved ? '1' : '0', badge: fresh ? '1' : '0' });
  await touch(key, k.enc(day));
  const mine = await rowOf(day, uid);
  return { stage, done: true, ms, best: mine?.ms ?? ms, rank: mine?.rank, improved, ...(fresh ? { newBadges: ['encore' as const] } : {}) };
}

/** `GET /api/encore/board`: the ten fastest times of `day` and the viewer's own row. Read-only. */
export async function encoreBoard(day: DayKey): Promise<EncoreBoardResponse> {
  const uid = context.userId;
  const [rows, racers, me] = await Promise.all([redis.zRange(k.enc(day), 0, ENCORE_TOP_N - 1, { by: 'rank' }), redis.zCard(k.enc(day)), uid ? rowOf(day, uid) : undefined]);
  const names = rows.length === 0 ? [] : await redis.hMGet(k.names(day), rows.map((r) => r.member));
  const top = rows.map((r, i): EncoreRow => ({ rank: i + 1, name: names[i] ?? 'anonymous', ms: r.score }));
  return me ? { day, rows: top, racers, me } : { day, rows: top, racers };
}
