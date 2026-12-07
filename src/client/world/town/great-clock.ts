/**
 * The Great Clock's dressing of the town (lane GC): what the whole subreddit's weekly winding hangs over the street. Three milestones, each kept
 * for the rest of the week and each on top of the one before:
 *
 *  1. bunting: swags of pennants between the lamp posts and from the lamps up to the roof finials of the theatre and the Bakery;
 *  2. lanterns: warm paper lanterns hanging from the same swags, with a soft halo that comes up as the night does;
 *  3. fireworks: bursts over the town, a rocket and a shell of sparks on a loop (still, a burst held at its widest, under `prefers-reduced-motion`).
 *
 * Built from the dressing table's own lamp rows and the ambience's finials, so it fits Tockton and Saltwind alike and a moved lamp takes its swag with it.
 * Three draw calls in all (bunting, lanterns, and one soft-sprite mesh for the halos and the sparks), none while no milestone is reached: a hidden mesh
 * is an empty draw range (the programs are still set up with the rest of the town, so nothing compiles when a milestone shows). Nothing allocates per
 * frame: `update` writes numbers into the arrays built here. The palette is the game's: brass, teal, cream and lamp light.
 */
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, Matrix4, Mesh, MeshBasicMaterial, ShaderMaterial } from '@iwsdk/core';
import type { Milestone } from '../../../shared/great-clock';
import { createSoftTexture, FLAGS } from './ambience';
import type { FlagDef } from './ambience';
import { mergePieces } from './dressing';
import type { Piece } from './dressing';
import { DRESSING } from './dressing-table';
import type { DressingItem } from './dressing-table';
import { DRESS_Y_M } from './layout';

const CM = 0.01;
type V3 = readonly [number, number, number];

// ---- Numbers of the look (town space, metres, scale 1) --------------------------------------------------------------------------

/** Where a cord is made fast on a lamp post (its cap, 6.5 cm up), and on a roof finial (a little under the pole's top, `FLAGS` stand on the finials). */
const LAMP_CORD_Y_M = 0.06;
const FINIAL_CORD_RISE_M = 0.014;
/** A swag sags by this fraction of its length, at most `SAG_MAX_M`. */
const SAG_FRACTION = 0.06;
const SAG_MAX_M = 0.012;
const CORD_SEGMENTS = 10;
const CORD_HEIGHT_M = 0.0014;
const PENNANT_SPACING_M = 0.0165;
const PENNANT_WIDTH_M = 0.012;
const PENNANT_DROP_M = 0.017;
/** A lantern about every this far along a swag (at most three to a swag), and how far either side of it the bunting leaves free. */
const LANTERN_EVERY_M = 0.05;
const LANTERN_CLEAR_M = 0.0125;
const LANTERN_WIRE_M = 0.004;
const HALO_SIZE_M = 0.032;
const HALO_ALPHA = 0.55;

/** The palette: brass, teal, cream and lamp light (a lit teal for the sky, where the dark teal would vanish). */
const BUNTING_COLORS = [0x1f5c5c, 0xc9a227, 0xf2e6cf, 0xffc66d] as const;
const CORD_COLOR = 0x7a4e2d;
const LANTERN_PAPER = 0xffc66d;
const LANTERN_BRASS = 0xc9a227;
const SPARK_COLORS = [0xffc66d, 0xc9a227, 0xf2e6cf, 0x4fb3a9, 0xffc66d] as const;

/** Fireworks: the shells burst over the back of the town, above the roofs, a loop of PERIOD seconds each, out of step. */
export const BURSTS: ReadonlyArray<{ x: number; y: number; z: number; phase: number }> = [
  { x: -0.21, y: 0.29, z: -0.07, phase: 0.0 },
  { x: -0.1, y: 0.33, z: -0.07, phase: 0.37 },
  { x: 0.03, y: 0.28, z: -0.07, phase: 0.71 },
  { x: 0.14, y: 0.32, z: -0.07, phase: 0.18 },
  { x: 0.24, y: 0.29, z: -0.07, phase: 0.55 },
];
export const SPARKS_PER_BURST = 26;
const BURST_PERIOD_S = 3.8;
const BURST_RADIUS_M = 0.05;
const BURST_DROOP_M = 0.022;
const SPARK_SIZE_M = 0.009;
const ROCKET_SIZE_M = 0.006;
const ROCKET_FROM_Y_M = 0.2;
/** The first part of the loop is the rocket climbing; then the shell opens and fades. */
const RISE = 0.2;
/** Where in its loop a burst is held under reduced motion: wide open and fully lit. */
const STILL_AGE = 0.6;
const FADE_FROM = 0.55;
/** The fireworks come up over this long (seconds). */
const FIRE_EASE_S = 0.8;

// ---- Geometry of the swags ------------------------------------------------------------------------------------------------------

export interface Strand {
  readonly a: V3;
  readonly b: V3;
  readonly sag: number;
  readonly length: number;
}

const lengthOf = (a: V3, b: V3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** The point `t` (0 to 1) along a swag: the straight line between its ends, hung down by a parabola. */
export function swagAt(s: Strand, t: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  out[0] = s.a[0] + (s.b[0] - s.a[0]) * t;
  out[1] = s.a[1] + (s.b[1] - s.a[1]) * t - 4 * s.sag * t * (1 - t);
  out[2] = s.a[2] + (s.b[2] - s.a[2]) * t;
  return out;
}

const strand = (a: V3, b: V3): Strand => {
  const length = lengthOf(a, b);
  return { a, b, length, sag: Math.min(SAG_FRACTION * length, SAG_MAX_M) };
};

/**
 * The swags of a town: from lamp to lamp along the street (left to right), and from each roof finial down to the lamp nearest it in x. A town with
 * no lamp has none. The ends are made fast on the posts and finials, so they are in the places the dressing table and the ambience say.
 */
export function strandsFor(items: readonly DressingItem[] = DRESSING, flags: readonly FlagDef[] = FLAGS): Strand[] {
  const lamps: V3[] = items
    .filter((i) => i.node === 'LampPost')
    .map((i): V3 => [i.x * CM, DRESS_Y_M + LAMP_CORD_Y_M, i.z * CM])
    .sort((p, q) => p[0] - q[0]);
  if (lamps.length === 0) return [];
  const out: Strand[] = [];
  for (let i = 0; i + 1 < lamps.length; i++) out.push(strand(lamps[i], lamps[i + 1]));
  for (const flag of flags) {
    const top: V3 = [flag.x, flag.y + FINIAL_CORD_RISE_M, flag.z];
    const lamp = lamps.reduce((best, l) => (Math.abs(l[0] - top[0]) < Math.abs(best[0] - top[0]) ? l : best));
    out.push(strand(lamp, top));
  }
  return out;
}

export interface Lantern {
  /** Where it hangs from: the point on the swag, town space. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A lantern about every `LANTERN_EVERY_M` along a swag, at most three, spread evenly; none on a swag too short to carry one. */
function lanternTs(s: Strand): number[] {
  const n = Math.min(3, Math.round(s.length / LANTERN_EVERY_M));
  return Array.from({ length: n }, (_, j) => (j + 1) / (n + 1));
}

// ---- Bunting: cords and pennants in one mesh ------------------------------------------------------------------------------------

function buildBunting(strands: readonly Strand[]): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const cord = new Color(CORD_COLOR);
  const tint = BUNTING_COLORS.map((c) => new Color(c));
  const p: [number, number, number] = [0, 0, 0];
  const push = (x: number, y: number, z: number, c: Color): number => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    return positions.length / 3 - 1;
  };
  let colorAt = 0;
  for (const s of strands) {
    // The cord: a flat ribbon facing the viewer, in short straight runs along the swag.
    let prev = -1;
    let prevTop = -1;
    for (let k = 0; k <= CORD_SEGMENTS; k++) {
      swagAt(s, k / CORD_SEGMENTS, p);
      const top = push(p[0], p[1] + CORD_HEIGHT_M / 2, p[2], cord);
      const bottom = push(p[0], p[1] - CORD_HEIGHT_M / 2, p[2], cord);
      if (prev >= 0) index.push(prevTop, prev, bottom, prevTop, bottom, top);
      prev = bottom;
      prevTop = top;
    }
    // The pennants: a triangle hanging from the cord, facing the viewer whichever way the swag runs, colours in turn; clear of the lanterns.
    const lanternsAt = lanternTs(s).map((t) => t * s.length);
    const n = Math.max(2, Math.round(s.length / PENNANT_SPACING_M));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      if (lanternsAt.some((d) => Math.abs(d - t * s.length) < LANTERN_CLEAR_M)) continue;
      swagAt(s, t, p);
      const c = tint[colorAt++ % tint.length];
      const hw = PENNANT_WIDTH_M / 2;
      const a = push(p[0] - hw, p[1], p[2], c);
      const b = push(p[0] + hw, p[1], p[2], c);
      const tip = push(p[0], p[1] - PENNANT_DROP_M, p[2], c);
      index.push(a, b, tip);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array((positions.length / 3) * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

// ---- Lanterns -------------------------------------------------------------------------------------------------------------------

/** One lantern, hung at the origin, as geometry pieces: the wire, a brass cap, the paper body, a brass foot. */
function lanternPieces(at: Lantern): Piece[] {
  const make = (geometry: CylinderGeometry, y: number, color: number): Piece => {
    const c = new Color(color);
    const count = geometry.getAttribute('position').count;
    const rgb = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.set([c.r, c.g, c.b], i * 3);
    geometry.setAttribute('color', new BufferAttribute(rgb, 3));
    return { geometry, matrix: new Matrix4().makeTranslation(at.x, at.y + y, at.z) };
  };
  return [
    make(new CylinderGeometry(0.0004, 0.0004, LANTERN_WIRE_M, 4, 1), -LANTERN_WIRE_M / 2, LANTERN_BRASS),
    make(new CylinderGeometry(0.002, 0.0042, 0.0016, 8, 1), -LANTERN_WIRE_M - 0.0008, LANTERN_BRASS),
    make(new CylinderGeometry(0.0036, 0.003, 0.011, 8, 1), -LANTERN_WIRE_M - 0.0016 - 0.0055, LANTERN_PAPER),
    make(new CylinderGeometry(0.0022, 0.0022, 0.0012, 8, 1), -LANTERN_WIRE_M - 0.0016 - 0.011 - 0.0006, LANTERN_BRASS),
  ];
}

// ---- Soft sprites: lantern halos and firework sparks in one mesh ---------------------------------------------------------------

const SPRITE_VERTEX = /* glsl */ `
attribute vec2 aCorner;
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
	vUv = aCorner * 0.5 + 0.5;
	vAlpha = aAlpha;
	vColor = aColor;
	vec4 world = modelMatrix * vec4( position, 1.0 );
	float townScale = length( modelMatrix[ 0 ].xyz );
	vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
	vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
	world.xyz += ( right * aCorner.x + up * aCorner.y ) * ( 0.5 * aSize * townScale );
	gl_Position = projectionMatrix * viewMatrix * world;
}`;

const SPRITE_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
	float a = texture2D( uMap, vUv ).a * vAlpha;
	if ( a < 0.004 ) discard;
	gl_FragColor = vec4( vColor, a );
	#include <colorspace_fragment>
}`;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/** Unit directions spread evenly over a sphere (Fibonacci), for the sparks of a shell. */
function sphere(n: number): V3[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i): V3 => {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(golden * i) * r, y, Math.sin(golden * i) * r];
  });
}

// ---- The dressing ---------------------------------------------------------------------------------------------------------------

export interface GreatClockDressing {
  readonly group: Group;
  /** Bunting, lanterns, and the soft sprites: the draw calls this adds (up to three, none until a milestone is reached: `drawn`). */
  readonly meshes: readonly Mesh[];
  readonly strands: readonly Strand[];
  readonly lanterns: readonly Lantern[];
  /** The milestone showing now, 0 to 3. */
  readonly milestone: Milestone;
  /** Shows the dressing of a milestone (each includes the ones before it). `reducedMotion` holds the fireworks still. */
  set(milestone: Milestone, reducedMotion?: boolean): void;
  /** One frame; `night` is 0 (day) to 1 (night). True while it moves, so the caller keeps the picture redrawing. Allocation-free. */
  update(dt: number, time: number, night: number): boolean;
}

export interface GreatClockOptions {
  /** The dressing table the lamps come from: `DRESSING` unless a town (Saltwind) or a test passes another. */
  readonly items?: readonly DressingItem[];
  /** The roof finials the swags climb to: the ambience's `FLAGS`. */
  readonly flags?: readonly FlagDef[];
}

/** Shows a mesh up to `count` indices (all with `Infinity`, none with 0) without making it invisible, as `ambience.ts` does. */
const draw = (mesh: Mesh, count: number): void => mesh.geometry.setDrawRange(0, count);

export function buildGreatClock(options: GreatClockOptions = {}): GreatClockDressing {
  const group = new Group();
  group.name = 'GreatClock';
  const strands = strandsFor(options.items, options.flags);

  // ---- bunting
  // Unlit, so the cream and lamp pennants stay cream and lamp in a dim street; `update` dims it at night.
  const buntingMaterial = new MeshBasicMaterial({ name: 'GreatClock_Bunting', vertexColors: true, side: DoubleSide });
  const bunting = new Mesh(buildBunting(strands), buntingMaterial);
  bunting.name = 'GreatClock_Bunting';

  // ---- lanterns
  const lanterns: Lantern[] = [];
  const point: [number, number, number] = [0, 0, 0];
  for (const s of strands) {
    for (const t of lanternTs(s)) {
      swagAt(s, t, point);
      lanterns.push({ x: point[0], y: point[1], z: point[2] });
    }
  }
  const lanternMaterial = new MeshBasicMaterial({ name: 'GreatClock_Lanterns', vertexColors: true });
  const lanternGeometry = lanterns.length > 0 ? mergePieces(lanterns.flatMap(lanternPieces)) : new BufferGeometry();
  const lanternMesh = new Mesh(lanternGeometry, lanternMaterial);
  lanternMesh.name = 'GreatClock_Lanterns';

  // ---- soft sprites: one halo per lantern, then SPARKS_PER_BURST sparks and a rocket for each burst
  const haloCount = lanterns.length;
  const shell = sphere(SPARKS_PER_BURST);
  const quads = haloCount + BURSTS.length * (SPARKS_PER_BURST + 1);
  const centre = new Float32Array(quads * 4 * 3);
  const corner = new Float32Array(quads * 4 * 2);
  const size = new Float32Array(quads * 4);
  const alpha = new Float32Array(quads * 4);
  const color = new Float32Array(quads * 4 * 3);
  const indices = new Uint16Array(quads * 6);
  const corners: ReadonlyArray<readonly [number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let q = 0; q < quads; q++) {
    for (let k = 0; k < 4; k++) corner.set(corners[k], (q * 4 + k) * 2);
    indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
  }
  const place = (q: number, x: number, y: number, z: number, s: number, a: number): void => {
    for (let v = 0; v < 4; v++) {
      const at = (q * 4 + v) * 3;
      centre[at] = x;
      centre[at + 1] = y;
      centre[at + 2] = z;
      size[q * 4 + v] = s;
      alpha[q * 4 + v] = a;
    }
  };
  const paint = (q: number, c: Color): void => {
    for (let v = 0; v < 4; v++) color.set([c.r, c.g, c.b], (q * 4 + v) * 3);
  };
  const lamp = new Color(LANTERN_PAPER);
  lanterns.forEach((l, i) => {
    place(i, l.x, l.y - LANTERN_WIRE_M - 0.0016 - 0.0055, l.z, HALO_SIZE_M, 0); // the middle of the paper body
    paint(i, lamp);
  });
  const shellColors = BURSTS.map((_, b) => new Color(SPARK_COLORS[b % SPARK_COLORS.length]));
  const cream = new Color(0xf2e6cf);
  BURSTS.forEach((_, b) => {
    const base = haloCount + b * (SPARKS_PER_BURST + 1);
    paint(base, lamp); // the rocket
    for (let s = 0; s < SPARKS_PER_BURST; s++) paint(base + 1 + s, s % 4 === 3 ? cream : shellColors[b]); // a quarter of the sparks glint cream
  });
  const geometry = new BufferGeometry();
  const centreAttribute = new BufferAttribute(centre, 3).setUsage(DynamicDrawUsage);
  const sizeAttribute = new BufferAttribute(size, 1).setUsage(DynamicDrawUsage);
  const alphaAttribute = new BufferAttribute(alpha, 1).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', centreAttribute);
  geometry.setAttribute('aCorner', new BufferAttribute(corner, 2));
  geometry.setAttribute('aSize', sizeAttribute);
  geometry.setAttribute('aAlpha', alphaAttribute);
  geometry.setAttribute('aColor', new BufferAttribute(color, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  const spriteMaterial = new ShaderMaterial({
    name: 'GreatClock_Sprites',
    uniforms: { uMap: { value: createSoftTexture() } },
    vertexShader: SPRITE_VERTEX,
    fragmentShader: SPRITE_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const sprites = new Mesh(geometry, spriteMaterial);
  sprites.name = 'GreatClock_Sprites';
  sprites.frustumCulled = false; // the sparks move: their bounds are not worth tracking
  sprites.renderOrder = 4;

  const meshes = [bunting, lanternMesh, sprites];
  group.add(...meshes);
  for (const mesh of meshes) draw(mesh, 0);

  let milestone: Milestone = 0;
  let still = false;
  let fire = 0; // 0 to 1: how far the fireworks have come up
  let seenNight = Number.NaN;
  let stale = true;

  /** Writes the halos for this much night. */
  const lightHalos = (night: number): void => {
    for (let i = 0; i < haloCount; i++) for (let v = 0; v < 4; v++) alpha[i * 4 + v] = HALO_ALPHA * night;
    alphaAttribute.needsUpdate = true;
  };

  /** Writes every shell at `age` (0 to 1 of its loop), faded by `level`. */
  const writeBurst = (b: number, age: number, level: number): void => {
    const base = haloCount + b * (SPARKS_PER_BURST + 1);
    const burst = BURSTS[b];
    if (age < RISE) {
      const a = age / RISE;
      const e = 1 - (1 - a) * (1 - a);
      place(base, burst.x, ROCKET_FROM_Y_M + (burst.y - ROCKET_FROM_Y_M) * e, burst.z, ROCKET_SIZE_M, level);
      for (let s = 0; s < SPARKS_PER_BURST; s++) place(base + 1 + s, burst.x, burst.y, burst.z, 0, 0);
      return;
    }
    const e = (age - RISE) / (1 - RISE);
    const reach = BURST_RADIUS_M * (1 - Math.pow(1 - e, 2.2));
    const fade = 1 - smoothstep(FADE_FROM, 1, e);
    place(base, burst.x, burst.y, burst.z, 0, 0);
    for (let s = 0; s < SPARKS_PER_BURST; s++) {
      const d = shell[s];
      place(base + 1 + s, burst.x + d[0] * reach, burst.y + d[1] * reach - BURST_DROOP_M * e * e, burst.z + d[2] * reach * 0.5, SPARK_SIZE_M * (1 - 0.45 * e), fade * level);
    }
  };

  const dressing: GreatClockDressing = {
    group,
    meshes,
    strands,
    lanterns,
    get milestone() {
      return milestone;
    },
    set(next, reducedMotion = false) {
      const changed = next !== milestone || reducedMotion !== still;
      milestone = next;
      still = reducedMotion;
      if (!changed) return;
      draw(bunting, next >= 1 ? Infinity : 0);
      draw(lanternMesh, next >= 2 && lanterns.length > 0 ? Infinity : 0);
      draw(sprites, next >= 3 ? Infinity : next >= 2 ? haloCount * 6 : 0);
      if (next < 3) fire = 0;
      else if (still) fire = 1;
      stale = true;
    },
    update(dt, time, night) {
      if (milestone === 0) return false;
      if (night !== seenNight || stale) {
        seenNight = night;
        buntingMaterial.color.setScalar(0.95 - 0.4 * night); // painted colours by day, dimmed at night
        if (milestone >= 2) {
          lanternMaterial.color.setScalar(0.8 + 0.2 * night); // paper by day, lit at night
          lightHalos(night);
        }
      }
      if (milestone < 3) {
        stale = false;
        return false;
      }
      const target = 1;
      if (fire !== target) fire = still || Math.abs(target - fire) < 1e-3 ? target : fire + (target - fire) * Math.min(1, dt / FIRE_EASE_S);
      if (still) {
        if (stale) {
          for (let b = 0; b < BURSTS.length; b++) writeBurst(b, STILL_AGE, 1); // a frame held, not played
          centreAttribute.needsUpdate = sizeAttribute.needsUpdate = alphaAttribute.needsUpdate = true;
        }
        stale = false;
        return false;
      }
      for (let b = 0; b < BURSTS.length; b++) writeBurst(b, (((time / BURST_PERIOD_S + BURSTS[b].phase) % 1) + 1) % 1, fire);
      centreAttribute.needsUpdate = sizeAttribute.needsUpdate = alphaAttribute.needsUpdate = true;
      stale = false;
      return true;
    },
  };
  return dressing;
}
