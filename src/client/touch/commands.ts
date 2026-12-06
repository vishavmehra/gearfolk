// The command bus (contract C-CMD): what the player did, in order, recorded and counted. Touch input emits here; the race controller
// subscribes. An `Executor` performs a command by ids through the existing game APIs (replay, gallery); it is implemented elsewhere.

import type { Command } from '../../shared/api';

export type { Command };

/** Performs a command on the live bench by ids (`seatNow`, pull, wind, X-ray). Returns false when the command could not be applied. */
export interface Executor {
  apply(cmd: Command): boolean;
}

/** A command without its stamp: `commandClock` adds `t` (the union is spread by hand, `Omit` would flatten it). */
export type CommandBody = Command extends infer C ? (C extends unknown ? Omit<C, 't'> : never) : never;

let startedAt = performance.now();

/** Milliseconds since the race began on the client (`t` of every command). The race controller calls `reset()` when the bench becomes playable. */
export const commandClock = {
  reset(at: number = performance.now()): void {
    startedAt = at;
  },
  now(): number {
    return Math.max(0, Math.round(performance.now() - startedAt));
  },
};

/** Stamps a command body with the race clock. */
export const stamp = (body: CommandBody): Command => ({ ...body, t: commandClock.now() }) as Command;

type Listener = (cmd: Command) => void;

const listeners = new Set<Listener>();

/** The one bus. `subscribe` returns its own unsubscribe; `emit` calls a snapshot of the listeners, so a listener may unsubscribe itself. */
export const commands = {
  subscribe(cb: Listener): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  emit(cmd: Command): void {
    for (const cb of [...listeners]) {
      try {
        cb(cmd);
      } catch (e) {
        console.error('command listener failed', e); // one bad listener must not stop the others
      }
    }
  },
};
