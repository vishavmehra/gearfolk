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

/**
 * In portrait the 3D bench keeps the top of the screen: the bottom is the thumb zone, left to the DOM controls (Run, X-ray, Helper, Finish, and the wind dial above them).
 * These are CSS pixels from the bottom of the window, the controls being a fixed size. The dock (the four medallions and their captions) takes the last 120 (its top is at 116);
 * a machine whose key is wound by hand (`WOUND_BY_HAND`) also shows the dial over it, once the key has been turned, whose top is 184 from the bottom. The tray's front wall,
 * which is only wood, may lie 40 under that dial, so the tray stops at 144: its parts, a wall's height above, stay clear of it.
 */
export const PORTRAIT_DOCK_PX = 120;
export const PORTRAIT_DIAL_PX = 144;
/** The machines the winding dial is for (hud.ts shows it only when the key is wound by hand): the tray stops above it. The others may use the room it would take. */
export const WOUND_BY_HAND: ReadonlySet<string> = new Set(['music_box', 'well', 'belfry', 'winch', 'lighthouse']);
/** The strip at the very top that the DOM timer bar covers in portrait, as a fraction of the window height. */
const PORTRAIT_TOP = 0.07;
/** The bench starts below the hint slip, which lies over the page under the timer bar (two lines at most): the machine's top is never under the words. */
export const PORTRAIT_HINT_BAND = 0.175;

/** The window minus what the DOM covers while the bench is played: portrait keeps the bench between the hint slip (`PORTRAIT_HINT_BAND`) and the controls, landscape the preview's own margins. */
export function benchInsets(viewW: number, viewH: number, machine?: string): Insets {
  if (viewH <= viewW) return PREVIEW_INSETS;
  return { top: Math.round(viewH * PORTRAIT_HINT_BAND), right: 0, bottom: WOUND_BY_HAND.has(machine ?? '') ? PORTRAIT_DIAL_PX : PORTRAIT_DOCK_PX, left: 0 };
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
export function portraitBoxes(machine?: string, grand = false): readonly StageBox[] {
  const f = MACHINE_FOOTPRINT[machine ?? ''] ?? MACHINE_FOOTPRINT[DEFAULT_MACHINE];
  const reach = grand ? TRAY_REACH_GRAND : TRAY_REACH[machine ?? ''] ?? TRAY_REACH_FULL;
  const boxes: StageBox[] = [
    { min: [TRAY_X_M[0], 0, reach[0]], max: [TRAY_X_M[1], 0.07, reach[1]] },
    { min: [f.x[0], 0, f.z[0]], max: [f.x[1], MACHINE_TOP_M[machine ?? ''] ?? MACHINE_TOP_M[DEFAULT_MACHINE], f.z[1]] },
  ];
  if (f.key) boxes.push({ min: [f.key.x[0], 0, f.key.z[0]], max: [f.key.x[1], f.key.top, f.key.z[1]] });
  return boxes;
}
/** The parts tray (parts_tray.glb, its rim and the loose parts that overhang it), stage-local metres: across it (x) and along it (z), which is the window's width on a turned bench. */
const TRAY_X_M: readonly [number, number] = [-0.218, -0.093];
const TRAY_REACH_FULL: readonly [number, number] = [0.163, 0.38];
/**
 * The part of the tray along its length that a phone has to show. The tray is 21 cm wide and the Clock Tower only 9.5 cm, so framing the whole tray leaves the tower under
 * 45% of the width. Its five loose parts lie in the left three quarters of the tray (z 0.179 to 0.327), so the frame stops 2 mm past them and the empty end of the tray runs
 * off the right edge of the window: every part is on the screen and the tower grows to more than half of the width. The Music Box's four loose parts lie in the first half of the tray (to z 0.287), and the mills (13 cm wide, parts to 0.327) lose only the last
 * centimetre of the tray's rim: both stay clear of the 55% line.
 */
const TRAY_REACH: Readonly<Record<string, readonly [number, number]>> = {
  clock_tower: [0.177, 0.332],
  music_box: [0.17, 0.34],
  windmill: [0.163, 0.372],
  carousel: [0.163, 0.372],
  // Saltwind's two: the loose parts of every day's tray (gears to 0.322 + their radius, the spare spring at 0.354) lie between 0.185 and 0.37
  winch: [0.178, 0.375],
  lighthouse: [0.178, 0.375],
};
/**
 * The Sunday Grand Build lays all twelve of the Music Box's parts in the tray, which a daily never does, and its second bracket lies in the compartment at the far end (z 0.37):
 * with the daily's frame it stood at 405 px on a 390 px window, out of reach. The window is bound by its height, so the tray reach can be wider at no cost in zoom: shifted 2 cm
 * along the tray it keeps all twelve parts on the screen at 390x844 (the 16-tooth gear 10 px in from the left edge, the bracket 6 px in from the right).
 */
const TRAY_REACH_GRAND: readonly [number, number] = [0.188, 0.37];
/** How tall each machine stands on the bench with its parts seated (the Music Box's with its lid up), metres, measured in a race; the Well and the Belfry are towers. */
export const MACHINE_TOP_M: Readonly<Record<string, number>> = { music_box: 0.19, windmill: 0.08, carousel: 0.085, clock_tower: 0.11, well: 0.263, belfry: 0.34, winch: 0.2, lighthouse: 0.34 };
/**
 * Where each machine stands on the bench, stage-local metres, with its key and its lid: the bounding boxes of the machine's meshes seated in a race, plus a centimetre of air.
 * x runs away from the player on a turned bench (the tray is at x < -0.085); z runs along the tray, to the right of the picture. A tower (the Well, the Belfry) is a third of
 * the width of a mill, which is why the old shared 14 x 18 cm box left a tower with its tray and no room to grow.
 */
export const MACHINE_FOOTPRINT: Readonly<
  Record<string, { readonly x: readonly [number, number]; readonly z: readonly [number, number]; readonly key?: { readonly x: readonly [number, number]; readonly z: readonly [number, number]; readonly top: number } }>
> = {
  // The Music Box's winding key stands out beyond its case, low: it gets a box of its own so the lid's height is not taken that far back.
  music_box: { x: [-0.07, 0.065], z: [0.188, 0.327], key: { x: [0.065, 0.105], z: [0.2, 0.327], top: 0.08 } },
  windmill: { x: [-0.051, 0.056], z: [0.204, 0.346] },
  carousel: { x: [-0.068, 0.073], z: [0.204, 0.346] },
  clock_tower: { x: [-0.051, 0.056], z: [0.222, 0.329] },
  well: { x: [-0.035, 0.04], z: [0.243, 0.326] },
  belfry: { x: [-0.042, 0.047], z: [0.24, 0.323] },
  // Saltwind's two: the housing's box (plinth 17 x 10 cm for the Winch, 15 x 10.5 cm for the Lighthouse) at the bench's build point (x 0.0025, z 0.275), plus a couple of
  // millimetres of air: the tray is 21 cm long and these two are 10 cm across, so a whole centimetre each side would cost the machine a tenth of its width on a phone
  winch: { x: [-0.085, 0.09], z: [0.223, 0.327] },
  lighthouse: { x: [-0.0775, 0.0825], z: [0.2175, 0.3325] },
};
const DEFAULT_MACHINE = 'music_box';

/** Where a camera at `pitchDeg` above the level of the table, `distance` metres from `target` and on the player's side (+z) of it, stands. */
const above = (target: V3, pitchDeg: number, distance: number, fovDeg = 45): CameraPose => {
  const r = (pitchDeg * Math.PI) / 180;
  const round = (n: number): number => Math.round(n * 1e4) / 1e4;
  return { position: [target[0], round(target[1] + distance * Math.sin(r)), round(target[2] + distance * Math.cos(r))], lookAt: target, fovDeg };
};
/** The middle of the tray and the machine, stage-local; once the stage is turned a quarter it is the world point (0.265, 0.68, -0.9), and the camera looks at wherever the stage's turn puts it. */
const BENCH_CENTRE: V3 = [-0.05, 0.08, 0.265];
const benchTarget = (yaw: number): V3 => {
  const round = (n: number): number => Math.round(n * 1e4) / 1e4;
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return [round(STAGE_ORIGIN[0] + BENCH_CENTRE[0] * cos + BENCH_CENTRE[2] * sin), round(STAGE_ORIGIN[1] + BENCH_CENTRE[1]), round(STAGE_ORIGIN[2] - BENCH_CENTRE[0] * sin + BENCH_CENTRE[2] * cos)];
};

/**
 * The phone's camera: in front of the turned stage and well above it, looking at the middle of the tray and the machine through a long lens (2.5 m away, 18 degrees across
 * the height). A close wide lens makes the near tray swell and the machine behind it shrink: the Well and the Belfry stood at a fifth of the window's width. The long lens
 * keeps their true proportions, so the machine is as large as the tray and the window's height allow.
 */
const PHONE_LENS = { distance: 2.5, fovDeg: 18 } as const;
/**
 * How high the phone's camera stands over the table, degrees (90 is straight down), for each machine. The tray lies in front of the machine and the window is tall, so what
 * limits a machine's size is the height of the two together: a lower camera spends less of it on the table's depth and more on the machine. The authored landscape view is 33,
 * which shows every machine's sockets, so the Music Box and the Clock Tower stay within a few degrees of it; the Well and the Belfry go lower, 26, because they are tall and their sockets are on the
 * front of the tower; the mills lie flat and fill the width, so 40 shows them well. Saltwind's two stand with their gears on a panel (the Winch) or inside an open housing (the Lighthouse) that
 * face the player: from high above, the Lighthouse's roof hides its works, so both go low, 30, like the authored view.
 */
export const PHONE_PITCH_DEG: Readonly<Record<string, number>> = { well: 26, belfry: 26, music_box: 29, clock_tower: 31, windmill: 40, carousel: 40, winch: 30, lighthouse: 30 };
const PHONE_PITCH_DEFAULT_DEG = 62;
/**
 * How far the stage is turned on a phone, degrees, for the machines that are not seen from the side (the others take the quarter turn, `PORTRAIT_YAW`). The quarter turn lines the tray
 * up below the machine, but it shows a machine its flank. The Winch's gears turn on a panel that faces the player, so at a quarter turn the panel is edge-on and its gears are a stack of
 * discs; at 65 the panel shows 40% of its width, enough to read the teeth, and the Winch still fills 55% of the window's width with the tray at its lower left. The Lighthouse's works sit
 * behind an open front: at 20 that front is almost square on to the lens, the tray lies at its side, and the tower, which is what fills the height, stands over 40% of the window.
 */
export const PHONE_YAW_DEG: Readonly<Record<string, number>> = { winch: 65, lighthouse: 20 };
const yawOf = (machine?: string): number => {
  const deg = PHONE_YAW_DEG[machine ?? ''];
  return deg === undefined ? PORTRAIT_YAW : (deg * Math.PI) / 180;
};
const phoneCamera = (pitchDeg: number, yaw: number): CameraPose => above(benchTarget(yaw), pitchDeg, PHONE_LENS.distance, PHONE_LENS.fovDeg);
export const PORTRAIT_CAMERA: CameraPose = phoneCamera(PHONE_PITCH_DEFAULT_DEG, PORTRAIT_YAW);
const PHONE_CAMERAS: Readonly<Record<string, CameraPose>> = Object.fromEntries(Object.entries(PHONE_PITCH_DEG).map(([machine, pitch]) => [machine, phoneCamera(pitch, yawOf(machine))]));

/** How a phone held upright sees the race bench for `machine`: the stage turned (a quarter, or the machine's own turn), and the camera that suits the machine. */
export const portraitView = (machine?: string): FramingView => ({ camera: PHONE_CAMERAS[machine ?? ''] ?? PORTRAIT_CAMERA, yaw: yawOf(machine) });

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
export function benchFrame(viewW: number, viewH: number, box?: StageBox, machine?: string, grand = false): StageFrame {
  const portrait = benchPortrait(viewW, viewH);
  return frameBoxes(viewW, viewH, box ? [box] : portrait ? portraitBoxes(machine, grand) : [landscapeBox(machine)], benchInsets(viewW, viewH, machine), MAX_ZOOM, portrait ? PORTRAIT_MARGIN : MARGIN, benchView(viewW, viewH, machine));
}
