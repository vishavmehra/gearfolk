// What the player did, counted: a pure reducer over the command bus. The race controller feeds it every command; the finish request
// carries the totals (the server clamps them again, so a lying client gains nothing).

import { RUN_DEDUPE_MS } from '../../shared/race/medals';
import type { Command } from '../touch/commands';

/** The three counters the score reads (thrift: extra swaps, test runs beyond two, the Helper). */
export interface Counters {
  /** Seatings of a tray part on an unlocked socket. The ideal fix is one. */
  swaps: number;
  /** Presses of the Run plaque. */
  runs: number;
  /** True once the Helper was asked. */
  helper: boolean;
  /** Switch-ons of the X-ray lens reported (a toggle may be reported twice; a Clean Repair only asks whether it is 0). It costs no thrift. */
  xrays: number;
  /** Race-clock time of the last counted run and Helper press, for the double-report guard (`DEDUPE_MS`). -Infinity before the first. */
  lastRunAt: number;
  lastHelperAt: number;
}

/** The sockets and tray parts that decide what counts. */
export interface CounterRules {
  /** Sockets the player may change: only a seating here is a swap. */
  unlocked: ReadonlySet<string>;
  /** Part ids the tray holds: only seating one of these is a swap (putting a unit's own pinion back is not). */
  trayParts: ReadonlySet<string>;
}

/**
 * A Run or Helper press can reach the bus twice (the touch layer reports the tap it saw, the flow UI reports the press it handled). Two of
 * the same kind this close are one press: nobody can press Run twice in a quarter of a second, and the Helper rests longer than that.
 */
export const DEDUPE_MS = RUN_DEDUPE_MS;

export const noCounts = (): Counters => ({ swaps: 0, runs: 0, helper: false, xrays: 0, lastRunAt: -Infinity, lastHelperAt: -Infinity });

/** The counters after `cmd` (`cmd.t` is on the race clock). Returns a new object; never changes `state`. */
export function reduceCounters(state: Counters, cmd: Command, rules: CounterRules): Counters {
  switch (cmd.kind) {
    case 'seat':
      return rules.unlocked.has(cmd.socket) && rules.trayParts.has(cmd.partId) ? { ...state, swaps: state.swaps + 1 } : state;
    case 'run':
      return cmd.t - state.lastRunAt < DEDUPE_MS ? state : { ...state, runs: state.runs + 1, lastRunAt: cmd.t };
    case 'helper':
      return cmd.t - state.lastHelperAt < DEDUPE_MS ? state : { ...state, helper: true, lastHelperAt: cmd.t };
    case 'xray':
      return cmd.on ? { ...state, xrays: state.xrays + 1 } : state; // costs no thrift, but a Clean Repair has none
    default:
      return state; // pull and wind cost nothing
  }
}

/** The counters after a whole list of commands, in order. */
export function countAll(commands: readonly Command[], rules: CounterRules): Counters {
  return commands.reduce((state, cmd) => reduceCounters(state, cmd, rules), noCounts());
}

/** The most commands (after merging) and bytes of JSON the finish request carries as `actions`; the body limit is 16 KB. */
export const MAX_ACTIONS = 120;
export const MAX_ACTIONS_BYTES = 8_000;

/**
 * The recorded actions as the finish request sends them: winding is merged (a wound key is hundreds of small turns), then the list is cut
 * to `MAX_ACTIONS` and `MAX_ACTIONS_BYTES`. The first commands are kept (the order of the repair matters more than its tail) and so is the
 * last one, because a practice finish the server times is timed from the largest `t` it is shown.
 */
export function compactActions(actions: readonly Command[]): Command[] {
  const merged: Command[] = [];
  for (const cmd of actions) {
    const last = merged[merged.length - 1];
    if (cmd.kind === 'wind' && last?.kind === 'wind') merged[merged.length - 1] = { ...last, units: last.units + cmd.units };
    else merged.push(cmd);
  }
  const sizeOf = (cmd: Command): number => JSON.stringify(cmd).length + 1;
  const tail = merged[merged.length - 1];
  const out: Command[] = [];
  let bytes = 2;
  for (let i = 0; i < merged.length; i++) {
    const cmd = merged[i];
    const size = sizeOf(cmd);
    if (i === merged.length - 1) {
      if (out.length < MAX_ACTIONS && bytes + size <= MAX_ACTIONS_BYTES) out.push(cmd);
      break;
    }
    // keep room for the last command
    if (out.length >= MAX_ACTIONS - 1 || bytes + size + sizeOf(tail) > MAX_ACTIONS_BYTES) {
      out.push(tail);
      break;
    }
    out.push(cmd);
    bytes += size;
  }
  return out;
}
