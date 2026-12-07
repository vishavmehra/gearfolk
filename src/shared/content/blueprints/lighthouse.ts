// The Saltwind Lighthouse blueprint: a striped tower over a keeper's machine room. Eleven sockets: a two-stage reduction in the open room, a right-angle
// bevel pair, an 18 cm vertical shaft up the tower, and the lens in the lantern. A daily puzzle: no story and no plot in Tockton (`town: 'saltwind'`).
//
//   spring == pinion 10T --mesh 10:12--> mid_gear 12T == mid_pinion 12T --mesh 12:16--> drive_gear 16T == bevel_a --mesh 12:12 (90 degrees)--> bevel_b == shaft == lens
//      '== key
//
// The reduction turns about Z (towards the player); the bevel pair is the Belfry's (its fit and its poses, BELFRY_BLUEPRINT §7.1), so the shaft, bevel B and
// the lens turn about -Y, a local +Z turned by `RX_PLUS`. The pinion and the 12T gear mesh upwards, the second stage runs to the right one plane behind, and
// the 16T gear sits on the tower's axis (x 0, z 0 at the apex of the bevel pair). Tooth phases are in the rotations (gear-phase.ts).
//
// Speeds, rad/s: the spring and the pinion +0.8; the 12T pair -0.667; the 16T gear and bevel A +0.5; bevel B, the shaft and the lens -0.5 about local +Z,
// which is +0.5 about the world's +Y: the lens sweeps counter-clockwise seen from above, once in 12.6 s.

import { MACHINE_TARGET_SPECS } from '../../sim';
import type { MechanicalConnection } from '../../sim';
import { composeQuat, meshDistanceM, meshPhases, mm01, rotZ } from './gear-phase';
import { MUSIC_BOX_MIN_RUN_SECONDS } from './music-box';
import { partId, SPUR_GEAR_IDS, trayOf } from './shared';
import type { MachineBlueprint, SocketDefinition } from './types';

type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];
const IDENTITY: Quat = [0, 0, 0, 1];
/** Rx(+90 degrees): turns a part's local +Z onto -Y, the axis of the vertical shaft (the Belfry's). */
const RX_PLUS: Quat = [0.7071068, 0, 0, 0.7071068];
/** Half a tooth pitch of bevel B (360 / 12 / 2), in degrees: a gap of B where a tooth of A comes (the Belfry's phase). */
const BEVEL_B_PHASE_DEG = 15;

const BEARING = partId('bearing_pillow_block');
const BEVEL = partId('gear_bevel_12');
const SPRING_IDS = [partId('spring_standard'), partId('spring_worn')];
const KEY = partId('winding_key');

/** Teeth of the four gears: the spring's pinion, the 12T pair of the middle shaft, the 16T gear on the tower's axis. */
const TEETH = { pinion: 10, mid: 12, midPinion: 12, drive: 16 } as const;

/** The 16T gear's axis is the tower's: the bevel pair's apex is at (0, APEX_Y, 0). */
export const LIGHTHOUSE_APEX_Y = 0.095;
const DRIVE_AT = [0, LIGHTHOUSE_APEX_Y] as const;
/** The middle shaft is to the left of the 16T gear, on the horizontal line of the second mesh; the spring's axis is straight below it. */
const MID_AT = [mm01(DRIVE_AT[0] - meshDistanceM(TEETH.midPinion, TEETH.drive)), DRIVE_AT[1]] as const;
const SPRING_AT = [MID_AT[0], mm01(MID_AT[1] - meshDistanceM(TEETH.pinion, TEETH.mid))] as const;

/** Z of the planes, metres: the front gear plane (pinion and 12T gear), the rear one (12T pinion and 16T gear); the bevel pair's apex is on z 0. */
const Z = { front: -0.0095, rear: -0.0261, spring: 0.0041, key: 0.0111, bevelA: -0.011 } as const;

const first = meshPhases(TEETH.pinion, TEETH.mid, 90); // the pinion is below the 12T gear
const second = meshPhases(TEETH.midPinion, TEETH.drive, 0); // the 16T gear is to the right of the 12T pinion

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

/** The lens turns inside the lantern, near the top of the shaft. */
export const LIGHTHOUSE_LENS_Y = 0.2445;

/** The pose table. The four gears stand on their own pins: none depends on another, so each wrong gear can be lifted out alone. */
const sockets: readonly SocketDefinition[] = [
  socket('pinion', 'spur_gear', 'GearPinion', SPUR_GEAR_IDS, at(SPRING_AT, Z.front), [], first.first),
  socket('spring', 'spring', 'Spring', SPRING_IDS, at(SPRING_AT, Z.spring)),
  socket('key', 'winding_key', 'Key', [KEY], at(SPRING_AT, Z.key), ['spring']),
  socket('mid_gear', 'spur_gear', 'GearMid', SPUR_GEAR_IDS, at(MID_AT, Z.front), [], first.second),
  socket('mid_pinion', 'spur_gear', 'GearMidPinion', SPUR_GEAR_IDS, at(MID_AT, Z.rear), [], second.first),
  socket('drive_gear', 'spur_gear', 'GearDrive', SPUR_GEAR_IDS, at(DRIVE_AT, Z.rear), [], second.second),
  socket('bevel_a', 'bevel_gear', 'BevelA', [BEVEL], [DRIVE_AT[0], LIGHTHOUSE_APEX_Y, Z.bevelA]),
  socket('bevel_b', 'bevel_gear', 'BevelB', [BEVEL], [0, mm01(LIGHTHOUSE_APEX_Y + 0.0124), 0], [], composeQuat(RX_PLUS, rotZ(BEVEL_B_PHASE_DEG))),
  socket('bearing_foot', 'structural', 'BearingFoot', [BEARING], [0, mm01(LIGHTHOUSE_APEX_Y + 0.0280), 0], [], RX_PLUS),
  // The shaft goes in from above through the lantern floor and the bearing into bevel B's bore, so it waits for both.
  socket('shaft', 'shaft', 'Shaft', [partId('shaft_long')], [0, mm01(LIGHTHOUSE_APEX_Y + 0.094), 0], ['bevel_b', 'bearing_foot'], RX_PLUS),
  socket('lens', 'structural', 'Lens', [partId('lighthouse_lens')], [0, LIGHTHOUSE_LENS_Y, 0], ['shaft'], RX_PLUS),
];

const connections: readonly MechanicalConnection[] = [
  { id: 'c_spring_pinion', type: 'shaft', from: 'spring', to: 'pinion' },
  { id: 'c_stage1', type: 'mesh', from: 'pinion', to: 'mid_gear' }, // teeth and module are read from the installed parts
  { id: 'c_mid_pinion', type: 'shaft', from: 'mid_gear', to: 'mid_pinion' },
  { id: 'c_stage2', type: 'mesh', from: 'mid_pinion', to: 'drive_gear' },
  { id: 'c_gear_bevel', type: 'shaft', from: 'drive_gear', to: 'bevel_a' },
  { id: 'c_bevel', type: 'mesh', from: 'bevel_a', to: 'bevel_b' }, // both 12 teeth, one module token: 1:1, and it reverses
  { id: 'c_bevel_shaft', type: 'shaft', from: 'bevel_b', to: 'shaft' },
  { id: 'c_shaft_lens', type: 'shaft', from: 'shaft', to: 'lens' },
];

const intended: Readonly<Record<string, string>> = {
  pinion: partId('gear_spur_10_m1'),
  spring: partId('spring_standard'),
  key: KEY,
  mid_gear: partId('gear_spur_12_m1'),
  mid_pinion: partId('gear_spur_12_m1'),
  drive_gear: partId('gear_spur_16_m1'),
  bevel_a: BEVEL,
  bevel_b: BEVEL,
  bearing_foot: BEARING,
  shaft: partId('shaft_long'),
  lens: partId('lighthouse_lens'),
};

export const LIGHTHOUSE: MachineBlueprint = {
  id: 'lighthouse',
  name: 'Lighthouse',
  version: 1,
  town: 'saltwind',
  sockets,
  connections,
  power: { source: 'mainspring', socketId: 'spring' },
  // The lens at 0.5 rad/s plus or minus 10 percent, and at least half a cylinder turn's worth of spring: the worn spring is `runs_wrong`.
  targets: {
    angularVelocity: { lens: MACHINE_TARGET_SPECS.lighthouseLens.angularVelocity },
    tolerance: { lens: MACHINE_TARGET_SPECS.lighthouseLens.tolerance },
    minRunSeconds: MUSIC_BOX_MIN_RUN_SECONDS,
  },
  // COL_Case of the housing (the file's own box): the plinth, the machine room and the tower to the lantern roof.
  housing: { assetId: 'lighthouse_base', xray: { radius: 0.075, top: 0.3 } },
  intended,
  tray: trayOf(intended, [partId('gear_spur_16_m1'), partId('gear_spur_24_m1')]),
};

/** What of `lighthouse_base.glb` the blueprint calls the shell (the striped tower, faded by the X-ray): the body mesh and its materials. */
export const LIGHTHOUSE_SHELL = { node: 'Lighthouse_Plinth', materials: ['Mat_CreamEnamel', 'Mat_TealPaint'] } as const;
