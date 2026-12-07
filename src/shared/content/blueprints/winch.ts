// The Saltwind Winch blueprint: a quay-side crank winch for the harbour town. Nine sockets, a two-stage reduction up a diagonal, a ratchet and pawl
// that click while it turns, and a drum that winds the rope and lifts the hook. A daily puzzle: it has no story and no plot in Tockton (`town: 'saltwind'`).
//
//   spring == drive 10T --mesh 10:20--> mid_gear 20T == mid_pinion 12T --mesh 12:16--> drum_gear 16T == drum        (the rope)
//      '== crank (the key)                  '== ratchet ..trigger..> pawl
//
// `==` shaft, `..trigger..>` activation. Every rotating part turns about an axis parallel to Z (towards the player), so every pose is a position and a
// turn about Z, except the pawl's fixed angle. The two stages go up a diagonal from the crank at the lower left to the drum at the upper right (30
// degrees from the horizontal), the second stage one plane behind the first so the ratchet sits in front of the big gear; the tooth phases are in the
// rotations (gear-phase.ts), so the teeth mesh on the bench and stay meshed while the rotor turns.
//
// Speeds, rad/s, counter-clockwise seen from the front positive: the spring and the 10T drive gear +0.8; the 20T gear, the 12T pinion and the ratchet -0.4;
// the 16T gear and the drum +0.3 (the right-hand side of the drum rises, so the rope on that side winds up). The pawl is the Well's, on a ratchet that
// turns the same way as the Well's (clockwise), so its pose is the Well's with the ratchet as the centre.

import { MACHINE_TARGET_SPECS } from '../../sim';
import type { MechanicalConnection } from '../../sim';
import { meshDistanceM, meshPhases, mm01 } from './gear-phase';
import { MUSIC_BOX_MIN_RUN_SECONDS } from './music-box';
import { partId, SPUR_GEAR_IDS, trayOf } from './shared';
import type { MachineBlueprint, SocketDefinition } from './types';

type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];
const IDENTITY: Quat = [0, 0, 0, 1];
/** 230 degrees about +Z: the pawl's hook tip lands on the ratchet's 18.5 mm circle at its 100 degree tooth (the Well's, WELL_FOUNTAIN_BLUEPRINT §7.1). */
const PAWL_ROTATION: Quat = [0, 0, 0.9063078, -0.4226183];

const SPRING_IDS = [partId('spring_standard'), partId('spring_worn')];
const CRANK = partId('crank_standard');

/** Teeth of the four gears: the spring's 10T drive gear, the 20T and 12T of the middle shaft, the 16T on the drum's shaft. */
const TEETH = { drive: 10, mid: 20, pinion: 12, drum: 16 } as const;
/** Direction of both meshes, degrees from +X, counter-clockwise: the train climbs the diagonal from the crank to the drum. */
const LINE_DEG = 30;
const LINE = [Math.cos((LINE_DEG * Math.PI) / 180), Math.sin((LINE_DEG * Math.PI) / 180)] as const;

/** Axis of the spring (and the crank, and the drive gear): the lower left. */
const SPRING_AT = [-0.026, 0.058] as const;
const along = (from: readonly [number, number], metres: number): [number, number] => [mm01(from[0] + metres * LINE[0]), mm01(from[1] + metres * LINE[1])];
/** Axis of the middle shaft (the 20T gear, the 12T pinion, the ratchet) and of the drum's shaft (the 16T gear, the drum). */
export const WINCH_MID_AT = along(SPRING_AT, meshDistanceM(TEETH.drive, TEETH.mid));
export const WINCH_DRUM_AT = along(WINCH_MID_AT, meshDistanceM(TEETH.pinion, TEETH.drum));

/** Z of the planes, metres: the front gear plane (drive and 20T gear), the rear one (12T pinion and 16T gear), and what stands in front of them. */
const Z = { front: -0.004, rear: -0.0206, spring: 0.0096, ratchet: 0.0075, drum: 0.0204, crank: 0.0232 } as const;

const phase1 = meshPhases(TEETH.drive, TEETH.mid, LINE_DEG);
const phase2 = meshPhases(TEETH.pinion, TEETH.drum, LINE_DEG);

const socket = (
  id: string,
  family: SocketDefinition['family'],
  node: string,
  accepts: readonly string[],
  position: Vec3,
  dependencies: readonly string[] = [],
  rotation: Quat = IDENTITY,
): SocketDefinition => ({ id, family, node, required: true, acceptedPartIds: accepts, dependencies, position, rotation });

const at = (xy: readonly [number, number], z: number): Vec3 => [xy[0], xy[1], z];

/** The pose table. Gears stand on their own pins, so none depends on another and each wrong gear can be lifted out alone. */
const sockets: readonly SocketDefinition[] = [
  socket('drive_gear', 'spur_gear', 'GearDrive', SPUR_GEAR_IDS, at(SPRING_AT, Z.front), [], phase1.first),
  socket('spring', 'spring', 'Spring', SPRING_IDS, at(SPRING_AT, Z.spring)),
  socket('crank', 'winding_key', 'Crank', [CRANK], at(SPRING_AT, Z.crank), ['spring']),
  socket('mid_gear', 'spur_gear', 'GearMid', SPUR_GEAR_IDS, at(WINCH_MID_AT, Z.front), [], phase1.second),
  socket('mid_pinion', 'spur_gear', 'GearPinion', SPUR_GEAR_IDS, at(WINCH_MID_AT, Z.rear), [], phase2.first),
  socket('ratchet', 'ratchet', 'Ratchet', [partId('ratchet_wheel')], at(WINCH_MID_AT, Z.ratchet)),
  socket('pawl', 'pawl', 'Pawl', [partId('pawl_standard')], [mm01(WINCH_MID_AT[0] + 0.0189), mm01(WINCH_MID_AT[1] + 0.0336), Z.ratchet], ['ratchet'], PAWL_ROTATION),
  socket('drum_gear', 'spur_gear', 'GearDrum', SPUR_GEAR_IDS, at(WINCH_DRUM_AT, Z.rear), [], phase2.second),
  socket('drum', 'structural', 'Drum', [partId('winch_drum')], at(WINCH_DRUM_AT, Z.drum)),
];

const connections: readonly MechanicalConnection[] = [
  { id: 'c_spring_drive', type: 'shaft', from: 'spring', to: 'drive_gear' },
  { id: 'c_stage1', type: 'mesh', from: 'drive_gear', to: 'mid_gear' }, // teeth and module are read from the installed parts
  { id: 'c_mid_pinion', type: 'shaft', from: 'mid_gear', to: 'mid_pinion' },
  { id: 'c_mid_ratchet', type: 'shaft', from: 'mid_gear', to: 'ratchet' },
  { id: 'c_stage2', type: 'mesh', from: 'mid_pinion', to: 'drum_gear' },
  { id: 'c_gear_drum', type: 'shaft', from: 'drum_gear', to: 'drum' },
  { id: 't_pawl', type: 'trigger', from: 'ratchet', to: 'pawl' },
];

const intended: Readonly<Record<string, string>> = {
  drive_gear: partId('gear_spur_10_m1'),
  spring: partId('spring_standard'),
  crank: CRANK,
  mid_gear: partId('gear_spur_20_m1'),
  mid_pinion: partId('gear_spur_12_m1'),
  ratchet: partId('ratchet_wheel'),
  pawl: partId('pawl_standard'),
  drum_gear: partId('gear_spur_16_m1'),
  drum: partId('winch_drum'),
};

/** Where the rope leaves the drum and how the hook rides it (the housing GLB's `Winch_Rope` and `Winch_Hook`; the build reads these, not the file). */
export const WINCH_ROPE = {
  /** Metres of rope the drum takes up per radian: the radius of the rope's coil on the hub. */
  metresPerRad: 0.0106,
  /** The rope hangs from the drum's right-hand tangent point, at the drum's own height. */
  x: mm01(WINCH_DRUM_AT[0] + 0.0106),
  topY: WINCH_DRUM_AT[1],
  /** The hook's eye when the rope is paid out, and how far it can rise before the drum is full: about 16 s of a fully wound spring. */
  hookRestY: 0.03,
  travelM: 0.05,
} as const;

export const WINCH: MachineBlueprint = {
  id: 'winch',
  name: 'Winch',
  version: 1,
  town: 'saltwind',
  sockets,
  connections,
  power: { source: 'mainspring', socketId: 'spring' },
  // The drum at 0.3 rad/s plus or minus 10 percent, and at least half a cylinder turn's worth of spring (the Music Box's rule): the worn spring is `runs_wrong`.
  targets: {
    angularVelocity: { drum: MACHINE_TARGET_SPECS.winchDrum.angularVelocity },
    tolerance: { drum: MACHINE_TARGET_SPECS.winchDrum.tolerance },
    minRunSeconds: MUSIC_BOX_MIN_RUN_SECONDS,
  },
  // COL_Case of the housing (the file's own box): the quay, the back board and the gantry.
  housing: { assetId: 'winch_base', xray: { radius: 0.085, top: 0.13 } },
  intended,
  tray: trayOf(intended, [partId('gear_spur_12_m1'), partId('gear_spur_24_m1')]),
};

export const WINCH_TEETH = TEETH;
