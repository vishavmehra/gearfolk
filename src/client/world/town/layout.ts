/**
 * Tockton's layout (TOCKTON_DIMENSIONS §3.3, option A), in metres and town space at scale 1: origin at the town centre on the
 * surface, +X to the player's right, +Z towards the player, +Y up. The town group applies the town scale on top. Pure data and
 * small functions: no three, no IWSDK, so the tests and the wake shader's generated constants share one source.
 */
import { MACHINE_PLOT, PLOT_IDS, TOCKTON_MACHINE_IDS, type MachineId, type PlotId } from '../../../shared/game/content';

/** Top of the plot pads and of the street paving (town_ground.glb: pads 0.60 cm, street 0.46 cm). */
export const PAD_TOP_M = 0.006;
export const STREET_TOP_M = 0.0046;

export interface PlotLayout {
  readonly id: PlotId;
  /** Name of the `SOCKET_` empty in town_ground.glb that takes the machine, without the prefix. */
  readonly socket: string;
  /** Pad centre, also the socket position (the machine base origin lands here). */
  readonly x: number;
  readonly z: number;
  readonly halfW: number;
  readonly halfD: number;
}

export const PLOTS: Readonly<Record<PlotId, PlotLayout>> = {
  plot_clock_tower: { id: 'plot_clock_tower', socket: 'PlotClockTower', x: -0.2425, z: 0.0825, halfW: 0.0525, halfD: 0.0525 },
  plot_music_box: { id: 'plot_music_box', socket: 'PlotMusicBox', x: -0.11, z: 0.08, halfW: 0.07, halfD: 0.055 },
  plot_carousel: { id: 'plot_carousel', socket: 'PlotCarousel', x: 0.11, z: 0.065, halfW: 0.07, halfD: 0.07 },
  // MACHINE_SLOT_MAPPINGS §8 (Q5): the Windmill pad is 10.5 x 14.06 cm, centred at z 0.0647, as town_ground.glb now has it.
  plot_windmill: { id: 'plot_windmill', socket: 'PlotWindmill', x: 0.2425, z: 0.0647, halfW: 0.0525, halfD: 0.0703 },
  // ADR-048, WELL_FOUNTAIN_BLUEPRINT §9.1 and BELFRY_BLUEPRINT §9.1: side by side in the right dressing zone's front half, behind the
  // Windmill, the Well at the aisle end (pad 6.8 x 6.0 cm) and the Belfry beside it (8.0 x 6.0 cm), 0.5 cm apart.
  plot_well: { id: 'plot_well', socket: 'PlotWell', x: 0.177, z: -0.046, halfW: 0.034, halfD: 0.03 },
  plot_belfry: { id: 'plot_belfry', socket: 'PlotBelfry', x: 0.256, z: -0.046, halfW: 0.04, halfD: 0.03 },
};

/**
 * How near a held machine must come to its plot socket to settle onto it, metres (INTERACTION_SPEC §8 asks 4 cm, 7 cm with Easy Snap). The
 * Well and the Belfry stand 64.8 and 67.1 cm from the chest on the stand, beyond the 60 cm reach of INTERACTION_SPEC §3, so the owner gave
 * these two plots alone a larger drop zone (ADR-048, 2026-11-14): 9 cm, 11 cm with Easy Snap. Only a machine's own plot takes it, and the
 * two pads are 7.9 cm apart, so the wider radius cannot capture the wrong machine. The other plots keep the global radii.
 */
export const PLOT_CAPTURE_M: Readonly<Partial<Record<PlotId, { readonly radius: number; readonly easyRadius: number }>>> = {
  plot_well: { radius: 0.09, easyRadius: 0.11 },
  plot_belfry: { radius: 0.09, easyRadius: 0.11 },
};

/** Where each building group's origin (floor-contact centre) stands. */
export const BAKERY_AT = { x: 0.07, z: -0.0925 } as const;
export const THEATRE_AT = { x: -0.1, z: -0.0725 } as const;
/** Mira's feet: in the aisle beside the Music Box plot (TOCKTON_DIMENSIONS §7), on the street paving, facing +Z. */
export const MIRA_AT = { x: 0.012, y: STREET_TOP_M, z: 0.11 } as const;
export const BAKER_SOCKET = 'SOCKET_Baker';

/**
 * What a ripple can wake. Every frozen volume of the town (SCENERY_BOXES) carries one group bit, every ripple source a mask of
 * the groups it may wake (see WAKE_SOURCES), so what a plot wakes beyond its own pad is data, not shader code: a circle on the
 * plan would otherwise wake half of the Bakery when the Clock Tower wakes.
 */
export const WAKE_GROUP = {
  street: 1,
  padMusicBox: 2,
  padCarousel: 4,
  padWindmill: 8,
  padClockTower: 16,
  bakery: 32,
  theatre: 64,
  mira: 128,
  padWell: 256,
  padBelfry: 512,
} as const;

/** The group a plot wakes besides the street: its own pad. Dressing (houses, props, lamps) names one of these as "wakes with" (dressing-table.ts). */
export const PLOT_WAKE_GROUP: Readonly<Record<PlotId, number>> = {
  plot_music_box: WAKE_GROUP.padMusicBox,
  plot_carousel: WAKE_GROUP.padCarousel,
  plot_windmill: WAKE_GROUP.padWindmill,
  plot_clock_tower: WAKE_GROUP.padClockTower,
  plot_well: WAKE_GROUP.padWell,
  plot_belfry: WAKE_GROUP.padBelfry,
};

/**
 * A ripple source: the wake spreads from (x, z) up to `radius` when `plot` is woken, and only through the groups in `wakes`.
 * The Windmill wakes the Bakery and Otto, the Clock Tower the theatre, the Music Box Mira (PRODUCT_SPEC §6, TOCKTON_DIMENSIONS
 * §3.4). tests/town/layout.test.ts holds the distances: every plot's targets lie within its radius, and with all four plots
 * awake nothing is left frozen.
 */
export interface WakeSource {
  readonly plot: PlotId;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly wakes: number;
}

const sourceAt = (plot: PlotId, radius: number, wakes: number): WakeSource => ({ plot, x: PLOTS[plot].x, z: PLOTS[plot].z, radius, wakes });

/** Every source sits at its pad centre (`PLOTS`), so a pad moved in town_ground.glb moves its ripple with it. */
export const WAKE_SOURCES: readonly WakeSource[] = [
  sourceAt('plot_music_box', 0.18, WAKE_GROUP.street | WAKE_GROUP.padMusicBox | WAKE_GROUP.mira),
  sourceAt('plot_carousel', 0.16, WAKE_GROUP.street | WAKE_GROUP.padCarousel),
  sourceAt('plot_windmill', 0.36, WAKE_GROUP.street | WAKE_GROUP.padWindmill | WAKE_GROUP.bakery),
  sourceAt('plot_clock_tower', 0.34, WAKE_GROUP.street | WAKE_GROUP.padClockTower | WAKE_GROUP.theatre),
  // The Well and the Belfry wake the street and their own pad; the dressing beside them names them in its rows (dressing-table.ts).
  sourceAt('plot_well', 0.14, WAKE_GROUP.street | WAKE_GROUP.padWell),
  sourceAt('plot_belfry', 0.16, WAKE_GROUP.street | WAKE_GROUP.padBelfry),
];
/** Fixed size of the shader's uniform array; unused slots stay frozen. */
export const MAX_WAKE_SOURCES = 6;

/**
 * Volumes of the frozen scenery in town space. A fragment inside one is scenery and frozen until a ripple that wakes its group
 * has reached it; everything else sharing the same library materials (machines, workbench, trunk, hands) is untouched.
 * Machines stand on the pads, above `PAD_TOP_M`, so they never fall inside the ground boxes.
 */
export interface Box {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly group: number;
}
const EPS = 1e-5;
const padBox = (p: PlotLayout, group: number): Box => ({
  min: [p.x - p.halfW, -0.01, p.z - p.halfD],
  max: [p.x + p.halfW, PAD_TOP_M + EPS, p.z + p.halfD],
  group,
});
export const SCENERY_BOXES: readonly Box[] = [
  { min: [-0.3, -0.01, -0.15], max: [0.3, STREET_TOP_M + EPS, 0.15], group: WAKE_GROUP.street }, // street paving and slab
  padBox(PLOTS.plot_music_box, WAKE_GROUP.padMusicBox),
  padBox(PLOTS.plot_carousel, WAKE_GROUP.padCarousel),
  padBox(PLOTS.plot_windmill, WAKE_GROUP.padWindmill),
  padBox(PLOTS.plot_clock_tower, WAKE_GROUP.padClockTower),
  padBox(PLOTS.plot_well, WAKE_GROUP.padWell),
  padBox(PLOTS.plot_belfry, WAKE_GROUP.padBelfry),
  { min: [BAKERY_AT.x - 0.065, -0.01, BAKERY_AT.z - 0.0478], max: [BAKERY_AT.x + 0.065, 0.2, BAKERY_AT.z + 0.0478], group: WAKE_GROUP.bakery }, // Otto inside it
  { min: [THEATRE_AT.x - 0.1, -0.01, THEATRE_AT.z - 0.0275], max: [THEATRE_AT.x + 0.1, 0.19, THEATRE_AT.z + 0.0275], group: WAKE_GROUP.theatre },
  { min: [MIRA_AT.x - 0.0075, STREET_TOP_M - 0.0005, MIRA_AT.z - 0.0055], max: [MIRA_AT.x + 0.0075, 0.037, MIRA_AT.z + 0.0055], group: WAKE_GROUP.mira },
];
export const MAX_SCENERY_BOXES = 10;

/**
 * The dressing's wake groups come from a small grid texture instead of boxes (there can be dozens of pieces and the lead moves
 * them in data): sixteen bits per cell holding the `WAKE_GROUP` bits of the pieces standing on it, rasterised from `DRESSING`
 * (dressing-table.ts) into two bytes. Cells are 5 mm over the whole 60 x 30 cm ground. Only fragments above the paving read it.
 * The dressing uses no scenery box and no wake source; the two new plots took the last two of each (6 sources, 10 boxes, both full now).
 * Their pad groups (256 and 512) fit the grid, so a piece wakes with them by naming them in its row.
 */
export const DRESS_GRID = { x0: -0.3, z0: -0.15, cell: 0.005, w: 120, h: 60 } as const;
/** Houses, props and lamp posts stand this high (town space): just above the street box, so a piece never shares the paving's wake group. */
export const DRESS_Y_M = STREET_TOP_M + 0.0001;
/** The dressing grid is read above this height: the street box ends here, and nothing of the dressing's wake belongs to the paving. */
export const DRESS_READ_Y_M = STREET_TOP_M + EPS;

/** `SOCKET_PlotMusicBox` -> `plot_music_box`; null for any other name. */
export function plotIdFromSocketName(name: string): PlotId | null {
  if (!name.startsWith('Plot')) return null;
  const id = `plot_${name.slice(4).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()}`;
  return (PLOT_IDS as readonly string[]).includes(id) ? (id as PlotId) : null;
}

/** The machine whose own plot this is (TOCKTON_DIMENSIONS §3.4: only a machine's own plot accepts it). */
export function machineOfPlot(plot: PlotId): MachineId {
  return TOCKTON_MACHINE_IDS.find((m) => MACHINE_PLOT[m] === plot) as MachineId;
}

/** The part id a machine's root carries in `SnapPart.partId`, matching the `accepts` list of its plot socket in town_ground.glb. */
export const MACHINE_SNAP_PART: Readonly<Record<MachineId, string>> = {
  music_box: 'music_box_case',
  carousel: 'carousel_base',
  windmill: 'windmill_base',
  clock_tower: 'clock_tower_base',
  well: 'well_base',
  belfry: 'belfry_base',
  winch: 'winch_base',
  lighthouse: 'lighthouse_base',
};
