// The daily faults of Saltwind's two machines (the Winch and the Lighthouse): one wrong spur gear in a socket a hand can reach, or the worn spring, written
// in the shape of `RepairDef` (src/shared/game/content.ts) so `repairStart` takes an entry as it is. Each entry names a socket; the fault generator then offers
// every wrong part the socket accepts that the solver itself calls `runs_wrong` (the band is narrower than any gear step but one, see the tests).
// The ratio of a symptom is the faulty speed over the target speed: a gear that DRIVES the train speeds the machine up with more teeth, a driven one slows it.
import type { MachineId, RepairSymptom } from '../../game/content';

export interface SaltwindFault {
  readonly id: string;
  readonly blueprintId: MachineId;
  /** The faulty socket; the faulty part sits in it and the intended part belongs there. */
  readonly socketId: string;
  readonly faultyPartId: string;
  readonly correctPartId: string;
  /** Tray decoys this fault's author picked, if any: wrong gears for the socket. */
  readonly decoys?: readonly string[];
  readonly symptom: RepairSymptom;
}

const gear = (teeth: number): string => `gear_spur_${teeth}_m1_brass`;
const WORN = 'spring_worn_brass';
const SPRING = 'spring_standard_brass';

/** A wrong gear in a gear socket. `driver`: the socket's gear drives its mesh (more teeth is faster), otherwise it is driven (more teeth is slower). */
function gearFault(id: string, blueprintId: MachineId, socketId: string, driver: boolean, intended: number, faulty: number, decoys: readonly [number, number]): SaltwindFault {
  return {
    id,
    blueprintId,
    socketId,
    faultyPartId: gear(faulty),
    correctPartId: gear(intended),
    decoys: [gear(decoys[0]), gear(decoys[1])],
    symptom: { kind: 'speed_ratio', ratio: driver ? faulty / intended : intended / faulty },
  };
}

/** The worn spring: the machine stirs once and stops (the Music Box's lesson in a new machine). */
const wornSpring = (id: string, blueprintId: MachineId): SaltwindFault => ({
  id,
  blueprintId,
  socketId: 'spring',
  faultyPartId: WORN,
  correctPartId: SPRING,
  symptom: { kind: 'short_runtime', seconds: 1.5 },
});

// Winch: the drum turns at 0.8 x (10/20) x (12/16) = 0.3 rad/s.
export const WINCH_FAULTS: readonly SaltwindFault[] = [
  gearFault('hasty_hoist', 'winch', 'drive_gear', true, 10, 12, [16, 18]),
  gearFault('lurching_hook', 'winch', 'mid_gear', false, 20, 16, [12, 24]),
  gearFault('racing_pinion', 'winch', 'mid_pinion', true, 12, 16, [10, 18]),
  gearFault('crawling_drum', 'winch', 'drum_gear', false, 16, 20, [12, 24]),
  wornSpring('tired_winch', 'winch'),
];

// Lighthouse: the lens turns at 0.8 x (10/12) x (12/16) = 0.5 rad/s.
export const LIGHTHOUSE_FAULTS: readonly SaltwindFault[] = [
  gearFault('flickering_lens', 'lighthouse', 'pinion', true, 10, 12, [16, 18]),
  gearFault('dozing_beam', 'lighthouse', 'mid_gear', false, 12, 16, [10, 18]),
  gearFault('hurried_beam', 'lighthouse', 'mid_pinion', true, 12, 16, [10, 18]),
  gearFault('lagging_lamp', 'lighthouse', 'drive_gear', false, 16, 20, [12, 24]),
  wornSpring('dim_lamp', 'lighthouse'),
];

/** Every daily fault of the two Saltwind machines, in one list for the fault generator. */
export const SALTWIND_FAULTS: readonly SaltwindFault[] = [...WINCH_FAULTS, ...LIGHTHOUSE_FAULTS];

/** The sockets a hand can reach on the two machines, per blueprint id (the repair sockets of these machines). */
export const SALTWIND_REPAIR_SOCKETS: Readonly<Record<string, readonly string[]>> = {
  winch: ['drive_gear', 'mid_gear', 'mid_pinion', 'drum_gear', 'spring'],
  lighthouse: ['pinion', 'mid_gear', 'mid_pinion', 'drive_gear', 'spring'],
};
