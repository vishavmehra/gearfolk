// The command bus (contract C-CMD): what the player did, in order, recorded and counted. Touch input emits here; the race controller
// subscribes. An `Executor` performs a command by ids through the existing game APIs (replay, gallery); it is implemented elsewhere.

import type { Command } from '../../shared/api';

export type { Command };

/** Performs a command on the live bench by ids (`seatNow`, pull, wind, X-ray). Returns false when the command could not be applied. */
export interface Executor {
  apply(cmd: Command): boolean;
}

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
