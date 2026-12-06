// The daily faults of the Carousel and the Clock Tower (lane L9): one wrong spur gear in a socket a hand can reach, written in the shape of `RepairDef`
// (src/shared/game/content.ts) so `repairStart` takes an entry as it is. `socketId` names the faulty socket, because the Clock Tower holds a 24-tooth
// and a 10-tooth gear twice in its intended build and the part alone cannot tell them apart. Every entry is the solver's own `runs_wrong`: the
// platform (Carousel) or the escape wheel (Clock Tower) leaves its +-10% band. The ratio is the faulty speed over the intended speed.
// Each fault lists its two decoys: wrong gears too, for the socket, so no tray gear but the fix makes the machine run (the band is narrower than any gear step).
import type { MachineId, RepairSymptom } from '../../game/content';
import type { TrayEntry } from './types';

export interface MachineFault {
  readonly id: string;
  readonly blueprintId: MachineId;
  /** The faulty socket; the faulty part sits in it and the intended part belongs there. */
  readonly socketId: string;
  readonly faultyPartId: string;
  readonly correctPartId: string;
  /** Two wrong gears that go in the same socket and still run wrong. */
  readonly decoys: readonly [string, string];
  readonly symptom: RepairSymptom;
}

const gear = (teeth: number): string => `gear_spur_${teeth}_m1_brass`;
/** A gear that drives the train (the Carousel's pinion, the Clock Tower's first intermediate gear) speeds the machine up with more teeth; a driven one slows it. */
const DRIVERS: ReadonlySet<string> = new Set(['drive_pinion', 'inter_gear_1']);
const ratio = (socketId: string, intended: number, faulty: number): RepairSymptom => ({ kind: 'speed_ratio', ratio: DRIVERS.has(socketId) ? faulty / intended : intended / faulty });

function fault(id: string, blueprintId: MachineId, socketId: string, intended: number, faulty: number, decoys: readonly [number, number]): MachineFault {
  return { id, blueprintId, socketId, faultyPartId: gear(faulty), correctPartId: gear(intended), decoys: [gear(decoys[0]), gear(decoys[1])], symptom: ratio(socketId, intended, faulty) };
}

// Carousel: the drive gear (16T) turns the platform at 0.8 x 10/Z rad/s from the 10T pinion, target 0.5; the pinion (10T) gives 0.8 x Z/16.
export const CAROUSEL_FAULTS: readonly MachineFault[] = [
  fault('dragging_platter', 'carousel', 'drive_gear', 16, 20, [12, 24]),
  fault('racing_platter', 'carousel', 'drive_gear', 16, 12, [20, 10]),
  fault('hasty_pinion', 'carousel', 'drive_pinion', 10, 12, [16, 20]),
  fault('frantic_pinion', 'carousel', 'drive_pinion', 10, 16, [12, 24]),
];

// Clock Tower: the 24T large gear and the 10T first intermediate gear sit on the capstone deck; the escape wheel runs at 0.1389 rad/s, target 0.1309.
export const CLOCK_TOWER_FAULTS: readonly MachineFault[] = [
  fault('hurried_hands', 'clock_tower', 'large_gear', 24, 20, [12, 16]),
  fault('racing_hands', 'clock_tower', 'large_gear', 24, 12, [10, 16]),
  fault('skipping_tick', 'clock_tower', 'inter_gear_1', 10, 12, [20, 24]),
  fault('runaway_tick', 'clock_tower', 'inter_gear_1', 10, 16, [12, 24]),
];

/** Every daily fault of lane L9, in one list for the fault generator. */
export const L9_FAULTS: readonly MachineFault[] = [...CAROUSEL_FAULTS, ...CLOCK_TOWER_FAULTS];

/** The sockets a hand can reach on the two machines, per blueprint id (the repair sockets of these machines). */
export const L9_REPAIR_SOCKETS: Readonly<Record<string, readonly string[]>> = {
  carousel: ['drive_gear', 'drive_pinion'],
  clock_tower: ['large_gear', 'inter_gear_1'],
};

/** The tray of a fault: the fix, then the two decoys flagged as such. */
export const faultTray = (f: MachineFault): TrayEntry[] => [
  { partId: f.correctPartId, quantity: 1 },
  ...f.decoys.map((partId): TrayEntry => ({ partId, quantity: 1, decoy: true })),
];
