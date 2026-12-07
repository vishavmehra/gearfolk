// Tooth phase of two meshing spur gears, written into the socket poses of the Saltwind machines (the Winch, the Lighthouse).
//
// Every library gear has tooth 0 on its local +X. Two gears whose centres lie on the line at `lineDeg` (from the first to the second) mesh when one has a
// tooth on that line where the other has a gap. This module turns each gear by the angle that puts it so, as a quaternion about Z for the socket's rotation.
// Because the rotation lives in the pose (the rotor's rest quaternion starts from it), the teeth also stay in step while the machine runs.

type Quat = readonly [number, number, number, number];
const DEG = Math.PI / 180;

const mod = (x: number, m: number): number => ((x % m) + m) % m;
/** Rounds away float dust so a phase of exactly 0 or half a pitch stays that. */
const clean = (x: number): number => Math.round(x * 1e9) / 1e9;

/** A rotation about +Z by `deg`. */
export const rotZ = (deg: number): Quat => [0, 0, Math.sin((deg * DEG) / 2), Math.cos((deg * DEG) / 2)];

/** Hamilton product `a * b`: `b` is applied first, then `a`. */
export function composeQuat(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

/** The turn about Z, in degrees in [0, one pitch), that puts a tooth (`want` 'tooth') or a gap ('gap') of an `teeth`-tooth gear on the direction `towardDeg`. */
export function phaseDeg(teeth: number, towardDeg: number, want: 'tooth' | 'gap'): number {
  const pitch = 360 / teeth;
  return clean(mod(want === 'tooth' ? towardDeg : towardDeg + pitch / 2, pitch));
}

/**
 * The two gear turns of a mesh: `first` has a tooth towards the second, `second` a gap towards the first. `lineDeg` is the direction from the first centre to
 * the second, measured counter-clockwise from +X seen from the front.
 */
export function meshPhases(firstTeeth: number, secondTeeth: number, lineDeg: number): { first: Quat; second: Quat } {
  return { first: rotZ(phaseDeg(firstTeeth, lineDeg, 'tooth')), second: rotZ(phaseDeg(secondTeeth, lineDeg + 180, 'gap')) };
}

/** Rounds a metre value to a tenth of a millimetre, so the poses in the blueprints and in the GLB empties agree to the digit. */
export const mm01 = (metres: number): number => Math.round(metres * 1e4) / 1e4;

/** Spur gears of module 2.5 mm mesh at 1.25 mm times the sum of the teeth plus 1.0 mm of play (gen_gear_spur.py): the centre distance, in metres. */
export const meshDistanceM = (teethA: number, teethB: number): number => (1.25 * (teethA + teethB) + 1) / 1000;

/** Quaternion unit-length check helper for tests. */
export const quatLength = (q: Quat): number => Math.hypot(...q);
