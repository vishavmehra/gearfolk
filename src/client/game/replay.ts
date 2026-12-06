// The ghost replay (P1.12): another player's recorded actions, fed one by one to the bench through the command executor, with the real timing of the run.
// A long pause (the player was thinking) is cut to `REPLAY_GAP_MS`, so a three-minute run does not take three minutes to watch; the clock the panels show
// still runs on the recorded time, so "their time" beside "your time" is true.

import type { Command } from '../touch/commands';
import type { ReplayState } from './race';

/** The longest pause shown between two actions, milliseconds of watching. */
export const REPLAY_GAP_MS = 1_400;
/** A replay never holds more actions than this (the server keeps at most 4 KB of them); the rest are dropped. */
export const REPLAY_MAX_ACTIONS = 400;

/** The commands a replay plays. The Helper's hint and the X-ray lens belong to the player who is watching, not to the one on the screen. */
const PLAYED = new Set<Command['kind']>(['seat', 'pull', 'wind', 'run']);

export interface ReplayDriverOptions {
  /** Performs one command on the bench. Its answer is not needed: a command that no longer fits is skipped, the replay goes on. */
  apply(cmd: Command): boolean;
  /** Called with the state on every step, and once more when it ends. */
  onState(state: ReplayState): void;
  /** Milliseconds, monotonic. Defaults to `performance.now`. */
  now?: () => number;
  /** How often the clock moves, milliseconds. */
  stepMs?: number;
}

/** Keeps the well-formed actions in recorded order, at most `REPLAY_MAX_ACTIONS`. */
export function cleanActions(actions: readonly Command[]): Command[] {
  const ok = actions.filter((c) => typeof c === 'object' && c !== null && Number.isFinite(c.t) && c.t >= 0 && typeof c.kind === 'string');
  return ok
    .map((c, i) => [c, i] as const)
    .sort((a, b) => a[0].t - b[0].t || a[1] - b[1])
    .slice(0, REPLAY_MAX_ACTIONS)
    .map(([c]) => c);
}

/** The moment, in milliseconds of watching, at which each action plays: the recorded gaps, none longer than `gap`. */
export function schedule(actions: readonly Command[], gap: number = REPLAY_GAP_MS): number[] {
  const at: number[] = [];
  let previous = 0;
  let clock = 0;
  for (const cmd of actions) {
    clock += Math.min(gap, cmd.t - previous);
    previous = cmd.t;
    at.push(clock);
  }
  return at;
}

export class ReplayDriver {
  private readonly now: () => number;
  private readonly stepMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private actions: Command[] = [];
  private at: number[] = [];
  private index = 0;
  private startedAt = 0;
  private current: ReplayState = { playing: false, done: false, t: 0, durationMs: 0 };

  constructor(private readonly opt: ReplayDriverOptions) {
    this.now = opt.now ?? ((): number => performance.now());
    this.stepMs = opt.stepMs ?? 50;
  }

  get state(): ReplayState {
    return this.current;
  }

  /** Starts playing `actions` from now. An empty list ends at once. */
  start(actions: readonly Command[]): void {
    this.halt();
    this.actions = cleanActions(actions);
    this.at = schedule(this.actions);
    this.index = 0;
    this.startedAt = this.now();
    const durationMs = this.actions.length > 0 ? this.actions[this.actions.length - 1].t : 0;
    this.publish({ playing: this.actions.length > 0, done: this.actions.length === 0, t: 0, durationMs });
    if (this.actions.length > 0) this.timer = setInterval(() => this.step(), this.stepMs);
  }

  /** Stops where it is; the state keeps `t` and says it is not playing. */
  stop(): void {
    this.halt();
    if (this.current.playing) this.publish({ ...this.current, playing: false });
  }

  /** Stops and forgets (the state goes back to nothing played). */
  reset(): void {
    this.halt();
    this.actions = [];
    this.at = [];
    this.index = 0;
    this.current = { playing: false, done: false, t: 0, durationMs: 0 };
  }

  private halt(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private publish(state: ReplayState): void {
    this.current = state;
    this.opt.onState(state);
  }

  /** The recorded time that `watched` milliseconds of watching have reached: linear between two actions, so the clock does not jump over a cut pause. */
  private recordedAt(watched: number): number {
    const i = this.index; // the next action to play
    const prevAt = i > 0 ? this.at[i - 1] : 0;
    const prevT = i > 0 ? this.actions[i - 1].t : 0;
    const nextAt = this.at[i];
    const nextT = this.actions[i].t;
    if (nextAt <= prevAt) return nextT;
    const f = Math.min(1, Math.max(0, (watched - prevAt) / (nextAt - prevAt)));
    return Math.round(prevT + f * (nextT - prevT));
  }

  private step(): void {
    const watched = this.now() - this.startedAt;
    while (this.index < this.actions.length && this.at[this.index] <= watched) {
      const cmd = this.actions[this.index++];
      if (PLAYED.has(cmd.kind)) {
        try {
          this.opt.apply(cmd);
        } catch (e) {
          console.warn('[gearfolk] a replayed action failed:', e); // one bad action must not end the replay
        }
      }
    }
    if (this.index >= this.actions.length) {
      this.halt();
      this.publish({ playing: false, done: true, t: this.current.durationMs, durationMs: this.current.durationMs });
      return;
    }
    this.publish({ ...this.current, t: this.recordedAt(watched) });
  }
}
