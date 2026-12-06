import { describe, expect, it } from 'vitest';
import { CAROUSEL, CLOCK_TOWER, L9_REPAIR_SOCKETS, socketIdOfNode } from '../../src/shared/content/blueprints';
import type { MachineBlueprint } from '../../src/shared/content/blueprints';
import { MODEL_PATHS } from '../../src/shared/content/parts';

// Lane L9: the housing GLBs of the Carousel and the Clock Tower carry a `SOCKET_<node>` empty for each reachable gear socket, with `gf` extras in the
// same format as the other machines, at the pose the blueprint says. Read on the real files, so a re-export that drops a socket fails here.

interface NodeFs {
  readFileSync(path: string | URL): Uint8Array;
  readdirSync(path: string | URL): string[];
}
const fs = (await import('node:fs' as string)) as NodeFs;
const modelsDir = (sub: string): URL => new URL(`../../src/client/public/assets/models/tockton/${sub}`, import.meta.url);

interface GltfNode {
  name?: string;
  translation?: number[];
  rotation?: number[];
  extras?: { gf?: Record<string, unknown> };
}
function readGlb(file: URL): { nodes: GltfNode[]; json: string; size: number } {
  const bytes = fs.readFileSync(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const json = new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)));
  return { nodes: (JSON.parse(json) as { nodes?: GltfNode[] }).nodes ?? [], json, size: bytes.byteLength };
}

const MACHINES: readonly { blueprint: MachineBlueprint; file: string; folder: string; originalBytes: number }[] = [
  { blueprint: CAROUSEL, file: 'carousel_base', folder: 'carousel', originalBytes: 773412 },
  { blueprint: CLOCK_TOWER, file: 'clock_tower_base', folder: 'clock_tower', originalBytes: 233080 },
];
const OLD_KEY = 'w' + 'u'; // the extras key and prefix the source game used, kept out of the repository
const OLD_NAMES = ['wound' + 'up', 'wound_' + 'up', 'wound-' + 'up', 'Wound' + ' Up'];

/** Every key of a nested JSON value. */
function keysOf(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, into));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      into.push(k);
      keysOf(v, into);
    }
  }
  return into;
}

describe.each(MACHINES)('L9 GLB $file', ({ blueprint, file, folder, originalBytes }) => {
  const glb = readGlb(modelsDir(`${folder}/${file}.glb`));
  const sockets = L9_REPAIR_SOCKETS[blueprint.id];

  it('has a SOCKET_ node with gf socket extras for each new repair socket', () => {
    for (const id of sockets) {
      const node = blueprint.sockets.find((s) => s.id === id)!.node!;
      const empty = glb.nodes.find((n) => n.name === `SOCKET_${node}`);
      expect(empty, `SOCKET_${node} is missing from ${file}.glb`).toBeDefined();
      const gf = empty!.extras?.gf;
      expect(gf?.type, node).toBe('socket');
      expect(Array.isArray(gf?.accepts) && (gf.accepts as unknown[]).length > 0, node).toBe(true);
      expect(gf?.accepts, node).toEqual(['spur_gear']);
    }
  });

  it('puts each socket empty where the blueprint seats the gear, flat on the bench', () => {
    for (const id of sockets) {
      const socket = blueprint.sockets.find((s) => s.id === id)!;
      const empty = glb.nodes.find((n) => n.name === `SOCKET_${socket.node}`)!;
      empty.translation!.forEach((v, i) => expect(v, `${id} position ${i}`).toBeCloseTo(socket.position![i], 6));
      const q = empty.rotation!;
      const b = socket.rotation!;
      const sign = Math.sign(q.reduce((sum, v, i) => sum + v * b[i], 0)) || 1; // q and -q are one rotation
      q.forEach((v, i) => expect(sign * v, `${id} rotation ${i}`).toBeCloseTo(b[i], 6));
    }
  });

  it('puts the intended gear and the flat axis in the extras the way the other machines name them', () => {
    for (const id of sockets) {
      const node = blueprint.sockets.find((s) => s.id === id)!.node!;
      const gf = glb.nodes.find((n) => n.name === `SOCKET_${node}`)!.extras!.gf!;
      expect(gf.slot).toBe(id);
      expect(gf.partFamily).toBe('spur_gear');
      expect(String(gf.intended)).toMatch(/^gear_spur_\d+_m1$/);
      expect(gf.seatsAlong).toEqual([0, -1, 0]);
    }
  });

  it('has no SOCKET_ empty the blueprint does not know', () => {
    for (const n of glb.nodes) {
      if (!n.name?.startsWith('SOCKET_') || n.name === 'SOCKET_BaseHandle') continue; // the base handle is the machine's carry grip, not a blueprint socket
      const node = n.name.slice(7);
      expect(socketIdOfNode(blueprint, node), `${n.name} is not a socket of ${blueprint.id}`).toBeDefined();
    }
  });

  it('stays near its original size', () => {
    expect(glb.size).toBeLessThanOrEqual(originalBytes * 1.05);
    expect(glb.size).toBeGreaterThanOrEqual(originalBytes * 0.95);
  });
});

describe('L9 GLBs carry no key or name of the source game', () => {
  const files = ['carousel', 'clock_tower'].flatMap((folder) => fs.readdirSync(modelsDir(folder)).filter((f) => f.endsWith('.glb')).map((f) => `${folder}/${f}`));

  it('covers the whole folder of each machine', () => {
    expect(files.length).toBeGreaterThanOrEqual(11);
    const known = new Set(Object.values(MODEL_PATHS).map((p) => p.replace(/^tockton\//, '')));
    for (const f of files) expect(known.has(f), `${f} is not in MODEL_PATHS`).toBe(true);
  });

  it.each(files)('%s has none', (f) => {
    const { json, nodes } = readGlb(modelsDir(f));
    const keys = keysOf(nodes.map((n) => n.extras));
    expect(keys.filter((k) => k === OLD_KEY || k.startsWith(`${OLD_KEY}_`) || k.startsWith(`${OLD_KEY}:`)), f).toEqual([]);
    expect(json.includes(`"${OLD_KEY}"`), f).toBe(false);
    for (const name of OLD_NAMES) expect(json.toLowerCase().includes(name.toLowerCase()), `${f}: ${name}`).toBe(false);
  });
});
