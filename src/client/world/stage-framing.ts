/**
 * Framing of the 2D page (the desktop preview and the gift viewer): which zoom and which shift of the authored preview camera
 * keep the whole stage, or one machine, inside the part of the window that no panel covers. Pure maths, no three.js: the
 * camera is the one authored in iwsdk.config.json and the stage root the one in public/scenes/main.iwsdk.scene.json
 * (tests/stage-framing.test.ts reads both files, so a change to either fails there instead of silently mis-framing).
 * Immersive sessions ignore all of it: the headset owns the projection.
 */

export type V3 = readonly [number, number, number];

/** An axis-aligned box in stage-local metres (stage root = the velvet top, +Y up, +Z towards the player). */
export interface StageBox {
  readonly min: V3;
  readonly max: V3;
}

/** Pixels of the window that something else covers: a panel, a button bar, a card. */
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** What `fitStand` applies: `camera.zoom`, and `camera.setViewOffset(w, h, offsetX, offsetY, w, h)`. */
export interface StageFrame {
  readonly zoom: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** Where a camera stands and what it looks at, in world metres, with its vertical field of view. */
export interface CameraPose {
  readonly position: V3;
  readonly lookAt: V3;
  readonly fovDeg: number;
}

// The authored preview camera (iwsdk.config.json `world.render`) and the stage root (the scene's `stage` node).
export const PREVIEW_CAMERA = { position: [0, 1.2, 0], lookAt: [0, 0.85, -0.55], fovDeg: 45 } as const;

/** How the stage is seen: the camera, and the turn of the stage about its vertical (0: as authored). */
export interface FramingView {
  readonly camera: CameraPose;
  readonly yaw: number;
}
/** The authored view: the preview camera, the stage unturned. */
export const PREVIEW_VIEW: FramingView = { camera: PREVIEW_CAMERA, yaw: 0 };
/**
 * Where the stage root stands in the 2D page. Immersive sessions place it themselves (table anchor or stand), so this is the
 * authored pose only: about a metre along the camera's line of sight, so the near edge of the stage is not under the lens (the
 * stand is 64 x 59 cm and the workbench reaches its front edge) and the town reads from the front, from above.
 */
export const STAGE_ORIGIN: V3 = [0, 0.6, -0.95];

/** Everything that can stand on the stage, in stage-local metres (TOCKTON_DIMENSIONS §3, §4, §5, §9). */
export const STAND_BOX: StageBox = { min: [-0.32, -0.045, -0.17], max: [0.32, 0, 0.42] };
/** The town's 60 x 30 cm footprint and the tallest thing on it (the Clock Tower, or the trunk with its lid open). */
export const TOWN_BOX: StageBox = { min: [-0.3, 0, -0.15], max: [0.3, 0.3, 0.15] };
/** The workbench (45 x 25 cm, 3 cm top) and the run sign that stands on it. */
export const BENCH_BOX: StageBox = { min: [-0.225, 0, 0.15], max: [0.225, 0.17, 0.4] };
export const STAGE_BOXES: readonly StageBox[] = [STAND_BOX, TOWN_BOX, BENCH_BOX];

/** The window around the stage that stays empty, as a fraction of the free area. */
const MARGIN = 0.94;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;
/** The preview's own buttons (Back to start, Enter XR above; the hint below) keep this much of the window. */
export const PREVIEW_INSETS: Insets = { top: 64, right: 0, bottom: 72, left: 0 };

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** The camera's own axes (forward, right, up) and the tangent of its half field of view. */
function axesOf(cam: CameraPose): { forward: V3; right: V3; up: V3; tanHalfFov: number } {
  const forward = unit(sub(cam.lookAt, cam.position));
  const right = unit(cross(forward, [0, 1, 0]));
  return { forward, right, up: cross(right, forward), tanHalfFov: Math.tan((cam.fovDeg * Math.PI) / 360) };
}

/** Corners of every box. */
function corners(boxes: readonly StageBox[]): V3[] {
  const out: V3[] = [];
  for (const { min, max } of boxes) {
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
  }
  return out;
}

/**
 * Where the boxes land on screen with zoom 1, in units where the window is two units tall (y up) and `W / H` times two wide.
 * Every corner is in front of the camera: the stage is half a metre away and the camera looks at it. `view`: the camera, and how far the stage is turned (the boxes are in
 * the stage's own, unturned metres either way).
 */
export function projectedBounds(boxes: readonly StageBox[], view: FramingView = PREVIEW_VIEW): { xmin: number; xmax: number; ymin: number; ymax: number } {
  const camera = view.camera;
  const { forward, right, up, tanHalfFov } = axesOf(camera);
  const [sin, cos] = [Math.sin(view.yaw), Math.cos(view.yaw)];
  let xmin = Infinity;
  let xmax = -Infinity;
  let ymin = Infinity;
  let ymax = -Infinity;
  for (const q of corners(boxes)) {
    const d = sub([STAGE_ORIGIN[0] + q[0] * cos + q[2] * sin, STAGE_ORIGIN[1] + q[1], STAGE_ORIGIN[2] - q[0] * sin + q[2] * cos], camera.position);
    const depth = dot(d, forward) * tanHalfFov;
    const x = dot(d, right) / depth;
    const y = dot(d, up) / depth;
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
    ymin = Math.min(ymin, y);
    ymax = Math.max(ymax, y);
  }
  return { xmin, xmax, ymin, ymax };
}

/**
 * The zoom and the shift that put `boxes` in the middle of the window minus `insets`, as large as fits (never beyond
 * `maxZoom`). A degenerate window gives the floor zoom and no shift.
 */
export function frameBoxes(
  viewW: number,
  viewH: number,
  boxes: readonly StageBox[],
  insets: Insets = PREVIEW_INSETS,
  maxZoom = MAX_ZOOM,
  margin = MARGIN,
  view: FramingView = PREVIEW_VIEW,
): StageFrame {
  const freeW = viewW - insets.left - insets.right;
  const freeH = viewH - insets.top - insets.bottom;
  if (!(viewW > 0 && viewH > 0 && freeW > 0 && freeH > 0)) return { zoom: MIN_ZOOM, offsetX: 0, offsetY: 0 };
  const b = projectedBounds(boxes, view);
  const halfW = (b.xmax - b.xmin) / 2;
  const halfH = (b.ymax - b.ymin) / 2;
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, (margin * freeW) / viewH / halfW, (margin * freeH) / viewH / halfH));
  // Centre of the free area and of the content, in the same units (two per window height).
  const cx = (insets.left - insets.right) / viewH;
  const cy = (insets.bottom - insets.top) / viewH;
  const shiftX = cx - (zoom * (b.xmin + b.xmax)) / 2;
  const shiftY = cy - (zoom * (b.ymin + b.ymax)) / 2;
  // Content moving right is the view window moving left, hence the sign; content moving up is the window moving down.
  return { zoom, offsetX: (-shiftX * viewH) / 2, offsetY: (shiftY * viewH) / 2 };
}

/** The whole stage: stand, town and workbench, clear of the preview's own buttons. */
export const stageFrame = (viewW: number, viewH: number, insets: Insets = PREVIEW_INSETS): StageFrame => frameBoxes(viewW, viewH, STAGE_BOXES, insets, 1.4);

/** A margin of velvet round a machine, so it does not touch the edge of the frame. */
const SKIRT_M = 0.03;
/** A machine gets more air than the whole stage: the card and the preview's buttons sit close by. */
const MACHINE_MARGIN = 0.84;

/** One machine (its box in stage-local metres) with a margin of velvet round it, for the gift viewer. */
export function machineFrame(viewW: number, viewH: number, machine: StageBox, insets: Insets): StageFrame {
  const skirt: StageBox = {
    min: [machine.min[0] - SKIRT_M, machine.min[1], machine.min[2] - SKIRT_M],
    max: [machine.max[0] + SKIRT_M, machine.max[1], machine.max[2] + SKIRT_M],
  };
  return frameBoxes(viewW, viewH, [skirt], insets, MAX_ZOOM, MACHINE_MARGIN);
}

/** The zoom alone, for callers that do not shift the view. */
export const standZoom = (viewW: number, viewH: number): number => stageFrame(viewW, viewH).zoom;

/** In portrait the 3D bench keeps the top of the screen: the bottom part is the thumb zone, left to the DOM controls (Run, X-ray, Helper, Finish). */
export const PORTRAIT_BENCH_BAND = 0.76;
/** The strip at the very top that the DOM timer bar covers in portrait, as a fraction of the window height. */
const PORTRAIT_TOP = 0.07;

/** The window minus what the DOM covers while the bench is played: portrait keeps the bench in the top `PORTRAIT_BENCH_BAND` of the height, landscape the preview's own margins. */
export function benchInsets(viewW: number, viewH: number): Insets {
  if (viewH <= viewW) return PREVIEW_INSETS;
  return { top: Math.round(viewH * PORTRAIT_TOP), right: 0, bottom: Math.round(viewH * (1 - PORTRAIT_BENCH_BAND)), left: 0 };
}

/**
 * A phone held upright turns the stage a quarter about its vertical (`stage.rotation.y = PORTRAIT_YAW`), so the bench's long side runs away from the player: the parts tray
 * is nearest, below the machine, the winding key is farthest, and a tall machine stands up the screen instead of lying on its side. Landscape keeps the authored view.
 */
export const PORTRAIT_YAW = Math.PI / 2;
/** Whether a window of this shape plays the bench turned. */
export const benchPortrait = (viewW: number, viewH: number): boolean => viewH > viewW;

/**
 * What a race needs of the workbench on a phone held upright, as two boxes (one tall box over the whole width would make the frame fit the air above the tray): the parts
 * tray, low and wide, and the machine with its winding key out to x = +11.5 cm and its lid or its tower as tall as `machine` says. The blueprint sheet and the run sign
 * beyond them are hidden (the page's own controls carry Run, X-ray, Helper and Finish, and the letter button the blueprint).
 */
export function portraitBoxes(machine?: string): readonly StageBox[] {
  return [
    { min: [-0.225, 0, 0.185], max: [-0.085, 0.05, 0.365] },
    { min: [-0.07, 0, 0.17], max: [0.07, MACHINE_TOP_M[machine ?? ''] ?? DEFAULT_TOP_M, 0.35] },
    { min: [0.07, 0, 0.2], max: [0.115, 0.08, 0.33] }, // the winding key, out beyond the case and low
  ];
}
/** How tall each machine stands on the bench with its parts seated (the Music Box's with its lid up), metres, measured in a race; the Well and the Belfry are towers. */
export const MACHINE_TOP_M: Readonly<Record<string, number>> = { music_box: 0.19, windmill: 0.08, carousel: 0.08, clock_tower: 0.11, well: 0.27, belfry: 0.34 };
const DEFAULT_TOP_M = 0.19;

/** Where a camera at `pitchDeg` above the level of the table, `distance` metres from `target` and on the player's side (+z) of it, stands. */
const above = (target: V3, pitchDeg: number, distance: number): CameraPose => {
  const r = (pitchDeg * Math.PI) / 180;
  const round = (n: number): number => Math.round(n * 1e4) / 1e4;
  return { position: [target[0], round(target[1] + distance * Math.sin(r)), round(target[2] + distance * Math.cos(r))], lookAt: target, fovDeg: 45 };
};
/** The middle of the tray and the machine once the stage is turned: stage-local (-0.05, 0.08, 0.265) is the world point (0.265, 0.68, -0.9). */
const PORTRAIT_TARGET: V3 = [0.265, 0.68, -0.9];

/**
 * The phone's camera: in front of the turned stage and well above it, looking at the middle of the tray and the machine. Where the preview camera looks across the bench
 * from the player's eye at 33 degrees, this one looks down at 62: the mechanism and the tray are seen from nearly above, at their true proportions. The Well and the
 * Belfry are towers and get 55, which keeps their height on screen.
 */
export const PORTRAIT_CAMERA: CameraPose = above(PORTRAIT_TARGET, 62, 0.9);
const TOWER_CAMERA: CameraPose = above(PORTRAIT_TARGET, 55, 0.9);

/** How a phone held upright sees the race bench for `machine`: the stage turned a quarter, and the camera that suits the machine's height. */
export const portraitView = (machine?: string): FramingView => ({ camera: (MACHINE_TOP_M[machine ?? ''] ?? DEFAULT_TOP_M) > 0.24 ? TOWER_CAMERA : PORTRAIT_CAMERA, yaw: PORTRAIT_YAW });

/** How a window of this shape sees the race bench: the phone's view when it is held upright, else the authored preview. */
export const benchView = (viewW: number, viewH: number, machine?: string): FramingView => (benchPortrait(viewW, viewH) ? portraitView(machine) : PREVIEW_VIEW);

/**
 * The race bench's camera framing: the workbench (or `box`) as large as fits, centred in the part of the window `benchInsets` leaves. On a phone held upright that is
 * the top 76%, with the stage turned and the tray and machine (`portraitBoxes`, for `machine`) filling it; the town is not shown in a race.
 */
export function benchFrame(viewW: number, viewH: number, box?: StageBox, machine?: string): StageFrame {
  const portrait = benchPortrait(viewW, viewH);
  return frameBoxes(viewW, viewH, box ? [box] : portrait ? portraitBoxes(machine) : [BENCH_BOX], benchInsets(viewW, viewH), MAX_ZOOM, MARGIN, benchView(viewW, viewH, machine));
}
