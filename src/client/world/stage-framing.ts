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
/** The rolled bench's boxes already carry their own air (the tray's rim, the felt round the machine), so it fills more of the free window. */
const PORTRAIT_MARGIN = 0.985;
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

/** In portrait the 3D bench keeps the top of the screen: the bottom part is the thumb zone, left to the DOM controls (Run, X-ray, Helper, Finish, and the wind pill above them). */
export const PORTRAIT_BENCH_BAND = 0.79;
/** The strip at the very top that the DOM timer bar covers in portrait, as a fraction of the window height. */
const PORTRAIT_TOP = 0.07;
/** The bench starts below the hint slip, which lies over the page under the timer bar (two lines at most): the machine's top is never under the words. */
export const PORTRAIT_HINT_BAND = 0.175;

/** The window minus what the DOM covers while the bench is played: portrait keeps the bench between the hint slip (`PORTRAIT_HINT_BAND`) and the thumb zone (`PORTRAIT_BENCH_BAND`), landscape the preview's own margins. */
export function benchInsets(viewW: number, viewH: number): Insets {
  if (viewH <= viewW) return PREVIEW_INSETS;
  return { top: Math.round(viewH * PORTRAIT_HINT_BAND), right: 0, bottom: Math.round(viewH * (1 - PORTRAIT_BENCH_BAND)), left: 0 };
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
 * tray, low and wide, and the machine on its own measured footprint (`MACHINE_FOOTPRINT`) with its winding key, its lid or its tower as tall as `machine` says. The blueprint
 * sheet and the run sign beyond them are hidden (the page's own controls carry Run, X-ray, Helper and Finish, and the letter button the blueprint).
 */
export function portraitBoxes(machine?: string): readonly StageBox[] {
  const f = MACHINE_FOOTPRINT[machine ?? ''] ?? MACHINE_FOOTPRINT[DEFAULT_MACHINE];
  const boxes: StageBox[] = [
    { min: [-0.225, 0, 0.185], max: [-0.085, 0.05, 0.365] },
    { min: [f.x[0], 0, f.z[0]], max: [f.x[1], MACHINE_TOP_M[machine ?? ''] ?? MACHINE_TOP_M[DEFAULT_MACHINE], f.z[1]] },
  ];
  if (f.key) boxes.push({ min: [f.key.x[0], 0, f.key.z[0]], max: [f.key.x[1], f.key.top, f.key.z[1]] });
  return boxes;
}
/** How tall each machine stands on the bench with its parts seated (the Music Box's with its lid up), metres, measured in a race; the Well and the Belfry are towers. */
export const MACHINE_TOP_M: Readonly<Record<string, number>> = { music_box: 0.19, windmill: 0.08, carousel: 0.08, clock_tower: 0.11, well: 0.27, belfry: 0.34, winch: 0.2, lighthouse: 0.34 };
/**
 * Where each machine stands on the bench, stage-local metres, with its key and its lid: the bounding boxes of the machine's meshes seated in a race, plus a centimetre of air.
 * x runs away from the player on a turned bench (the tray is at x < -0.085); z runs along the tray, to the right of the picture. A tower (the Well, the Belfry) is a third of
 * the width of a mill, which is why the old shared 14 x 18 cm box left a tower with its tray and no room to grow.
 */
export const MACHINE_FOOTPRINT: Readonly<
  Record<string, { readonly x: readonly [number, number]; readonly z: readonly [number, number]; readonly key?: { readonly x: readonly [number, number]; readonly z: readonly [number, number]; readonly top: number } }>
> = {
  // The Music Box's winding key stands out beyond its case, low: it gets a box of its own so the lid's height is not taken that far back.
  music_box: { x: [-0.08, 0.07], z: [0.176, 0.332], key: { x: [0.07, 0.117], z: [0.2, 0.33], top: 0.08 } },
  windmill: { x: [-0.057, 0.062], z: [0.198, 0.352] },
  carousel: { x: [-0.075, 0.08], z: [0.198, 0.352] },
  clock_tower: { x: [-0.057, 0.062], z: [0.215, 0.335] },
  well: { x: [-0.043, 0.048], z: [0.224, 0.338] },
  belfry: { x: [-0.048, 0.053], z: [0.221, 0.335] },
  // Saltwind's two: the housing's box (plinth 17 x 10 cm for the Winch, 15 x 10.5 cm for the Lighthouse) at the bench's build point (x 0.0025, z 0.275), plus a centimetre of air
  winch: { x: [-0.0925, 0.0975], z: [0.215, 0.335] },
  lighthouse: { x: [-0.0825, 0.0875], z: [0.22, 0.345] },
};
const DEFAULT_MACHINE = 'music_box';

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
export const portraitView = (machine?: string): FramingView => ({ camera: (MACHINE_TOP_M[machine ?? ''] ?? MACHINE_TOP_M[DEFAULT_MACHINE]) > 0.24 ? TOWER_CAMERA : PORTRAIT_CAMERA, yaw: PORTRAIT_YAW });

/**
 * "See Tockton" on a phone held upright. The stage stays unturned, as on a desktop, so the houses stand upright along the back of the street, and the camera is in front of
 * them and above (about the preview's 33 degrees: the houses stand tall, and the velvet in front of the street stays thin). A whole 60 cm street would be a thin strip across a portrait window, so
 * the frame is a crop of it: `TOWN_CROP_M` wide, centred towards today's district (`townCrop`) and always holding the square in the middle of the street.
 */
const TOWN_PITCH_DEG = 34;
/** The width of the street a phone shows, metres: about three houses and the square. */
export const TOWN_CROP_M = 0.32;
/** How far the crop may lean towards a district, as a fraction of the district's distance from the square, and the furthest its centre goes (the street ends at 30 cm). */
const TOWN_LEAN = 0.6;
const TOWN_LEAN_MAX_M = 0.14;
/** The part of the street a phone shows, for the district at `focusX` (stage-local metres along the street, 0 for the square). */
export function townCrop(focusX = 0): StageBox {
  const cx = townCentre(focusX);
  return { min: [cx - TOWN_CROP_M / 2, 0, TOWN_BOX.min[2]], max: [cx + TOWN_CROP_M / 2, 0.22, TOWN_BOX.max[2]] };
}
const townCentre = (focusX: number): number => Math.max(-TOWN_LEAN_MAX_M, Math.min(TOWN_LEAN_MAX_M, focusX * TOWN_LEAN));
/** The window minus what the page's own card covers while the town shows: the timer strip, and the bar with the way back at the bottom. */
export function townInsets(viewW: number, viewH: number): Insets {
  if (viewH <= viewW) return PREVIEW_INSETS;
  return { top: Math.round(viewH * PORTRAIT_TOP), right: 0, bottom: Math.round(viewH * 0.24), left: 0 };
}
/** How a window of this shape sees the town: the preview camera on a wide window (the whole street), on a phone a camera in front of the crop, so its houses face the lens and none lean. */
export const townView = (viewW: number, viewH: number, focusX = 0): FramingView =>
  benchPortrait(viewW, viewH) ? { camera: above([townCentre(focusX), 0.65, -0.95], TOWN_PITCH_DEG, 0.9), yaw: 0 } : PREVIEW_VIEW;
/** The town's framing: the whole street on a wide window, the crop round `focusX` on a phone. */
export function townFrame(viewW: number, viewH: number, focusX = 0): StageFrame {
  const portrait = benchPortrait(viewW, viewH);
  return frameBoxes(viewW, viewH, [portrait ? townCrop(focusX) : TOWN_BOX], townInsets(viewW, viewH), MAX_ZOOM, MARGIN, townView(viewW, viewH, focusX));
}

/** How a window of this shape sees the race bench: the phone's view when it is held upright, else the authored preview. */
export const benchView = (viewW: number, viewH: number, machine?: string): FramingView => (benchPortrait(viewW, viewH) ? portraitView(machine) : PREVIEW_VIEW);

/** The workbench on a wide window, as tall as the machine on it (the Well's and the Belfry's towers stand well above the run sign the box was drawn for). */
const landscapeBox = (machine?: string): StageBox => ({ min: BENCH_BOX.min, max: [BENCH_BOX.max[0], Math.max(BENCH_BOX.max[1], (MACHINE_TOP_M[machine ?? ''] ?? 0) + 0.01), BENCH_BOX.max[2]] });

/**
 * The race bench's camera framing: the workbench (or `box`) as large as fits, centred in the part of the window `benchInsets` leaves. On a phone held upright that is
 * the band between the hint slip and the thumb zone, with the stage turned and the tray and machine (`portraitBoxes`, for `machine`) filling it; the town is not shown in a race.
 */
export function benchFrame(viewW: number, viewH: number, box?: StageBox, machine?: string): StageFrame {
  const portrait = benchPortrait(viewW, viewH);
  return frameBoxes(viewW, viewH, box ? [box] : portrait ? portraitBoxes(machine) : [landscapeBox(machine)], benchInsets(viewW, viewH), MAX_ZOOM, portrait ? PORTRAIT_MARGIN : MARGIN, benchView(viewW, viewH, machine));
}
