// P1 and P2 race-core signatures (contract C-RACE, second part). The bodies marked "not implemented" are filled in by the race-core lane;
// the signatures, the ranges in the doc comments and the ids are the contract the server, the game client and the panels build against.

import type { Challenge, DayKey, SaboteurDesign, SaboteurOption, ScoreCard } from '../api';
import type { MachineId } from '../game/content';
import { FLOURISH_ANCHORS, isDecorId } from '../lists';
import type { GrandBuildInput, SaboteurCheck, TrayClasses } from './types';

const todo = (): never => {
  throw new Error('race core: not implemented');
};

/**
 * Sorts every tray part of today's challenge (P1.1): `exact` is the intended fix, `near` is an in-band alternative that also makes the
 * machine run well (an 18- or 22-tooth gear beside the 20), `wrong` is anything else. Deterministic; the same answer on server and client.
 */
export function classifyTray(_challenge: Challenge): TrayClasses {
  return todo();
}

/**
 * The originality points of a build, 0 to `ORIGINALITY_MAX` (100): the rarer its fingerprint, the more. `count` is how many finishers share
 * the fingerprint (this player included, so at least 1) and `total` is how many finished the day. Whole numbers; 1 of 1 scores 0.
 */
export function originalityPoints(_count: number, _total: number): number {
  return todo();
}

/** True when a build is rare enough to be the day's "Rare Build" (P1.1): the same `count` and `total` as `originalityPoints`. */
export function isRareBuild(_count: number, _total: number): boolean {
  return todo();
}

/**
 * Style points for a player's flourishes, 0 to `STYLE_MAX` (50) (P1.2). `decor` is anchor id to decor id as in `FinishRequest.decor`;
 * `anchors` is `flourishAnchors(machine)`. A key that is not an anchor or a value that is not a decor item scores nothing. Whole numbers.
 */
export function stylePoints(_decor: Record<string, string> | undefined, _anchors: readonly string[]): number {
  return todo();
}

/** The flourish anchor ids of a machine: `FLOURISH_ANCHORS` (3) of them, named `<machine>_flourish_<n>` (P1.2). The client tunes where each sits on the bench by id. */
export function flourishAnchors(machine: MachineId): readonly string[] {
  return Array.from({ length: FLOURISH_ANCHORS }, (_, i) => `${machine}_flourish_${i + 1}`);
}

/** True when `decor` is empty or undefined, or every key is an anchor of `machine` and every value is a decor item: what the server checks before it stores flourishes. */
export function isValidDecor(machine: MachineId, decor: Record<string, string> | undefined): boolean {
  if (decor === undefined) return true;
  if (typeof decor !== 'object' || decor === null || Array.isArray(decor)) return false;
  const anchors = flourishAnchors(machine);
  return Object.entries(decor).every(([anchor, item]) => anchors.includes(anchor) && isDecorId(item));
}

/** The fixed lists a Saboteur designer picks from (P2): every machine that has a repairable socket, its sockets and the parts each accepts. Read from the content. */
export function saboteurOptions(): SaboteurOption[] {
  return todo();
}

/**
 * Proves a Saboteur design (P2): its ids are on the fixed lists, the socket is one a hand can repair, the solver says the machine does not run well
 * with that part, and the tray holds a fix. `day` and `seasonStart` build the challenge the design would make; the chosen design runs on a Saturday.
 */
export function validateSaboteur(_design: SaboteurDesign, _day: DayKey, _seasonStart: DayKey): SaboteurCheck {
  return todo();
}

/** The score of a Sunday Grand Build (P2): a practice-style `ScoreCard` of at most 800 (`ranked` and `practice` are left for the caller, as in `scoreRun`). */
export function grandBuildScore(_input: GrandBuildInput): ScoreCard {
  return todo();
}
