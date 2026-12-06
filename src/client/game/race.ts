// The race controller's contract (C-CTRL): what the DOM panels read and call. Types only; the race-mode lane implements it.

import type { ScoreCard } from '../../shared/api';
import type { SolveStatus } from '../../shared/sim';
import type { Command } from '../touch/commands';

/** Where the race is: loading the bench, reading the letter, diagnosing, fixing, a test run in progress, a run that came out true, finished. */
export type RacePhase =
  | 'loading'
  | 'letter'
  | 'diagnose'
  | 'fixing'
  | 'running'
  | 'runsTrue'
  | 'finished';

/** The state every panel renders from. */
export interface RaceState {
  /** The current phase. */
  phase: RacePhase;
  /** Milliseconds since the race began (the client clock, for the HUD only; the server times the ranked run). */
  elapsedMs: number;
  /** The solver's verdict for the bench as it stands, or null before the first run. */
  status: SolveStatus | null;
  /** True only when the last run's client solve is `runs`; the server checks again. */
  canFinish: boolean;
  /** True while the X-ray lens is on. */
  xray: boolean;
  /** True when this run can be ranked. */
  ranked: boolean;
  /** The score card, once the phase is `finished`. */
  card?: ScoreCard;
}

/** The panels' handle on the race. `run` and `helper` reuse the Run plaque and Helper paths, emitting `click` and the `helper` event. */
export interface RaceController {
  /** Calls `cb` on every state change; returns the unsubscribe. */
  onState(cb: (s: RaceState) => void): () => void;
  /** Presses the Run plaque. */
  run(): void;
  /** Toggles the X-ray lens. */
  toggleXray(): void;
  /** Asks the Helper for a hint (costs thrift). */
  helper(): void;
  /** Sends the finish request and resolves with the score card. */
  finish(): Promise<ScoreCard>;
  /** Resets the bench for another, unranked go. */
  practiceAgain(): void;
  /** Replays recorded actions on the bench (P1.12). */
  replay?(actions: Command[]): void;
}
