// The race core (contract C-RACE): the pure functions the server and the client share. Everything here is deterministic and
// has no DOM, no clock and no randomness other than the seeded generator.

import type { DayKey } from '../api';

export type { CheckResult, GrandBuildInput, SaboteurCheck, ScoreInput, TrayClasses } from './types';

// The implementations live beside this file; this one is the contract the server and the client import.
export { challengeFor, challengeFrom, startAssembly, townOfMachine, townPool } from './challenge';
export type { PoolOptions } from './challenge';
export { checkBuild } from './check';
export { scoreRun } from './score';
// Round 4 (MD): medals, par times and the Clean Repair bonus (medals.ts).
export { CLEAN_BONUS, cleanStatsFrom, evidenceOf, isCleanRepair, medalFor, parFor, silverLimit, withMedal, wrongRunsOf } from './medals';
export type { CleanStats } from './medals';
// P2: the Sunday Grand Build (grand.ts).
export { checkGrandBuild, GRAND_LETTER, GRAND_TASK, grandChallenge, grandSockets, grandStages, grandStagesDone, grandStart, isGrandBuildDay, stageTitle } from './grand';
// Workshop conditions (conditions.ts): the day's modifier, its rules and its bonus.
export { CONDITION_IDS, CONDITIONS, conditionBonus, conditionFor, FAIR_WEATHER, isConditionId, rulesOf, windThrough, workshopOf } from './conditions';
export type { ConditionDef, ConditionId, ConditionRules } from './conditions';
// Additive: what the content lets a day be (the machines, their repair sockets, the faults), for the splash, the bench and the tests.
export { allFaults, eligibleMachines, repairSockets } from './faults';
export type { Fault, Tone } from './faults';
// P1 and P2 (stubs until the race-core lane lands them; see p1.ts): classifier, originality, style, flourish anchors, Saboteur proof, Grand Build score.
export {
  classifyTray,
  flourishAnchors,
  grandBuildScore,
  isRareBuild,
  isValidDecor,
  originalityPoints,
  saboteurOptions,
  stylePoints,
  validateSaboteur,
} from './p1';

const pairs = (m: Record<string, string>): string =>
  Object.keys(m)
    .sort()
    .map((k) => `${k}=${m[k]}`)
    .join(';');

/** A stable string for a build, sorted by socket so the order of keys never matters: `"socket=part;..."`, plus `|` and the decor pairs when given. */
export function fingerprint(
  build: Record<string, string>,
  decor?: Record<string, string>
): string {
  return decor && Object.keys(decor).length > 0
    ? `${pairs(build)}|${pairs(decor)}`
    : pairs(build);
}

/** True when `nowMs` falls on the UTC day `day`. */
export function isToday(day: DayKey, nowMs: number): boolean {
  return (
    Number.isFinite(nowMs) && new Date(nowMs).toISOString().slice(0, 10) === day
  );
}
