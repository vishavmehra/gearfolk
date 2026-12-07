/**
 * Saltwind's town view (P2 "more towns"): a harbour town on the same 60 x 30 cm board and in the same frame as Tockton, so the wake ripple, the frozen and
 * awake looks, the lamp lights and the night all come from the one shader and runtime (wake-shader.ts, runtime.ts). What differs is the scenery:
 *
 *  - the ground is built here from primitives in the shared library materials (no ground GLB): a stone quay along the back, a teal water plane in front,
 *    a timber pier with the lighthouse at its end, and a stone jetty with cargo for the winches;
 *  - the houses are the same four of town_houses.glb, rearranged along the back; the Bakery and the theatre facade stand in as warehouses where they
 *    always stood (their frozen volumes are fixed in layout.ts); the lamps, benches, fences and planters are the existing props, along the quay edge;
 *  - Saltwind's two districts take the wake slots of the Clock Tower (left: the Lantern Pier) and the Windmill (right: the Winch Quay), so each machine's
 *    ripple wakes the half of the town it belongs to (`SALTWIND_SLOTS` in shared/content/towns.ts). The Bakery's chimney and Otto stay with Tockton.
 *
 * The lighthouse is a group of primitives named `Lighthouse` (`buildLighthouse`): when the Lighthouse machine's GLB lands, swap that one group.
 * Nothing here allocates per frame; the town is baked like Tockton's (bake.ts), one merged mesh per library material.
 */
import { BoxGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, Object3D, SphereGeometry, TorusGeometry } from '@iwsdk/core';
import type { BufferGeometry } from '@iwsdk/core';
import type { MaterialRegistry } from '../materials';
import { applyLibraryMaterials } from '../materials';
import { TOWN_NODE_ID } from '../stage';
import { buildAmbience } from './ambience';
import { buildDressing, loadDressingModels } from './dressing';
import { buildGreatClock } from './great-clock';
import type { DressingModels } from './dressing';
import { dressingGrid, stampRect } from './dressing-table';
import type { DressingItem } from './dressing-table';
import { BAKERY_AT, PAD_TOP_M, PLOT_WAKE_GROUP, STREET_TOP_M, THEATRE_AT } from './layout';
import type { ModelSource, Town, TownModel } from './scene';
import { TOWN_MODEL_PATHS } from './scene';
import type { PlotId } from '../../../shared/game/content';

const CT: PlotId = 'plot_clock_tower';
const WM: PlotId = 'plot_windmill';
const row = (id: string, node: DressingItem['node'], x: number, z: number, wakes: PlotId, yawDeg = 0): DressingItem => ({ id, node, x, z, yawDeg, wakes });

/**
 * THE TABLE of Saltwind's dressing (centimetres, town space; same meaning as `DRESSING`). The houses stand in the two free zones at the back, either side of the
 * warehouses; the quay edge is at z 7.5, so everything else stands behind it. Lamps wake with the half of the town they stand in: x < 0 the Lantern Pier, the
 * rest the Winch Quay (the first lamp of each carries the night light). At most 24 prop rows, and no piece more than five times.
 */
export const SALTWIND_DRESSING: readonly DressingItem[] = [
  // The harbour row, either side of the warehouses.
  row('house_cottage', 'TownHouse_Cottage', -25.9, -11.5, CT),
  row('house_jetty', 'TownHouse_Jetty', 17.4, -11.4, WM),
  row('house_tall', 'TownHouse_Tall', 23.4, -11.5, WM),
  row('house_corner', 'TownHouse_Corner', 27.6, -11.4, WM),

  // Lamp posts along the quay.
  row('lamp_1', 'LampPost', -14.5, 4.6, CT),
  row('lamp_2', 'LampPost', -4.0, 4.6, CT),
  row('lamp_3', 'LampPost', 7.0, 4.6, WM),
  row('lamp_4', 'LampPost', 16.5, 4.6, WM),

  // The quay's rail along the water, between the pier and the jetty.
  row('rail_1', 'TownProp_Fence', -16.0, 6.7, CT),
  row('rail_2', 'TownProp_Fence', -9.8, 6.7, CT),
  row('rail_3', 'TownProp_Fence', -3.6, 6.7, CT),
  row('rail_4', 'TownProp_Fence', 2.6, 6.7, WM),
  row('rail_5', 'TownProp_Fence', 8.8, 6.7, WM),

  // Benches facing the water, a signboard at the pier's foot, planters and shrubs by the houses.
  row('bench_left', 'TownProp_Bench', -9.0, 2.6, CT),
  row('bench_right', 'TownProp_Bench', 11.5, 2.6, WM),
  row('sign_pier', 'TownProp_Signboard', -19.4, 5.2, CT),
  row('planter_left', 'TownProp_Planter', -25.9, -5.4, CT),
  row('planter_right', 'TownProp_Planter', 21.0, -4.6, WM),
  row('shrub_left', 'TownProp_Shrub', -22.0, -5.0, CT),
  row('shrub_right', 'TownProp_Shrub', 27.0, -4.8, WM),

  // Cobble edging at the foot of the warehouses.
  row('edging_l', 'TownProp_PathEdging', -14.0, -2.4, CT),
  row('edging_c', 'TownProp_PathEdging', -3.0, -2.4, CT),
  row('edging_r', 'TownProp_PathEdging', 8.0, -2.4, WM),
];

// ---- The harbour: geometry in metres, town space --------------------------------------------------------------------------

/** The quay deck ends here; the water begins. */
export const QUAY_EDGE_Z = 0.075;
const WATER_TOP_M = 0.0016;
const BASE_BOTTOM_M = -0.02;
const DECK_BOTTOM_M = -0.012;
const HALF_W = 0.3;
const HALF_D = 0.15;

/** The pier of the Lantern Pier and the lighthouse standing at its end. */
export const PIER = { x: -0.2425, z0: QUAY_EDGE_Z, z1: 0.138, halfW: 0.0165, top: 0.0066 } as const;
export const LIGHTHOUSE_AT = { x: PIER.x, z: 0.118 } as const;
/** The stone jetty of the Winch Quay, where the winches will stand, and the cargo on it. */
export const JETTY = { x: 0.2425, z0: QUAY_EDGE_Z, z1: 0.118, halfW: 0.035, top: PAD_TOP_M } as const;

/** The two boats on the water: a sloop moored off the jetty and a dinghy by the pier. */
const SLOOP = { x: 0.158, z: 0.108 } as const;
const DINGHY = { x: -0.178, z: 0.104 } as const;

/** Rectangles of primitives that stand above the paving, which the dressing's wake grid must know (centre, half sizes, the plot that wakes them). */
export const SALTWIND_STAMPS: ReadonlyArray<{ readonly x: number; readonly z: number; readonly halfW: number; readonly halfD: number; readonly wakes: PlotId }> = [
  { x: -0.15, z: 0.0715, halfW: 0.15, halfD: 0.0055, wakes: CT }, // the timber coping and the bollards, left half
  { x: 0.15, z: 0.0715, halfW: 0.15, halfD: 0.0055, wakes: WM }, // and the right half
  { x: PIER.x, z: (PIER.z0 + PIER.z1) / 2, halfW: 0.0225, halfD: (PIER.z1 - PIER.z0) / 2, wakes: CT }, // the pier, its posts and the lighthouse
  { x: JETTY.x, z: (JETTY.z0 + JETTY.z1) / 2, halfW: JETTY.halfW + 0.002, halfD: (JETTY.z1 - JETTY.z0) / 2, wakes: WM }, // the jetty and its cargo
  { x: 0.2325, z: 0.052, halfW: 0.0525, halfD: 0.0225, wakes: WM }, // the cargo on the quay
  { x: SLOOP.x, z: SLOOP.z, halfW: 0.0215, halfD: 0.008, wakes: WM }, // the sloop at the jetty
  { x: DINGHY.x, z: DINGHY.z, halfW: 0.0125, halfD: 0.0065, wakes: CT }, // the dinghy by the pier
];

/** The wake grid of Saltwind: its dressing rows and the primitives above (the counterpart of `dressingGrid()` for Tockton). */
export function saltwindGrid(): Uint16Array {
  const grid = dressingGrid(SALTWIND_DRESSING);
  for (const s of SALTWIND_STAMPS) stampRect(grid, s.x, s.z, s.halfW, s.halfD, 0, PLOT_WAKE_GROUP[s.wakes]);
  return grid;
}

// ---- Primitives in the library materials ------------------------------------------------------------------------------------

/** One library texture tile covers this many metres (library.json `uvUnitMetres`). */
const UV_UNIT_M = 0.1;

/** A box whose texture tiles at the library's scale on every face, so the stone paving is not one stretched tile. */
function boxGeometry(w: number, h: number, d: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const up = Math.abs(n.getY(i)) > 0.5;
    const side = Math.abs(n.getX(i)) > 0.5;
    uv.setXY(i, (up ? p.getX(i) : side ? p.getZ(i) : p.getX(i)) / UV_UNIT_M, (up ? p.getZ(i) : p.getY(i)) / UV_UNIT_M);
  }
  return g;
}

class Builder {
  readonly group = new Group();
  constructor(private readonly registry: MaterialRegistry) {}

  /**
   * A mesh of `geometry` in the library material `material`, at (x, y, z). The bake merges meshes of one material instance and one vertex layout, and skips one with
   * several draw groups, so the groups are dropped and the white occlusion colour the town's own models carry (RGBA, 1 is unshaded) is added, with the vertex-colour
   * variant of the material those models wear (`applyLibraryMaterials`): the harbour then merges with them.
   */
  add(name: string, geometry: BufferGeometry, material: string, x: number, y: number, z: number, parent: Object3D = this.group): Mesh {
    geometry.clearGroups();
    if (!geometry.hasAttribute('color')) geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 4).fill(1), 4));
    const mesh = new Mesh(geometry, this.registry.get(material, true));
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /** A box from `y0` to `y1`, spanning x0..x1 and z0..z1. */
  slab(name: string, material: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Mesh {
    return this.add(name, boxGeometry(x1 - x0, y1 - y0, z1 - z0), material, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
}

/** A cylinder standing on `y0`, radii `rBottom` and `rTop`. */
const column = (rTop: number, rBottom: number, height: number): CylinderGeometry => {
  const g = new CylinderGeometry(rTop, rBottom, height, 20, 1);
  g.translate(0, height / 2, 0);
  return g;
};

/**
 * The lighthouse: a stone footing, four bands of cream and teal, a brass gallery with its rail, the lantern (the warm emissive: dark while the Lantern Pier
 * sleeps, lit when it wakes and brighter at night) and a teal cap. About 16.5 cm tall, inside the 21 cm the wake shader treats as scenery.
 * Origin at the pier's top. Swap this group for the machine's own GLB when it lands.
 */
export function buildLighthouse(registry: MaterialRegistry): Group {
  const b = new Builder(registry);
  const lighthouse = b.group;
  lighthouse.name = 'Lighthouse';
  let y = 0;
  b.add('Lighthouse_Footing', column(0.0205, 0.0225, 0.0055), 'Mat_Stone', 0, y, 0, lighthouse);
  y += 0.0055;
  const bands = ['Mat_CreamEnamel', 'Mat_TealPaint', 'Mat_CreamEnamel', 'Mat_TealPaint'];
  const [r0, r1, tall] = [0.0165, 0.0105, 0.12];
  const radius = (h: number): number => r0 + (r1 - r0) * (h / tall);
  bands.forEach((material, i) => {
    const h = (tall / bands.length) * i;
    b.add(`Lighthouse_Band${i}`, column(radius(h + tall / bands.length), radius(h), tall / bands.length), material, 0, y + h, 0, lighthouse);
  });
  y += tall;
  b.add('Lighthouse_Gallery', column(0.0145, 0.0145, 0.002), 'Mat_PolishedBrass', 0, y, 0, lighthouse);
  const rail = b.add('Lighthouse_Rail', new TorusGeometry(0.0138, 0.0005, 6, 24), 'Mat_AgedBrass', 0, y + 0.0055, 0, lighthouse);
  rail.rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add(`Lighthouse_Post${i}`, column(0.0004, 0.0004, 0.0055), 'Mat_AgedBrass', Math.cos(a) * 0.0138, y + 0.002, Math.sin(a) * 0.0138, lighthouse);
  }
  y += 0.002;
  b.add('Lighthouse_Lantern', column(0.0072, 0.0075, 0.016), 'Mat_WarmEmissive', 0, y, 0, lighthouse);
  y += 0.016;
  b.add('Lighthouse_Cap', column(0.0006, 0.0105, 0.012), 'Mat_TealPaint', 0, y, 0, lighthouse);
  b.add('Lighthouse_Finial', new SphereGeometry(0.0014, 8, 6), 'Mat_PolishedBrass', 0, y + 0.0126, 0, lighthouse);
  return lighthouse;
}

/** A little boat afloat: a bowl of painted hull with a plank deck, `length` metres long. The caller adds the cabin, mast and sail. Origin at the waterline. */
function addBoat(b: Builder, g: Group, x: number, z: number, length: number, yaw: number): Group {
  const boat = new Group();
  boat.name = 'Boat';
  boat.position.set(x, WATER_TOP_M, z);
  boat.rotation.y = yaw;
  const [a, depth, beam] = [length / 2, length * 0.17, length * 0.2];
  const hull = b.add('Boat_Hull', new SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 'Mat_PaintedWood', 0, depth * 0.75, 0, boat);
  hull.scale.set(a, depth, beam);
  const deck = b.add('Boat_Deck', new CylinderGeometry(1, 1, 0.0005, 20, 1), 'Mat_Walnut', 0, depth * 0.75, 0, boat);
  deck.scale.set(a * 0.985, 1, beam * 0.985);
  g.add(boat);
  return boat;
}

/** Crates and barrels: x, z, y of the bottom, size. A stack of two on the jetty, singles along the quay. */
const CRATES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.226, 0.1, JETTY.top, 0.011],
  [0.2385, 0.1, JETTY.top, 0.011],
  [0.232, 0.1, JETTY.top + 0.011, 0.01],
  [0.26, 0.086, JETTY.top, 0.011],
  [0.222, 0.05, STREET_TOP_M, 0.012],
  [0.236, 0.05, STREET_TOP_M, 0.012],
  [0.229, 0.05, STREET_TOP_M + 0.012, 0.011],
  [0.27, 0.036, STREET_TOP_M, 0.012],
];
const BARRELS: ReadonlyArray<readonly [number, number, number]> = [
  [0.256, 0.105, JETTY.top],
  [0.268, 0.1, JETTY.top],
  [0.255, 0.06, STREET_TOP_M],
  [0.2, 0.034, STREET_TOP_M],
];

/** The harbour's ground: base, quay, water, pier, lighthouse, jetty and cargo, all in library materials. */
export function buildHarbour(registry: MaterialRegistry): Group {
  const b = new Builder(registry);
  const g = b.group;
  g.name = 'SaltwindGround';
  b.slab('Base', 'Mat_Walnut', -HALF_W - 0.004, HALF_W + 0.004, BASE_BOTTOM_M, DECK_BOTTOM_M, -HALF_D - 0.004, HALF_D + 0.004);
  b.slab('Quay', 'Mat_Stone', -HALF_W, HALF_W, DECK_BOTTOM_M, STREET_TOP_M, -HALF_D, QUAY_EDGE_Z);
  b.slab('Water', 'Mat_TealPaint', -HALF_W, HALF_W, DECK_BOTTOM_M, WATER_TOP_M, QUAY_EDGE_Z, HALF_D);
  b.slab('Foam', 'Mat_CreamEnamel', -HALF_W, HALF_W, WATER_TOP_M, WATER_TOP_M + 0.0007, QUAY_EDGE_Z, QUAY_EDGE_Z + 0.0035);
  b.slab('Coping', 'Mat_Walnut', -HALF_W, HALF_W, STREET_TOP_M, STREET_TOP_M + 0.0017, QUAY_EDGE_Z - 0.006, QUAY_EDGE_Z);
  for (const x of [-0.12, -0.02, 0.08, 0.165]) b.add('Bollard', column(0.0026, 0.003, 0.0075), 'Mat_AgedBrass', x, STREET_TOP_M, QUAY_EDGE_Z - 0.0035, g);

  // The pier: deck, posts into the water, and the lighthouse at its end.
  b.slab('Pier', 'Mat_Walnut', PIER.x - PIER.halfW, PIER.x + PIER.halfW, PIER.top - 0.003, PIER.top, PIER.z0, PIER.z1);
  for (const z of [0.088, 0.112, 0.135]) for (const side of [-1, 1]) b.add('PierPost', column(0.0017, 0.0019, PIER.top + 0.003 - DECK_BOTTOM_M), 'Mat_Walnut', PIER.x + side * (PIER.halfW - 0.0012), DECK_BOTTOM_M, z, g);
  const lighthouse = buildLighthouse(registry);
  lighthouse.position.set(LIGHTHOUSE_AT.x, PIER.top, LIGHTHOUSE_AT.z);
  g.add(lighthouse);

  // The rim round the water, so the harbour reads as its own tray on the stand and not as more of it.
  const rim = 0.0055;
  b.slab('Rim_Front', 'Mat_Walnut', -HALF_W - 0.004, HALF_W + 0.004, DECK_BOTTOM_M, STREET_TOP_M - 0.0006, HALF_D - rim, HALF_D + 0.004);
  b.slab('Rim_Left', 'Mat_Walnut', -HALF_W - 0.004, -HALF_W + rim, DECK_BOTTOM_M, STREET_TOP_M - 0.0006, QUAY_EDGE_Z, HALF_D);
  b.slab('Rim_Right', 'Mat_Walnut', HALF_W - rim, HALF_W + 0.004, DECK_BOTTOM_M, STREET_TOP_M - 0.0006, QUAY_EDGE_Z, HALF_D);
  // Ripples: thin strips of foam laid across the water, longer near the middle.
  const ripples: ReadonlyArray<readonly [number, number, number]> = [
    [-0.09, 0.098, 0.05],
    [-0.02, 0.125, 0.07],
    [0.05, 0.092, 0.045],
    [0.0, 0.108, 0.03],
    [0.13, 0.136, 0.06],
    [-0.15, 0.134, 0.05],
    [-0.215, 0.1, 0.012],
    [0.082, 0.12, 0.034],
    [0.22, 0.137, 0.05],
    [-0.255, 0.142, 0.03],
  ];
  for (const [x, z, w] of ripples) b.slab('Ripple', 'Mat_CreamEnamel', x - w / 2, x + w / 2, WATER_TOP_M, WATER_TOP_M + 0.0004, z - 0.0008, z + 0.0008);

  // The boats: a sloop moored off the jetty, a dinghy by the pier.
  const sloop = addBoat(b, g, SLOOP.x, SLOOP.z, 0.042, 0.12);
  b.add('Sloop_Cabin', boxGeometry(0.01, 0.0045, 0.0062), 'Mat_CreamEnamel', -0.004, 0.0074, 0, sloop);
  b.add('Sloop_Mast', column(0.0006, 0.0008, 0.046), 'Mat_Walnut', 0.0085, 0.0074, 0, sloop);
  const sail = b.add('Sloop_Sail', new CylinderGeometry(0.0002, 0.0105, 0.038, 3, 1), 'Mat_CreamPaper', 0.0045, 0.0074 + 0.0215, 0, sloop);
  sail.scale.z = 0.12;
  sail.rotation.z = -0.1;
  const dinghy = addBoat(b, g, DINGHY.x, DINGHY.z, 0.025, -0.35);
  b.add('Dinghy_Seat', boxGeometry(0.0025, 0.0014, 0.0075), 'Mat_Walnut', 0, 0.0064, 0, dinghy);

  // The jetty of the Winch Quay and its cargo.
  b.slab('Jetty', 'Mat_Stone', JETTY.x - JETTY.halfW, JETTY.x + JETTY.halfW, DECK_BOTTOM_M, JETTY.top, JETTY.z0, JETTY.z1);
  for (const [x, z, y, s] of CRATES) b.add('Crate', boxGeometry(s, s, s), 'Mat_PaintedWood', x, y + s / 2, z, g);
  for (const [x, z, y] of BARRELS) b.add('Barrel', column(0.0042, 0.0042, 0.011), 'Mat_Walnut', x, y, z, g);
  return g;
}

// ---- The town --------------------------------------------------------------------------------------------------------------

/** The two models Saltwind borrows from Tockton's set: its warehouses. */
export const SALTWIND_MODEL_PATHS = { bakery: TOWN_MODEL_PATHS.bakery, theatre: TOWN_MODEL_PATHS.theatre } as const;

/** Loads Saltwind: the two warehouses and, unless `withDressing` is false, the houses, props and lamps. Lighter than Tockton (no ground, no figures). */
export async function loadSaltwind(source: ModelSource, registry: MaterialRegistry, withDressing = true): Promise<Town> {
  const dressing = (withDressing ? loadDressingModels(source) : Promise.resolve(undefined)).catch((error: unknown) => {
    console.warn('[gearfolk] The town dressing did not load; Saltwind stays bare.', error);
    return undefined;
  });
  const [bakery, theatre] = await Promise.all([source(SALTWIND_MODEL_PATHS.bakery), source(SALTWIND_MODEL_PATHS.theatre)]);
  return buildSaltwind({ bakery, theatre, dressing: await dressing }, registry);
}

/** Builds the Saltwind `Town`: the same shape the runtime drives for Tockton, with no kneading baker and no Mira. */
export function buildSaltwind(models: { bakery: TownModel; theatre: TownModel; dressing?: DressingModels }, registry: MaterialRegistry): Town {
  const group = new Group();
  group.name = 'Saltwind';
  group.userData.iwsdkSceneNodeId = TOWN_NODE_ID;
  const ground = buildHarbour(registry);
  const bakery = models.bakery.scene;
  const theatre = models.theatre.scene;
  bakery.position.set(BAKERY_AT.x, 0, BAKERY_AT.z);
  theatre.position.set(THEATRE_AT.x, 0, THEATRE_AT.z);
  for (const warehouse of [bakery, theatre]) applyLibraryMaterials(warehouse, registry); // the warehouses wear the library materials like the rest of the town
  group.add(ground, bakery, theatre);
  const dressing = models.dressing ? buildDressing(models.dressing, registry, SALTWIND_DRESSING) : null;
  if (dressing) group.add(dressing.group);
  const ambience = buildAmbience({ bakery, withHouses: dressing !== null, items: SALTWIND_DRESSING });
  group.add(ambience.group);
  const greatClock = dressing ? buildGreatClock({ items: SALTWIND_DRESSING }) : null; // hung from the quay's lamps
  if (greatClock) group.add(greatClock.group);
  return { group, ground, bakery, theatre, otto: new Object3D(), mira: new Object3D(), knead: null, dressing, ambience, greatClock };
}
