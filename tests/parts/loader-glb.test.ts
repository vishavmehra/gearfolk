import { Grabbed, World } from '@iwsdk/core';
import { Group, Mesh, Object3D, Quaternion, Scene, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { BLUEPRINTS } from '../../src/shared/content/blueprints';
import { MODEL_PATHS, PART_DEFINITIONS } from '../../src/shared/content/parts';
import { SnapPart, SnappedTo, Socket, XRayTarget } from '../../src/client/world/interaction';
import { MaterialRegistry, parseLibrary } from '../../src/client/world/materials';
import { PartLoader } from '../../src/client/world/parts';
import type { ModelSource } from '../../src/client/world/parts';
import { ReturnsToRest } from '../../src/client/world/returns-to-rest-component';

// The loader on the real GLB files, parsed with three's GLTFLoader (no textures in them, so Node can). Like glb-contract.test.ts it
// runs only when every file named in MODEL_PATHS is present; point it at another checkout with GF_MODELS_DIR=<absolute path of src/client/public/assets/models>.

interface NodeFs {
  readFileSync(path: string | URL): Uint8Array;
  existsSync(path: string | URL): boolean;
}
const fs = (await import('node:fs' as string)) as NodeFs;
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const fileOf = (relative: string): string | URL => (env.GF_MODELS_DIR ? `${env.GF_MODELS_DIR}/${relative}` : new URL(`../../src/client/public/assets/models/${relative}`, import.meta.url));
const missing = Object.entries(MODEL_PATHS).filter(([, path]) => !fs.existsSync(fileOf(path))).map(([id]) => id);
const libraryJson = JSON.parse(new TextDecoder().decode(fs.readFileSync(new URL('../../src/client/public/assets/materials/library.json', import.meta.url))));

class GlbSource implements ModelSource {
  private readonly gltfs = new Map<string, GLTF>();
  async load(key: string): Promise<void> {
    if (this.gltfs.has(key)) return;
    const bytes = fs.readFileSync(fileOf(MODEL_PATHS[key]));
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    this.gltfs.set(key, await new GLTFLoader().parseAsync(buffer, ''));
  }
  shared = (key: string): Object3D | undefined => this.gltfs.get(key)?.scene;
  clone = (key: string): Object3D | undefined => this.gltfs.get(key)?.scene.clone(true);
  drop = (key: string): void => void this.gltfs.delete(key);
}

function setup() {
  const world = new World();
  for (const c of [Grabbed, ReturnsToRest, SnapPart, Socket, SnappedTo, XRayTarget]) world.registerComponent(c);
  const scene = new Scene();
  Object.assign(world, { scene });
  const registry = new MaterialRegistry(parseLibrary(libraryJson), { baseUrl: 'http://test/', loadTexture: async () => new Texture() });
  const source = new GlbSource();
  return { scene, registry, source, loader: new PartLoader(world, registry, source) };
}

describe.skipIf(missing.length > 0)('PartLoader on the real GLBs', () => {
  it('spawns every catalogue part with the library material, a grab collider exactly when the definition says so, and no reader warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { scene, registry, loader } = setup();
    // The parts that carry sockets of their own are built into their machine, as the game does.
    const carrier: Record<string, string> = { carousel_canopy: 'carousel', windmill_tower: 'windmill', clock_face: 'clock_tower' };
    for (const def of PART_DEFINITIONS) {
      const machineId = carrier[def.visual.assetId] ?? 'music_box'; // the Music Box's gears, spring and brackets carry hardware seats (ADR-050): built into it too
      const machine = machineId === undefined ? undefined : await loader.spawnMachine(machineId, { parent: scene });
      const part = await loader.spawnPart(def.id, { parent: scene, machine });
      expect(part.warnings, def.id).toEqual([]);
      expect(part.object.getObjectByName('COL_Grab_proxy') !== undefined, def.id).toBe(def.grab.enabled);
      expect(part.entity.hasComponent(ReturnsToRest), def.id).toBe(def.grab.enabled);
      part.object.traverse((node) => {
        const mesh = node as Mesh;
        if (mesh.isMesh && !node.name.endsWith('_proxy')) expect(registry.owns(mesh.material as never), `${def.id}/${node.name}`).toBe(true);
      });
    }
    expect(warn).not.toHaveBeenCalled(); // no material outside the library, no texture failure
    warn.mockRestore();
  });

  it('loads the base handle on demand like any part: it is a machine fitting with no catalogue entry', async () => {
    const { registry, source, loader } = setup();
    await loader.load('machine_base_handle');
    const meshes: Mesh[] = [];
    source.shared('machine_base_handle')!.traverse((n) => void ((n as Mesh).isMesh && meshes.push(n as Mesh)));
    expect(meshes.length).toBeGreaterThan(0);
    for (const mesh of meshes) expect(registry.owns(mesh.material as never), mesh.name).toBe(true);
  });

  it('warns when a part that carries sockets is spawned without its machine, since nothing could ever be placed in them', async () => {
    const { scene, loader } = setup();
    const canopy = await loader.spawnPart('carousel_canopy_cream_enamel', { parent: scene });
    expect(canopy.warnings.some((w) => w.includes('without `machine`'))).toBe(true);
  });

  it('binds every blueprint socket that names a GLB empty, in the housing or in the part that carries it', async () => {
    const { scene, loader } = setup();
    for (const bp of BLUEPRINTS) {
      const machine = await loader.spawnMachine(bp.id, { parent: scene });
      // Sockets nested in parts: spawn the parts of the intended build that carry SOCKET_ empties (canopy, tower).
      for (const partId of new Set(Object.values(bp.intended))) {
        const asset = PART_DEFINITIONS.find((p) => p.id === partId)!.visual.assetId;
        if (asset === 'carousel_canopy' || asset === 'windmill_tower') await loader.spawnPart(partId, { parent: scene, machine });
      }
      // Hardware sits on the empty of the part that carries it (a gear's Pin): the loader binds the housing's and the nested parts', not those yet (ADR-050).
      const carried = bp.sockets.filter((s) => s.family === 'fastener' && s.carrier !== undefined).map((s) => s.id);
      const withNode = bp.sockets.filter((s) => s.node !== undefined && !carried.includes(s.id)).map((s) => s.id);
      expect(withNode.filter((id) => !machine.sockets.has(id)), `${bp.id}: sockets whose empty was not found`).toEqual([]);
      for (const [id, entity] of machine.sockets) {
        expect(entity.getValue(Socket, 'accepts'), `${bp.id}/${id}`).toEqual(bp.sockets.find((s) => s.id === id)!.acceptedPartIds);
      }
      if (bp.id === 'music_box') expect(machine.unbound().sort()).toEqual([...carried].sort());
      machine.dispose();
    }
  });

  it('leaves the housing its own sockets: a spring\'s Key empty and a shaft\'s Cylinder empty never take the place of the case\'s, and are shut (a repair has two springs)', async () => {
    const { scene, loader } = setup();
    const machine = await loader.spawnMachine('music_box', { parent: scene });
    const key = machine.sockets.get('winding_key');
    const cylinder = machine.sockets.get('cylinder');
    expect(key).toBeDefined();
    expect(cylinder).toBeDefined();
    const parts = [
      await loader.spawnPart('spring_worn_brass', { parent: scene, machine }),
      await loader.spawnPart('spring_standard_brass', { parent: scene, machine }),
      await loader.spawnPart('shaft_short_brass', { parent: scene, machine }),
    ];
    expect(machine.sockets.get('winding_key'), 'the key still seats in the case\'s own Key').toBe(key);
    expect(machine.sockets.get('cylinder'), 'the cylinder still seats in the case\'s own Cylinder').toBe(cylinder);
    const homonyms = parts.flatMap((p) => p.sockets).filter((s) => s !== key && s !== cylinder && ['Key', 'Cylinder'].includes(s.getValue(Socket, 'name') as string));
    expect(homonyms.length, 'two springs and a shaft each carry one such empty').toBe(3);
    for (const socket of homonyms) expect(socket.getValue(Socket, 'armed'), 'an empty no blueprint socket owns takes nothing').toBe(false);
    expect([...machine.sockets.values()].filter((s) => (s.getValue(Socket, 'name') as string) === 'Key')).toHaveLength(1);
    machine.dispose();
  });

  it('puts the Music Box sockets at the blueprint poses, +1.0 mm gear spacing included', async () => {
    const { scene, loader } = setup();
    const machine = await loader.spawnMachine('music_box', { parent: scene });
    const group = new Group();
    for (const s of BLUEPRINTS[0].sockets.filter((x) => x.position !== undefined)) {
      const node = machine.sockets.get(s.id)!.getValue(Socket, 'node') as Object3D;
      expect(node.getWorldPosition(group.position).toArray(), s.id).toEqual(s.position!.map((v) => expect.closeTo(v, 9)));
      const want = new Quaternion(...(s.rotation ?? [0, 0, 0, 1])).normalize();
      expect(Math.abs(node.getWorldQuaternion(new Quaternion()).dot(want)), s.id).toBeGreaterThan(1 - 1e-9);
    }
  });
});
