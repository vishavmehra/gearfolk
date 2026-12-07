// The Tinkerer's cabinet (server side): the badges a player keeps. The catalogue is `shared/badges.ts`; this file stores and awards them.
//
// Storage is one hash per player, `cabinet:{uid}`: each badge id holds the day it was earned, and `m:{machine}` marks a machine the player has repaired (the
// progress behind "every machine of the town"). The hash is a user key, so it expires 30 days after the last write (`TTL_USER`); every write renews that,
// which means the cabinet is kept for as long as the player keeps playing, and a player who stops for a month is forgotten (the only deletion path there is).
//
// Awarding is idempotent (`hSetNX`: the first writer wins, a repeat changes nothing) and never throws: a finish or a close that cannot reach the cabinet
// still finishes. `awardAtFinish` runs after a ranked finish has been stored, `awardAtClose` from the close of the day.

import { redis } from '@devvit/web/server';
import type { DayKey } from '../../shared/api';
import { CABINET_BADGES, isCabinetBadgeId } from '../../shared/badges';
import type { CabinetBadgeId, CabinetEarned } from '../../shared/badges';
import type { TownId } from '../../shared/content/towns';
import { isDateKey } from '../../shared/game/date';
import type { MachineId } from '../../shared/game/content';
import { eligibleMachines, townOfMachine, townPool } from '../../shared/race';
import { cupFor } from './guild';
import { k } from './keys';
import { seasonStart } from './post';
import { saboteurPick } from './saboteur';
import { hostTown } from './settings';
import { touch } from './store';
import { today, weekDays, weekday } from './time';

/** A ranked finish this fast (server-timed) earns Swift Hands. */
export const SWIFT_MS = 30_000;
/** A streak this long earns Seven Bells. */
export const STREAK_DAYS = 7;
/** The podium is the first three of the board, on a day when at least that many raced. */
export const PODIUM = 3;
const PAGE = 1000;

const fail = (what: string, e: unknown): void => console.error(`cabinet: ${what} failed`, e);

/** The badges `uid` holds, each with the day it was earned. An unreadable cabinet is an empty one. */
export async function badgesOf(uid: string): Promise<CabinetEarned> {
  try {
    const h = await redis.hGetAll(k.cabinet(uid));
    const out: CabinetEarned = {};
    for (const b of CABINET_BADGES) {
      const day = h[b.id];
      if (isDateKey(day)) out[b.id] = day;
    }
    return out;
  } catch (e) {
    fail('read', e);
    return {};
  }
}

/** Puts a badge in `uid`'s cabinet on `day`. True only when it is new, so a repeat does not count; false for an unknown id or when the cabinet cannot be written. */
export async function award(uid: string, id: CabinetBadgeId, day: DayKey = today()): Promise<boolean> {
  if (!uid || !isCabinetBadgeId(id)) return false;
  let fresh = false;
  try {
    const key = k.cabinet(uid);
    fresh = (await redis.hSetNX(key, id, day)) > 0;
    await touch(key);
  } catch (e) {
    fail('award', e);
  }
  return fresh;
}

/** What a ranked finish tells the cabinet. */
export interface FinishFacts {
  uid: string;
  day: DayKey;
  /** The server-timed run, milliseconds. */
  ms: number;
  /** The player's streak after this finish. */
  streak: number;
  machine: MachineId;
  /** True on a Sunday Grand Build. */
  grand: boolean;
}

/** Notes `machine` as repaired and says whether the player has now mended every machine of `town`. */
async function mendedWholeTown(uid: string, machine: MachineId, day: DayKey, town: TownId): Promise<boolean> {
  const key = k.cabinet(uid);
  await redis.hSetNX(key, `m:${machine}`, day);
  await touch(key);
  const have = await redis.hGetAll(key);
  return townPool(eligibleMachines(), { town }).every((m) => have[`m:${m}`] !== undefined);
}

/**
 * Awards what a ranked finish earns: the first repair, a 7-day streak, a sub-30-second finish, a Grand Build, a repair in Saltwind, and the last machine of
 * the town. Returns the badges that are new, in cabinet order (the finish response carries them). Never throws.
 */
export async function awardAtFinish(f: FinishFacts): Promise<CabinetBadgeId[]> {
  const won = new Set<CabinetBadgeId>();
  const give = async (id: CabinetBadgeId): Promise<void> => void ((await award(f.uid, id, f.day)) && won.add(id));
  try {
    await give('first-repair');
    if (f.streak >= STREAK_DAYS) await give('week-streak');
    if (f.ms < SWIFT_MS) await give('swift-hands');
    if (f.grand) await give('grand-build');
    const town = await hostTown(f.day);
    if (town === 'saltwind' || townOfMachine(f.machine) === 'saltwind') await give('saltwind');
    if (!f.grand && (await mendedWholeTown(f.uid, f.machine, f.day, town))) await give('all-machines');
  } catch (e) {
    fail('finish', e);
  }
  return CABINET_BADGES.map((b) => b.id).filter((id) => won.has(id));
}

// ---- The close -----------------------------------------------------------------------------------------------------------------

/** Every member of a sorted set, in pages (Redis has no way to list a whole set in one call). */
async function members(key: string): Promise<string[]> {
  const ids: string[] = [];
  for (let at = 0; ; at += PAGE) {
    const page = await redis.zRange(key, at, at + PAGE - 1, { by: 'rank' });
    ids.push(...page.map((r) => r.member));
    if (page.length < PAGE) return ids;
  }
}

/** The first three of the day's final board, when three or more raced. */
async function awardPodium(day: DayKey): Promise<void> {
  if ((await redis.zCard(k.lb(day))) < PODIUM) return;
  const top = await redis.zRange(k.lb(day), 0, PODIUM - 1, { by: 'rank', reverse: true });
  for (const r of top) await award(r.member, 'podium', day);
}

/** The designer of the Saturday's chosen fault. */
async function awardSaboteur(day: DayKey): Promise<void> {
  if (weekday(day) !== 6) return;
  const start = await seasonStart();
  const pick = await saboteurPick(day, start <= day ? start : day);
  if (pick) await award(pick.uid, 'saboteur-pick', day);
}

/** On the Sunday that ends a week: everyone who raced for the guild that won the week's cup. */
async function awardCrown(day: DayKey): Promise<void> {
  if (weekday(day) !== 0) return;
  const winner = (await cupFor(day))?.standings[0]?.guild;
  if (!winner) return;
  const racers = new Set<string>();
  for (const d of weekDays(day)) for (const uid of await members(k.gm(d, winner))) racers.add(uid);
  for (const uid of racers) await award(uid, 'guild-crown', day);
}

/** Awards what the close of `day` settles: the podium, the Saboteur's designer and the cup's crown. Safe to repeat; never throws. */
export async function awardAtClose(day: DayKey): Promise<void> {
  for (const [what, run] of [
    ['podium', awardPodium],
    ['saboteur', awardSaboteur],
    ['crown', awardCrown],
  ] as const) {
    try {
      await run(day);
    } catch (e) {
      fail(what, e);
    }
  }
}
