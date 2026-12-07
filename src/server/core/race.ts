import { context, redis } from '@devvit/web/server';
import type { Challenge, Command, DayKey, FinishRequest, FinishResponse, Guild, ScoreCard, StartResponse } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { REPLAY_MAX_BYTES } from '../../shared/lists';
import {
  checkBuild,
  checkGrandBuild,
  classifyTray,
  cleanStatsFrom,
  fingerprint,
  flourishAnchors,
  grandBuildScore,
  grandStagesDone,
  isRareBuild,
  isToday,
  isValidDecor,
  originalityPoints,
  rulesOf,
  scoreRun,
  stylePoints,
  withMedal,
} from '../../shared/race';
import { awardAtFinish } from './badges';
import { publish, boardScore, rankOf, readBoard, readLive, TOP_N } from './board';
import { ApiError } from './errors';
import { flairExtras, refreshFlair } from './flair';
import { refreshGuildScore } from './guild';
import { k } from './keys';
import { SEASON } from './season';
import { wakeDistrict } from './town';
import { challengeOf } from './challenge';
import { readGreatClock, windClock } from './clock';
import { resolvePost, viewerName } from './post';
import { sharpEyeAtFinish } from './sharp-eye';
import { touch } from './store';
import { now, today } from './time';
import { blankUser, loadUser, recordRankedDay, saveUser } from './user';

/** Largest finish body, in characters. */
export const MAX_BODY = 16 * 1024;
const MAX_BUILD_ENTRIES = 40;
const MAX_ACTIONS = 300;
const MAX_COUNT = 200;
/** What a practice run is timed as when the client sent no actions: the end of the speed scale, so it scores no speed points. */
const PRACTICE_DEFAULT_MS = 600_000;
const PRACTICE_MIN_MS = 1_000;
const PRACTICE_MAX_MS = 3_600_000;

// ---- Request parsing (the trust boundary: nothing past here sees raw client data) ------------------------------------------

export const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const shortStr = (v: unknown, max = 80): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
export const clampInt = (v: unknown, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(Math.trunc(v), 0), hi) : 0;

export function stringMap(v: unknown, max: number, what: string): Record<string, string> {
  if (!isRec(v)) throw new ApiError(400, `${what} must be an object`);
  const entries = Object.entries(v);
  if (entries.length > max) throw new ApiError(400, `${what} has too many entries`);
  const out: Record<string, string> = {};
  for (const [key, val] of entries) {
    if (!shortStr(key) || !shortStr(val)) throw new ApiError(400, `${what} holds a bad entry`);
    out[key] = val;
  }
  return out;
}

function cleanCommand(v: unknown): Command | null {
  if (!isRec(v) || typeof v.t !== 'number' || !Number.isFinite(v.t) || v.t < 0) return null;
  const t = Math.trunc(v.t);
  switch (v.kind) {
    case 'pull':
    case 'seat':
      return shortStr(v.partId) && shortStr(v.socket) ? { t, kind: v.kind, partId: v.partId, socket: v.socket } : null;
    case 'wind':
      return typeof v.units === 'number' && Number.isFinite(v.units) ? { t, kind: 'wind', units: v.units } : null;
    case 'xray':
      return typeof v.on === 'boolean' ? { t, kind: 'xray', on: v.on } : null;
    case 'run':
    case 'helper':
      return { t, kind: v.kind };
    default:
      return null;
  }
}

/** Keeps the well-formed actions while they are at most 300 and their JSON fits in `REPLAY_MAX_BYTES`; a longer record is dropped whole, because a replay that stops half way shows nothing. */
export function cleanActions(v: unknown): Command[] {
  if (!Array.isArray(v) || v.length > MAX_ACTIONS) return [];
  const list = v.map(cleanCommand).filter((c): c is Command => c !== null);
  return JSON.stringify(list).length > REPLAY_MAX_BYTES ? [] : list;
}

export interface ParsedFinish {
  day: DayKey;
  build: Record<string, string>;
  swaps: number;
  runs: number;
  helper: boolean;
  /** The reported X-ray count; undefined when the request carried none (no report, no Clean Repair bonus). */
  xrays?: number;
  actions: Command[];
  decor?: Record<string, string>;
  /** The client's own time, clamped to a sane range; used only for a run that is not ranked. */
  clientMs?: number;
}

export function parseFinish(body: unknown): ParsedFinish {
  if (!isRec(body)) throw new ApiError(400, 'the body must be a JSON object');
  const b = body as Partial<Record<keyof FinishRequest, unknown>>;
  if (!isDateKey(b.day)) throw new ApiError(400, 'day must be YYYY-MM-DD');
  return {
    day: b.day,
    build: stringMap(b.build, MAX_BUILD_ENTRIES, 'build'),
    swaps: clampInt(b.swaps, MAX_COUNT),
    runs: clampInt(b.runs, MAX_COUNT),
    helper: b.helper === true,
    xrays: typeof b.xrays === 'number' && Number.isFinite(b.xrays) ? clampInt(b.xrays, MAX_COUNT) : undefined,
    actions: cleanActions(b.actions),
    decor: b.decor === undefined ? undefined : stringMap(b.decor, 16, 'decor'),
    clientMs:
      typeof b.clientMs === 'number' && Number.isFinite(b.clientMs)
        ? Math.min(Math.max(Math.round(b.clientMs), PRACTICE_MIN_MS), PRACTICE_MAX_MS)
        : undefined,
  };
}

// ---- Start ------------------------------------------------------------------------------------------------------------------

/** `POST /api/race/start`: stamps the server start once. A repeat keeps the first stamp. Logged out, a past day or an earlier ranked run: not ranked, nothing written. */
export async function startRace(): Promise<StartResponse> {
  const uid = context.userId;
  if (!uid) return { ranked: false };
  const post = await resolvePost();
  if (post.kind !== 'race' || post.preview || !isToday(post.day, now())) return { ranked: false }; // a Grand Build preview is never ranked
  const key = k.run(post.day, uid);
  if (await redis.hGet(key, 'finish')) return { ranked: false };
  await redis.hSetNX(key, 'start', String(now()));
  await touch(key);
  return { ranked: true, startedAt: Number(await redis.hGet(key, 'start')) };
}

// ---- Finish -----------------------------------------------------------------------------------------------------------------

const withRank = async (day: DayKey, uid: string, card: ScoreCard): Promise<ScoreCard> => ({
  ...card,
  rank: await rankOf(day, uid),
});

async function respond(day: DayKey, card: ScoreCard): Promise<FinishResponse> {
  const [board, live, clock] = await Promise.all([readBoard(day, TOP_N), readLive(day), card.ranked ? readGreatClock(day) : undefined]);
  return { card: clock ? { ...card, greatClock: clock } : card, board, live }; // the Great Clock rides on the answer, never on the stored card
}

/** A practice run is timed by the client's own figure, or failing that its last action: it is never ranked, so nothing depends on it being honest. */
function practiceMs(req: ParsedFinish): number {
  if (req.clientMs !== undefined) return req.clientMs;
  const last = req.actions.reduce((m, a) => Math.max(m, a.t), 0);
  return last > 0 ? Math.min(last, PRACTICE_MAX_MS) : PRACTICE_DEFAULT_MS;
}

/**
 * The card of a run: the scorer's marks, the style points of the flourishes (counted in the total from the finish) and whether the fix is the intended part or a near
 * one, then the medal against the day's par and the Clean Repair bonus. The bonus is the server's own call: the client reports an X-ray count, the server takes the worse
 * of that and what the recorded actions show, and the bonus is the fixed `CLEAN_BONUS`, never a figure from the request. A Sunday Grand Build is scored by `grandBuildScore` and has no fix to classify.
 */
function cardOf(challenge: Challenge, req: ParsedFinish, ms: number): ScoreCard {
  const flourish = req.decor && Object.keys(req.decor).length > 0 ? stylePoints(req.decor, flourishAnchors(challenge.machine)) : 0;
  const clean = cleanStatsFrom(req, req.actions);
  if (challenge.grand) {
    const grand = grandBuildScore({ machine: challenge.machine, stages: challenge.grand.stages, stagesDone: grandStagesDone(req.build, challenge.machine), ms, swaps: req.swaps, helper: req.helper });
    return withMedal({ ...grand, total: grand.total + flourish, ...(flourish > 0 ? { flourish } : {}) }, challenge, clean);
  }
  const base = scoreRun({ challenge, build: req.build, ms, swaps: req.swaps, runs: req.runs, helper: req.helper });
  const fixed = classifyTray(challenge)[req.build[challenge.faultySocket] ?? ''];
  return withMedal(
    {
      ...base,
      total: base.total + flourish,
      ...(flourish > 0 ? { flourish } : {}),
      ...(fixed === 'exact' || fixed === 'near' ? { fixClass: fixed } : {}),
    },
    challenge,
    clean
  );
}

/**
 * `POST /api/race/finish`. Ranked only for a logged-in player on the post's day when that day is today (UTC), the first time, and only
 * with a start stamp: the elapsed time is the server's finish stamp minus its start stamp. Anything else is practice and writes nothing.
 */
export async function finishRace(body: unknown): Promise<FinishResponse> {
  const req = parseFinish(body);
  const post = await resolvePost();
  const t = now();
  const uid = context.userId;
  const rankable = !!uid && post.kind === 'race' && !post.preview && req.day === post.day && isToday(post.day, t);
  const challenge = await challengeOf(post.day);
  const runKey = uid ? k.run(post.day, uid) : '';
  if (req.helper && !rulesOf(challenge.condition).helper) throw new ApiError(422, 'the Helper is out today'); // a workshop condition: the client never offers it

  if (rankable) {
    const stored = await redis.hGet(runKey, 'card');
    if (stored) return respond(post.day, await withRank(post.day, uid, JSON.parse(stored) as ScoreCard)); // the first run stays the only ranked one
    if (!Number(await redis.hGet(runKey, 'start'))) throw new ApiError(409, 'start the race before finishing it');
  }

  if (!isValidDecor(challenge.machine, req.decor)) throw new ApiError(400, 'decor is not allowed on this machine');
  const checked = challenge.grand ? checkGrandBuild(challenge, req.build) : checkBuild(challenge, req.build);
  if (!checked.ok) throw new ApiError(422, 'that build does not run', checked.reason);

  if (!rankable) return respond(post.day, { ...cardOf(challenge, req, practiceMs(req)), ranked: false, practice: true });

  // The claim: only the request that wins this hSetNX ranks the run, so a repeat or a parallel finish can never score twice.
  if (!(await redis.hSetNX(runKey, 'finish', String(t)))) {
    const stored = await redis.hGet(runKey, 'card');
    if (!stored) throw new ApiError(409, 'this run is already being finished');
    return respond(post.day, await withRank(post.day, uid, JSON.parse(stored) as ScoreCard));
  }
  const ms = Math.max(0, t - Number(await redis.hGet(runKey, 'start')));
  const name = await viewerName();
  const prev = (await loadUser(uid)) ?? blankUser(name);

  // The fingerprint count and the racer count are taken first, so the card can say how rare the build is among the finishers so far.
  const fp = fingerprint(req.build, req.decor);
  const [count, racers] = await Promise.all([redis.hIncrBy(k.fp(post.day), fp, 1), redis.hIncrBy(k.stats(post.day), 'racers', 1)]);
  const card: ScoreCard = {
    ...cardOf(challenge, req, ms),
    ranked: true,
    practice: false,
    // A Grand Build is one machine for everybody: no originality to score, and no rare build.
    ...(challenge.grand
      ? {}
      : {
          originality: originalityPoints(count, racers), // provisional, and not in `total`: the close adds the final figure (and the ribbons)
          ...(isRareBuild(count, racers) ? { rareBuild: true } : {}),
        }),
  };
  const sharp = await sharpEyeAtFinish(post.day, uid, challenge); // Sharp Eye: the bonus for a correct call, counted in the total from the finish
  if (sharp) {
    card.sharpEye = sharp;
    card.total += sharp.bonus;
  }
  await recordRank(post.day, uid, name, card, req, fp, ms, prev.guild);

  const rec = recordRankedDay(prev, post.day, card.total);
  await saveUser(uid, { ...rec, name });
  await redis.zAdd(k.streaks(post.day), { member: uid, score: rec.streak });
  await redis.zIncrBy(k.season(SEASON), uid, card.total);
  await touch(k.streaks(post.day), k.season(SEASON));
  await wakeDistrict(challenge.machine, post.day);
  const clock = await windClock(post.day, uid); // the Great Clock: one turn for this player's day
  if (rec.flairOn) await refreshFlair(name, rec.streak, await flairExtras(rec, today()));

  const newBadges = await awardAtFinish({ uid, day: post.day, ms, streak: rec.streak, machine: challenge.machine, grand: challenge.grand !== undefined, card, clock }); // never throws: the cabinet is not part of the run
  const out = await respond(post.day, await withRank(post.day, uid, card));
  await publish(post.day, out.board, out.live);
  return newBadges.length > 0 ? { ...out, newBadges } : out;
}

/** Writes a ranked run: the run hash, the board entry, the guild's table, the day's stats. Every key gets the 30-day expiry. */
async function recordRank(day: DayKey, uid: string, name: string, card: ScoreCard, req: ParsedFinish, fp: string, ms: number, guild: Guild | undefined): Promise<void> {
  const runKey = k.run(day, uid);
  await redis.hSet(runKey, {
    total: String(card.total),
    base: String(card.total), // the total at the finish: the close adds the bonus to this
    bonus: '0',
    card: JSON.stringify(card),
    build: JSON.stringify(req.build),
    fp,
    actions: JSON.stringify(req.actions),
    ...(req.decor && Object.keys(req.decor).length > 0 ? { decor: JSON.stringify(req.decor) } : {}),
  });
  await redis.zAdd(k.lb(day), { member: uid, score: boardScore(card.total, ms) });
  await redis.hSet(k.names(day), { [uid]: name });
  await redis.hSet(k.ms(day), { [uid]: String(ms) });

  const statsKey = k.stats(day);
  const s = await redis.hGetAll(statsKey);
  await redis.hIncrBy(statsKey, 'sum', Math.round(card.total));
  // ponytail: read-then-write for the day's best marks; a rare tie of two simultaneous finishers keeps one of them, which is harmless
  if (s.bestMs === undefined || ms < Number(s.bestMs)) await redis.hSet(statsKey, { bestMs: String(ms), fastName: name });
  if (s.tickPts === undefined || card.precision > Number(s.tickPts)) await redis.hSet(statsKey, { tickPts: String(card.precision), tickName: name });

  if (guild) {
    await redis.zAdd(k.gm(day, guild), { member: uid, score: card.total });
    await redis.hSet(k.gld(day), { [uid]: guild });
    await touch(k.gm(day, guild), k.gld(day));
    await refreshGuildScore(day, guild);
  }
  await touch(runKey, k.lb(day), k.names(day), k.ms(day), statsKey, k.fp(day));
}
