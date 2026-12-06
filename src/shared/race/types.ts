// Types of the race core (contract C-RACE). Types only.

import type { BuildRejection, Challenge } from '../api';
import type { SolveResult } from '../sim';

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
