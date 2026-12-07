// Saboteur Saturday (P2): players design a fault from the fixed lists during the week before a Saturday, vote on the designs, and the most-voted
// one becomes that Saturday's challenge. Every choice is an id from `saboteurOptions()`, and `validateSaboteur` proves it with the solver, so there
// is no free text. The designer's id is the entry id (one design each).

import { redis } from '@devvit/web/server';
import type {
  Challenge,
  DayKey,
  SaboteurDesign,
  SaboteurEntry,
  SaboteurOption,
  SaboteurStateResponse,
  SaboteurSubmitResponse,
  SaboteurVoteResponse,
} from '../../shared/api';
import { dayNumber, isDateKey } from '../../shared/game/date';
import { SABOTEUR_VOTES } from '../../shared/lists';
import { saboteurOptions, townPool, validateSaboteur } from '../../shared/race';
import { ApiError } from './errors';
import { k } from './keys';
import { needUser, seasonStart, viewerName } from './post';
import { hostTown } from './settings';
import { touch } from './store';
import { addDays, now, saturdayOnOrAfter, today, weekday } from './time';

/** The days before a Saturday on which designs are taken and voted on: the Sunday through the Friday. */
const OPEN_DAYS = 6;
/** The most designs read for one Saturday (one per player): a ceiling, not a limit anyone is likely to reach. */
const MAX_ENTRIES = 500;

interface Stored {
  name: string;
  design: SaboteurDesign;
  ts: number;
}
interface Pick {
  uid: string;
  name: string;
  design: SaboteurDesign;
  votes: number;
  challenge: Challenge;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80;

/** The Saturday the open week is for: the first one after today. A Saturday's own designs are already chosen. */
export const openSaturday = (): DayKey => saturdayOnOrAfter(addDays(today(), 1));

const windowOpen = (sat: DayKey): boolean => dayNumber(today()) >= dayNumber(sat) - OPEN_DAYS && today() < sat;

let optionsCache: SaboteurOption[] | undefined;
const options = (): SaboteurOption[] => (optionsCache ??= saboteurOptions());

/** The options for one Saturday: only the machines of the town this subreddit hosts that day, so a Tockton Saturday never gets a Saltwind machine. */
async function townOptions(sat: DayKey): Promise<SaboteurOption[]> {
  const pool = townPool(options().map((o) => o.machine), { town: await hostTown(sat) });
  return options().filter((o) => pool.includes(o.machine));
}

// ---- The choice --------------------------------------------------------------------------------------------------------------

const parse = <T>(raw: string): T => JSON.parse(raw) as T;

/** Picks the most-voted design that still proves (ties go to the earlier design) and stores it, or stores `none`. Only called once the Saturday has begun. */
async function choose(sat: DayKey, start: DayKey): Promise<string> {
  const [entries, votes] = await Promise.all([redis.hGetAll(k.sab(sat)), redis.zRange(k.sabv(sat), 0, MAX_ENTRIES - 1, { by: 'rank', reverse: true })]);
  const ranked = votes
    .filter((v) => entries[v.member] !== undefined)
    .map((v) => ({ uid: v.member, votes: v.score, e: parse<Stored>(entries[v.member]!) }))
    .sort((a, b) => b.votes - a.votes || a.e.ts - b.e.ts || a.uid.localeCompare(b.uid));
  let out = 'none';
  for (const c of ranked) {
    const check = validateSaboteur(c.e.design, sat, start);
    if (check.ok) {
      out = JSON.stringify({ uid: c.uid, name: c.e.name, design: c.e.design, votes: c.votes, challenge: check.challenge } satisfies Pick);
      break;
    }
  }
  await redis.set(k.sabPick(sat), out);
  await touch(k.sabPick(sat));
  return out;
}

/** The community's design for a Saturday, with the challenge it makes, once that Saturday has begun; null on any other day or when nobody designed one. */
export async function saboteurPick(day: DayKey, start: DayKey): Promise<Pick | null> {
  if (weekday(day) !== 6) return null;
  let raw = await redis.get(k.sabPick(day));
  if (raw === undefined) {
    if (today() < day) return null;
    raw = await choose(day, start);
  }
  return raw === 'none' ? null : parse<Pick>(raw);
}

// ---- Reading -----------------------------------------------------------------------------------------------------------------

/** `GET /api/saboteur`: the lists, the designs by votes, the viewer's own and the pick. */
export async function saboteurState(day: DayKey, viewer: string | undefined): Promise<SaboteurStateResponse> {
  if (weekday(day) !== 6) throw new ApiError(400, 'Saboteur designs are for a Saturday');
  const [entries, votes, mine] = await Promise.all([
    redis.hGetAll(k.sab(day)),
    redis.zRange(k.sabv(day), 0, MAX_ENTRIES - 1, { by: 'rank', reverse: true }),
    viewer ? redis.hGetAll(k.sabu(day, viewer)) : Promise.resolve({} as Record<string, string>),
  ]);
  const stored = votes.filter((v) => entries[v.member] !== undefined).map((v) => ({ id: v.member, votes: v.score, e: parse<Stored>(entries[v.member]!) }));
  const list: SaboteurEntry[] = stored
    .sort((a, b) => b.votes - a.votes || a.e.ts - b.e.ts || a.id.localeCompare(b.id))
    .map((x) => ({ id: x.id, name: x.e.name, design: x.e.design, votes: x.votes, voted: mine[x.id] === '1', mine: x.id === viewer }));
  const own = list.find((e) => e.mine);
  const chosen = today() >= day ? await saboteurPick(day, await seasonStart()) : null;
  return {
    day,
    phase: today() >= day ? 'chosen' : 'open',
    options: await townOptions(day),
    entries: list.slice(0, 50),
    votesLeft: SABOTEUR_VOTES - Object.keys(mine).length,
    ...(own ? { mine: own } : {}),
    ...(chosen ? { chosen: { design: chosen.design, credit: chosen.name, votes: chosen.votes } } : {}),
  };
}

/** The day argument of `GET /api/saboteur`: the first Saturday on or after today unless one is named. */
export const saboteurDay = (raw: string | undefined): DayKey => {
  if (raw === undefined || raw === '') return saturdayOnOrAfter(today());
  if (!isDateKey(raw)) throw new ApiError(400, 'day must be YYYY-MM-DD');
  return raw;
};

// ---- Writing -----------------------------------------------------------------------------------------------------------------

/** `POST /api/saboteur`: stores the viewer's design for the open Saturday after the solver proves it. A second design replaces the first while the first has no votes. */
export async function submitSaboteur(body: unknown): Promise<SaboteurSubmitResponse> {
  const uid = needUser();
  const d = isRec(body) && isRec(body.design) ? body.design : undefined;
  if (!d || !str(d.machine) || !str(d.socket) || !str(d.partId)) throw new ApiError(400, 'design needs a machine, a socket and a part');
  const design = { machine: d.machine, socket: d.socket, partId: d.partId } as SaboteurDesign;
  const sat = openSaturday();
  if (!windowOpen(sat)) throw new ApiError(409, 'designs open on the Sunday before a Saturday');
  if (!(await townOptions(sat)).some((o) => o.machine === design.machine)) throw new ApiError(422, 'that design is refused', undefined, 'unknown');
  const check = validateSaboteur(design, sat, await seasonStart());
  if (!check.ok) throw new ApiError(422, 'that design is refused', undefined, check.reason);
  const votes = (await redis.zScore(k.sabv(sat), uid)) ?? 0;
  if (votes > 0) throw new ApiError(409, 'your design already has votes');
  const name = await viewerName();
  const stored: Stored = { name, design, ts: now() };
  await redis.hSet(k.sab(sat), { [uid]: JSON.stringify(stored) });
  await redis.zAdd(k.sabv(sat), { member: uid, score: 0 });
  await touch(k.sab(sat), k.sabv(sat));
  return { entry: { id: uid, name, design, votes: 0, voted: false, mine: true } };
}

/** `POST /api/saboteur/vote`: gives or takes back one of the viewer's votes for a design on the open Saturday. */
export async function voteSaboteur(body: unknown): Promise<SaboteurVoteResponse> {
  const uid = needUser();
  if (!isRec(body) || !str(body.id) || typeof body.on !== 'boolean') throw new ApiError(400, 'id and on are needed');
  const sat = openSaturday();
  if (!windowOpen(sat)) throw new ApiError(409, 'voting is closed');
  const { id, on } = body as { id: string; on: boolean };
  if (id === uid) throw new ApiError(400, 'you cannot vote for your own design');
  if (!(await redis.hGet(k.sab(sat), id))) throw new ApiError(404, 'no such design');
  const key = k.sabu(sat, uid);
  if (on) {
    if (await redis.hSetNX(key, id, '1')) {
      if (Object.keys(await redis.hGetAll(key)).length > SABOTEUR_VOTES) {
        await redis.hDel(key, [id]);
        throw new ApiError(409, 'no votes left');
      }
      await redis.zIncrBy(k.sabv(sat), id, 1);
    }
  } else if (await redis.hDel(key, [id])) {
    await redis.zIncrBy(k.sabv(sat), id, -1);
  }
  await touch(key, k.sabv(sat));
  return { votes: (await redis.zScore(k.sabv(sat), id)) ?? 0, votesLeft: SABOTEUR_VOTES - Object.keys(await redis.hGetAll(key)).length };
}
