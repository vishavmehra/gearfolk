// P1 and P2 race core (contract C-RACE, second part): the tray classifier, originality, style and rare-build rules, the Saboteur proof and the
// Grand Build score. The signatures, the ranges in the doc comments and the ids are the contract the server, the game client and the panels build against.

import { getBlueprint } from '../content/blueprints';
import type { Challenge, DayKey, SaboteurDesign, SaboteurOption, SaboteurRejection, ScoreCard } from '../api';
import type { MachineId } from '../game/content';
import { FLOURISH_ANCHORS, isDecorId, ORIGINALITY_MAX, STYLE_MAX } from '../lists';
import { challengeOnFault } from './challenge';
import { checkBuild } from './check';
import { allFaults, eligibleMachines, handParts, repairSockets, runsWell, trial } from './faults';
import { FAST_MS as REPAIR_FAST_MS, FIX_POINTS, FREE_SWAPS, HELPER_COST, PRECISION_POINTS, SLOW_MS as REPAIR_SLOW_MS, SPEED_POINTS, SWAP_COST, THRIFT_POINTS } from './score';
import type { GrandBuildInput, SaboteurCheck, TrayClasses } from './types';

/** A build is "rare" when at most this fraction (one in `RARE_ONE_IN`) of the day's finishers share it, and at least `RARE_MIN_FINISHERS` finished. */
export const RARE_ONE_IN = 3;
export const RARE_MIN_FINISHERS = 3;
/** The Grand Build is a longer job than a repair: full speed points at or under this time, none at `GRAND_SLOW_MS`; linear between. */
export const GRAND_FAST_MS = 4 * REPAIR_FAST_MS;
export const GRAND_SLOW_MS = 3 * REPAIR_SLOW_MS;

const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/**
 * Sorts every tray part of today's challenge (P1.1): `exact` is the intended fix, `near` is an in-band alternative that also makes the
 * machine run well (the 22-tooth gear beside the 20: the content's tolerance of 10% lets it run, the 18 misses), `wrong` is anything else. Deterministic; the same answer on server and client.
 */
export function classifyTray(challenge: Challenge): TrayClasses {
  const fix = getBlueprint(challenge.machine)?.intended[challenge.faultySocket];
  return Object.fromEntries(
    challenge.tray.map(({ partId }) => [partId, partId === fix ? 'exact' : checkBuild(challenge, { [challenge.faultySocket]: partId }).ok ? 'near' : 'wrong'] as const)
  );
}

/**
 * The originality points of a build, 0 to `ORIGINALITY_MAX` (100): the rarer its fingerprint, the more. `count` is how many finishers share
 * the fingerprint (this player included, so at least 1) and `total` is how many finished the day. Whole numbers; 1 of 1 scores 0.
 */
export function originalityPoints(count: number, total: number): number {
  const all = whole(total);
  if (all === 0) return 0;
  const mine = Math.min(all, Math.max(1, whole(count)));
  return Math.round(ORIGINALITY_MAX * (1 - mine / all));
}

/** True when a build is rare enough to be the day's "Rare Build" (P1.1): the same `count` and `total` as `originalityPoints`. */
export function isRareBuild(count: number, total: number): boolean {
  const all = whole(total);
  return all >= RARE_MIN_FINISHERS && Math.max(1, whole(count)) * RARE_ONE_IN <= all;
}

/**
 * Style points for a player's flourishes, 0 to `STYLE_MAX` (50) (P1.2). `decor` is anchor id to decor id as in `FinishRequest.decor`;
 * `anchors` is `flourishAnchors(machine)`. A key that is not an anchor or a value that is not a decor item scores nothing. Whole numbers.
 */
export function stylePoints(decor: Record<string, string> | undefined, anchors: readonly string[]): number {
  if (typeof decor !== 'object' || decor === null || Array.isArray(decor) || anchors.length === 0) return 0;
  // Half the points for filling the anchors, half for putting a different item on each (two of a kind earn the filling and one variety).
  const placed = [...new Set(anchors)].flatMap((a) => (Object.hasOwn(decor, a) && isDecorId(decor[a]) ? [decor[a]] : []));
  return Math.round((STYLE_MAX * (placed.length + new Set(placed).size)) / (2 * new Set(anchors).size));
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
  return eligibleMachines().map((machine) => ({
    machine,
    sockets: repairSockets(machine).map((socket) => ({ socket, partIds: designableParts(machine, socket) })),
  }));
}

/**
 * The wrong parts a designer may seat in a socket: every pinchable part it accepts but the intended one, that either runs well (the proof
 * refuses it as `runs_fine`, so a designer learns which parts only look wrong) or makes a fault the generator can serve (a symptom, a letter).
 */
function designableParts(machine: MachineId, socket: string): string[] {
  const bp = getBlueprint(machine);
  if (!bp) return [];
  const faulty = new Set(allFaults().filter((f) => f.machine === machine && f.socket === socket).map((f) => f.faultyPartId));
  return handParts(bp, socket).filter((partId) => {
    if (partId === bp.intended[socket]) return false;
    const r = trial(bp, { ...bp.intended, [socket]: partId });
    return faulty.has(partId) || (r !== undefined && runsWell(bp, r));
  });
}

/**
 * Proves a Saboteur design (P2): its ids are on the fixed lists, the socket is one a hand can repair, the solver says the machine does not run well
 * with that part, and the tray holds a fix. `day` and `seasonStart` build the challenge the design would make; the chosen design runs on a Saturday.
 */
export function validateSaboteur(design: SaboteurDesign, day: DayKey, seasonStart: DayKey): SaboteurCheck {
  const refuse = (reason: SaboteurRejection): SaboteurCheck => ({ ok: false, reason });
  if (typeof design !== 'object' || design === null) return refuse('unknown');
  const { machine, socket, partId } = design;
  const bp = eligibleMachines().includes(machine) ? getBlueprint(machine) : undefined;
  if (!bp || typeof socket !== 'string' || !bp.sockets.some((s) => s.id === socket)) return refuse('unknown');
  if (!repairSockets(machine).includes(socket)) return refuse('unreachable');
  // The intended part is not on the designer's list, but putting it in is a design that runs fine, not an unknown id.
  if (typeof partId !== 'string' || !(partId === bp.intended[socket] || designableParts(machine, socket).includes(partId))) return refuse('unknown');
  const solve = trial(bp, { ...bp.intended, [socket]: partId });
  if (!solve || runsWell(bp, solve)) return refuse('runs_fine');

  const mine = allFaults().filter((f) => f.machine === machine);
  const fault = mine.find((f) => f.socket === socket && f.faultyPartId === partId);
  if (!fault) return refuse('unknown'); // unreachable while the list above is built from the same faults
  const challenge = challengeOnFault(day, seasonStart, fault, mine, { saboteur: true });
  const fixes = challenge.tray.some((t) => checkBuild(challenge, { [socket]: t.partId }).ok);
  return fixes ? { ok: true, fault, challenge } : refuse('no_fix');
}

/** The score of a Sunday Grand Build (P2): a practice-style `ScoreCard` of at most 800 (`ranked` and `practice` are left for the caller, as in `scoreRun`). */
export function grandBuildScore(input: GrandBuildInput): ScoreCard {
  // The kit seats only the right part in each stage, so the machine built is the intended one: full marks on precision for every stage done.
  const stages = getBlueprint(input.machine) ? whole(input.stages) : 0;
  const done = stages === 0 ? 0 : Math.min(whole(input.stagesDone), stages) / stages;
  const ms = Number.isFinite(input.ms) ? Math.max(0, Math.round(input.ms)) : GRAND_SLOW_MS;
  const fast = Math.min(1, Math.max(0, (GRAND_SLOW_MS - ms) / (GRAND_SLOW_MS - GRAND_FAST_MS)));
  const fix = Math.round(FIX_POINTS * done);
  const speed = Math.round(SPEED_POINTS * fast * done);
  const precision = Math.round(PRECISION_POINTS * done);
  const thrift = done === 0 ? 0 : Math.max(0, THRIFT_POINTS - SWAP_COST * Math.max(0, whole(input.swaps) - FREE_SWAPS) - (input.helper ? HELPER_COST : 0));
  return { fix, speed, precision, thrift, total: fix + speed + precision + thrift, ms, ranked: false, practice: true };
}
