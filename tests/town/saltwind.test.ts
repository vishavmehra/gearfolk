import { Box3, Mesh, Vector3 } from 'three';
import type { Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLOT_WAKE_GROUP, STREET_TOP_M } from '../../src/client/world/town/layout';
import { bakeTown } from '../../src/client/world/town/bake';
import { dressingGrid } from '../../src/client/world/town/dressing-table';
import { buildHarbour, buildLighthouse, JETTY, LIGHTHOUSE_AT, loadSaltwind, PIER, QUAY_EDGE_Z, SALTWIND_DRESSING, saltwindGrid } from '../../src/client/world/town/saltwind';
import { loadTown } from '../../src/client/world/town/scene';
import { createDressTexture } from '../../src/client/world/town/wake-shader';
import { TOWN_NODE_ID } from '../../src/client/world/stage';
import { libraryRegistry } from './helpers';
import { modelsPresent, realSource } from './real-source';

// Saltwind's town view (P2 "more towns"): the harbour built from the town kit and primitives. Real GLBs are parsed in Node (skipped when they are not in the working tree).

const CT = PLOT_WAKE_GROUP.plot_clock_tower;
const WM = PLOT_WAKE_GROUP.plot_windmill;
const cellAt = (grid: Uint16Array, x: number, z: number): number => grid[Math.floor((z + 0.15) / 0.005) * 120 + Math.floor((x + 0.3) / 0.005)];
const meshes = (root: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  root.traverse((o) => (o as Mesh).isMesh && (o as Mesh).visible && out.push(o as Mesh));
  return out;
};
const triangles = (m: Mesh): number => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;

afterEach(() => vi.restoreAllMocks());

describe('the table of Saltwind\'s dressing', () => {
  it('keeps to the kit: at most 24 prop rows, no piece more than five times, every row on the quay and waking one of the two districts', () => {
    const props = SALTWIND_DRESSING.filter((r) => !r.node.startsWith('TownHouse_'));
    expect(props.length).toBeLessThanOrEqual(24);
    const used = new Map<string, number>();
    for (const r of SALTWIND_DRESSING) used.set(r.node, (used.get(r.node) ?? 0) + 1);
    for (const [node, n] of used) expect(n, node).toBeLessThanOrEqual(5);
    expect(new Set(SALTWIND_DRESSING.map((r) => r.id)).size, 'ids are unique').toBe(SALTWIND_DRESSING.length);
    for (const r of SALTWIND_DRESSING) {
      expect(Math.abs(r.x), r.id).toBeLessThan(30); // the 60 cm board, centimetres
      expect(r.z, `${r.id} stands on the quay, behind its edge`).toBeLessThan(QUAY_EDGE_Z * 100);
      expect(r.z, r.id).toBeGreaterThan(-15);
      expect(['plot_clock_tower', 'plot_windmill'], r.id).toContain(r.wakes);
    }
    expect(SALTWIND_DRESSING.filter((r) => r.node === 'LampPost').length).toBeGreaterThanOrEqual(4);
  });
});

describe('the wake grid', () => {
  it('stamps the pier and its lighthouse for the Lantern Pier and the jetty and its cargo for the Winch Quay', () => {
    const grid = saltwindGrid();
    expect(cellAt(grid, LIGHTHOUSE_AT.x, LIGHTHOUSE_AT.z) & CT).toBe(CT);
    expect(cellAt(grid, PIER.x, (PIER.z0 + PIER.z1) / 2) & CT).toBe(CT);
    expect(cellAt(grid, JETTY.x, (JETTY.z0 + JETTY.z1) / 2) & WM).toBe(WM);
    expect(cellAt(grid, 0.2325, 0.052) & WM, 'the cargo on the quay').toBe(WM);
    expect(cellAt(grid, LIGHTHOUSE_AT.x, LIGHTHOUSE_AT.z) & WM, 'a pier is not the jetty').toBe(0);
    expect(cellAt(grid, 0, 0.13), 'open water wakes with nothing of the dressing').toBe(0);
  });

  it('is Tockton\'s grid plus the harbour, and leaves Tockton\'s own grid as it was', () => {
    const tockton = dressingGrid();
    expect(dressingGrid()).toEqual(tockton);
    const grid = saltwindGrid();
    expect(grid).not.toEqual(tockton);
    expect(dressingGrid(SALTWIND_DRESSING).every((bits, i) => (grid[i] & bits) === bits)).toBe(true);
    expect(saltwindGrid()).toEqual(grid);
  });

  it('reaches the shader as a texture of the same size, two bytes a cell', () => {
    const grid = saltwindGrid();
    const texture = createDressTexture(grid);
    expect(texture.image.width * texture.image.height).toBe(grid.length);
    const data = texture.image.data as Uint8Array;
    const i = Math.floor((LIGHTHOUSE_AT.z + 0.15) / 0.005) * 120 + Math.floor((LIGHTHOUSE_AT.x + 0.3) / 0.005);
    expect(data[i * 2] | (data[i * 2 + 1] << 8)).toBe(grid[i]);
    expect(createDressTexture().image.data).not.toEqual(data);
  });
});

describe('the harbour and the lighthouse, from primitives', () => {
  it('builds in library materials only, the lighthouse standing on the pier below the shader\'s scenery height', () => {
    const registry = libraryRegistry();
    const harbour = buildHarbour(registry);
    const lighthouse = harbour.getObjectByName('Lighthouse');
    expect(lighthouse, 'a group a machine\'s own model can replace').toBeDefined();
    expect(buildLighthouse(registry).name).toBe('Lighthouse');
    for (const m of meshes(harbour)) expect((m.material as { name: string }).name, m.name).toMatch(/^Mat_/);
    const box = new Box3().setFromObject(harbour);
    const top = new Box3().setFromObject(lighthouse as Object3D);
    expect(top.max.y, 'inside the 21 cm the wake shader treats as scenery').toBeLessThan(0.21);
    expect(top.max.y - PIER.top).toBeGreaterThan(0.1); // a landmark: over 10 cm of tower
    expect(top.getCenter(new Vector3()).x).toBeCloseTo(PIER.x, 3);
    expect(box.min.x).toBeGreaterThanOrEqual(-0.31);
    expect(box.max.x).toBeLessThanOrEqual(0.31);
    expect(box.max.z).toBeLessThanOrEqual(0.155);
    expect(JETTY.top).toBeGreaterThan(STREET_TOP_M); // the winches stand on it, above the paving
  });
});

describe.skipIf(!modelsPresent)('Saltwind from the real GLBs', () => {
  it('assembles without a warning: the town frame, the two warehouses, the harbour and the dressing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const town = await loadSaltwind(realSource, libraryRegistry());
    expect(warn).not.toHaveBeenCalled();
    expect(town.group.name).toBe('Saltwind');
    expect(town.group.userData.iwsdkSceneNodeId).toBe(TOWN_NODE_ID);
    expect(town.ground.name).toBe('SaltwindGround');
    expect(town.knead, 'no baker at the quay').toBeNull();
    expect(town.dressing, 'the houses, lamps and props loaded').not.toBeNull();
    expect(town.group.children).toContain(town.bakery);
    expect(town.group.children).toContain(town.theatre);
    for (const warehouse of [town.bakery, town.theatre]) for (const m of meshes(warehouse)) expect((m.material as { name: string }).name, m.name).toMatch(/^Mat_/);
  });

  it('is no heavier than Tockton\'s view: no more draw calls and fewer triangles once baked', async () => {
    const registry = libraryRegistry();
    const salt = await loadSaltwind(realSource, registry);
    const tockton = await loadTown(realSource, registry);
    bakeTown(salt);
    bakeTown(tockton);
    const [sm, tm] = [meshes(salt.group), meshes(tockton.group)];
    expect(sm.length).toBeGreaterThan(0);
    expect(sm.length, 'draw calls').toBeLessThanOrEqual(tm.length);
    expect(sm.reduce((n, m) => n + triangles(m), 0), 'triangles').toBeLessThan(tm.reduce((n, m) => n + triangles(m), 0));
    const baked = sm.filter((m) => m.name.startsWith('Baked_'));
    expect(baked.length).toBeGreaterThan(0);
    expect(new Set(baked.map((m) => m.material)).size, 'the quay, the pier, the boats and the warehouses merge to one mesh per library material').toBe(baked.length);
  });

  it('keeps every house, lamp and prop of the table on the board and off the water', async () => {
    const salt = await loadSaltwind(realSource, libraryRegistry());
    const box = new Box3().setFromObject(salt.dressing!.group);
    expect(box.min.x).toBeGreaterThan(-0.31);
    expect(box.max.x).toBeLessThan(0.31);
    expect(box.max.z, 'nothing of the dressing hangs over the water').toBeLessThan(QUAY_EDGE_Z + 0.004);
  });
});
