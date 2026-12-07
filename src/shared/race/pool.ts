// The ONE place the generator reads its authored repairs from. Each entry says which machine, which wrong part and which right part; the
// socket is read from the content (`repairStart`) unless the entry names it (`socketId`: needed when the right part sits in more than one
// socket of the machine, as the Clock Tower's gears do). `decoys` are the tray decoys its author picked, used first on that fault.
// To feed the generator more repairs, add them to the array `faultPool` returns (lane L9's `L9_FAULTS` is this shape: import it and spread it in).

import { L9_FAULTS, SALTWIND_FAULTS } from '../content/blueprints';
import { REPAIR_IDS, REPAIRS } from '../game/content';

export interface PoolRepair {
  readonly id: string;
  /** The machine: a `MachineId`. */
  readonly blueprintId: string;
  readonly faultyPartId: string;
  readonly correctPartId: string;
  /** The socket that holds the faulty part, when `repairStart` cannot tell it from the right part alone. */
  readonly socketId?: string;
  /** Tray decoys chosen by the author of this fault. */
  readonly decoys?: readonly string[];
}

/** Every authored repair the generator knows. Today: the game's own `REPAIRS`. */
export const faultPool = (): readonly PoolRepair[] => [...REPAIR_IDS.map((id) => REPAIRS[id]), ...L9_FAULTS, ...SALTWIND_FAULTS];
