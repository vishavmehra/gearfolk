// Types of the race core (contract C-RACE). Types only.

import type { BuildRejection, Challenge, PartClass, SaboteurRejection } from '../api';
import type { MachineId } from '../game/content';
import type { SolveResult } from '../sim';
import type { Fault } from './faults';

/** What `checkBuild` answers: the solver's verdict for an accepted build, or the first reason it was refused. */
export type CheckResult =
  { ok: true; solve: SolveResult } | { ok: false; reason: BuildRejection };

/** Everything `scoreRun` needs. The caller clamps `swaps` and `runs` and decides `ranked` / `practice` on the card afterwards. */
export interface ScoreInput {
  /** The day's challenge (its machine fixes the target speed and tolerance). */
  challenge: Challenge;
  /** The final build: socket id to part id. */
  build: Record<string, string>;
  /** Elapsed milliseconds. */
  ms: number;
  /** Part swaps on unlocked sockets. */
  swaps: number;
  /** Test runs made. */
  runs: number;
  /** True when the Helper was used. */
  helper: boolean;
}

/** What `classifyTray` answers: every part in the tray, by id, as `exact`, `near` or `wrong` (P1.1). Exactly one `exact` part sits in a tray. */
export type TrayClasses = Record<string, PartClass>;

/** What `validateSaboteur` answers: the fault the solver proved and the challenge it makes on the given day, or why the design was refused (P2). */
export type SaboteurCheck =
  { ok: true; fault: Fault; challenge: Challenge } | { ok: false; reason: SaboteurRejection };

/** Everything `grandBuildScore` needs: a Sunday Grand Build is a machine put together in stages, not a one-part repair (P2). */
export interface GrandBuildInput {
  /** The machine being built. */
  machine: MachineId;
  /** How many stages the kit has. */
  stages: number;
  /** How many of them the player completed. */
  stagesDone: number;
  /** Elapsed milliseconds. */
  ms: number;
  /** Parts taken off and put back. */
  swaps: number;
  /** True when the Helper was used. */
  helper: boolean;
}
