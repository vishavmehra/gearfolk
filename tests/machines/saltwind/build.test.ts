// The finished Winch and Lighthouse built from the real GLBs, parsed in Node: every part lands at its blueprint pose (and where the housing's empty is), every
// moving part is driven by the solver, the gears turn through a whole tooth pitch without their surfaces crossing (the tooth phase is in the sockets' poses, so this
// is where a wrong phase would show), the hook rises and the pawl clicks, the lamp glows only while the machine runs, and baking keeps the picture.
// Set GF_MODELS_DIR to a models folder to run it against another checkout; it is skipped when the GLBs are not in the tree.
import { Box3, MeshStandardMaterial, Quaternion, Raycaster, Vector3 } from 'three';
import type { Mesh, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIGHTHOUSE, solveAssembly, WINCH, WINCH_ROPE } from '../../../src/shared/content/blueprints';
import type { MachineBlueprint } from '../../../src/shared/content/blueprints';
import type { TownAudio } from '../../../src/client/world/audio/engine';
import { LAMP_OFF_GLOW, LIGHTHOUSE_BEAM_NAME, LIGHTHOUSE_BULB_NODE, LIGHTHOUSE_MODEL_PATHS, buildLighthouse } from '../../../src/client/world/machines/lighthouse';
import { buildWinch, hookRise, WINCH_MODEL_PATHS, WINCH_NODE } from '../../../src/client/world/machines/winch';
import { MAX_WIND_UNITS } from '../../../src/shared/sim';
import { bakeRig } from '../../../src/client/world/town/bake';
import { buildMachine } from '../../../src/client/world/town/machines';
import { applyRotor, stepRig } from '../../../src/client/world/town/motion';
import type { MachineRig } from '../../../src/client/world/town/motion';
import type { ModelSource } from '../../../src/client/world/town/scene';
import { fs, libraryRegistry, repoUrl } from '../../town/helpers';
import { clearance, collectTriangles, surfaceCrossings } from '../clock-tower/intersect';

const override = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.GF_MODELS_DIR;
const dir = override ? new URL(`file:///${override.replace(/\\/g, '/').replace(/\/?$/, '/')}`) : repoUrl('src/client/public/assets/models/');
const paths = [...WINCH_MODEL_PATHS, ...LIGHTHOUSE_MODEL_PATHS];
const present = paths.every((path) => fs.existsSync(new URL(path, dir)));
if (!present) console.warn(`[saltwind] skipped, files missing here: ${paths.filter((p) => !fs.existsSync(new URL(p, dir))).join(', ')}`);

const loaded: string[] = [];
const source: ModelSource = async (path) => {
  loaded.push(path);
  const bytes = fs.readFileSync(new URL(path, dir));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  return { scene: gltf.scene, animations: gltf.animations };
};

const FRAME = 1 / 72;
const TAU = Math.PI * 2;

async function running(build: (s: ModelSource, r: ReturnType<typeof libraryRegistry>) => Promise<MachineRig>, bp: MachineBlueprint): Promise<MachineRig> {
  const rig = await build(source, libraryRegistry());
  const outcome = solveAssembly(bp, bp.intended, MAX_WIND_UNITS);
  if (!outcome.ok) throw new Error(`the ${bp.id} must solve`);
  rig.result = outcome.result;
  rig.running = true;
  rig.speed = 1;
  return rig;
}

function step(rig: MachineRig, seconds: number, from = 0, each?: (t: number) => void): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds / FRAME); i++) {
    t += FRAME;
    stepRig(rig, FRAME, t);
    each?.(t);
  }
  return t;
}

const find = (rig: MachineRig, name: string): Object3D => rig.root.getObjectByName(name) as Object3D;
const rotor = (rig: MachineRig, socket: string) => rig.rotors.find((r) => r.socketId === socket)!;
const teeth = (bp: MachineBlueprint, socket: string): number => Number(/gear_spur_(\d+)_m1/.exec(bp.intended[socket])?.[1]);

function drawn(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverseVisible((n) => {
    const m = n as Mesh;
    if (m.isMesh && !Array.isArray(m.material) && m.material.visible !== false) out.push(m);
  });
  return out;
}

/** Turns the meshing pair A (driver) and B through a whole tooth pitch of A by the solver's ratio and sign; returns the tightest clearance and the number of crossings. */
function meshThroughAPitch(rig: MachineRig, bp: MachineBlueprint, a: string, b: string, samples = 8): { crossings: number; tightest: number } {
  const ra = rotor(rig, a);
  const rb = rotor(rig, b);
  const pitch = TAU / teeth(bp, a);
  let crossings = 0;
  let tightest = Infinity;
  for (let k = 0; k < samples; k++) {
    ra.theta = (pitch * k) / samples;
    rb.theta = (-ra.theta * teeth(bp, a)) / teeth(bp, b); // a mesh reverses the sense and trades the angle by the teeth
    applyRotor(ra);
    applyRotor(rb);
    const ta = collectTriangles(ra.node);
    const tb = collectTriangles(rb.node);
    crossings += surfaceCrossings(ta, tb);
    tightest = Math.min(tightest, clearance(ta, tb, 0.003), clearance(tb, ta, 0.003));
  }
  ra.theta = 0;
  rb.theta = 0;
  applyRotor(ra);
  applyRotor(rb);
  return { crossings, tightest };
}

describe.skipIf(!present)('the finished Winch from the real GLBs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    loaded.length = 0;
  });

  it('is built without a warning from the files the catalogue knows, every part at its pose and where the housing\'s empty is', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rig = await buildWinch(source, libraryRegistry());
    expect(warn).not.toHaveBeenCalled();
    expect(rig.machineId).toBe('winch');
    expect([...new Set(loaded)].sort()).toEqual([...WINCH_MODEL_PATHS].sort());
    for (const s of WINCH.sockets) {
      const part = find(rig, `Part_${s.node}`);
      expect(part, s.id).toBeDefined();
      part.position.toArray().forEach((v, k) => expect(v, `${s.id} position ${k}`).toBeCloseTo(s.position![k], 9));
      expect(Math.abs(part.quaternion.dot(new Quaternion(...s.rotation!))), `${s.id} rotation`).toBeGreaterThan(1 - 1e-9);
      const empty = find(rig, `SOCKET_${s.node}`);
      expect(part.position.distanceTo(empty.position), `${s.id} empty`).toBeLessThan(1e-4);
      expect(Math.abs(part.quaternion.dot(empty.quaternion)), `${s.id} empty rotation`).toBeGreaterThan(1 - 1e-6);
    }
    expect((await buildMachine('winch', source, libraryRegistry()))?.machineId).toBe('winch');
  });

  it('turns eight rotors by the solver and moves the pawl, the rope and the hook (the baker keeps those whole)', async () => {
    const rig = await buildWinch(source, libraryRegistry());
    expect(rig.rotors.map((r) => r.socketId).sort()).toEqual(['crank'.replace('crank', 'spring'), 'spring', 'drive_gear', 'mid_gear', 'mid_pinion', 'ratchet', 'drum_gear', 'drum'].sort());
    for (const r of rig.rotors) expect(r.axis, r.socketId).toBe('z');
    expect(rig.moving.map((n) => n.name).sort()).toEqual(['Part_Pawl', WINCH_NODE.hook, WINCH_NODE.rope].sort());
    const crank = rig.rotors.filter((r) => r.socketId === 'spring').map((r) => r.node.name);
    expect(crank.sort()).toEqual(['Part_Crank', 'Part_Spring']); // the crank turns with the spring's arbor
  });

  it('runs at the solver\'s speeds: the drum at +0.3 rad/s, the middle shaft the other way at 0.4, the spring at 0.8', async () => {
    const rig = await running(buildWinch, WINCH);
    step(rig, 2);
    expect(rotor(rig, 'drum').theta).toBeCloseTo(0.6, 3);
    expect(rotor(rig, 'drum_gear').theta).toBeCloseTo(0.6, 3);
    expect(rotor(rig, 'mid_gear').theta).toBeCloseTo(-0.8, 3);
    expect(rotor(rig, 'ratchet').theta).toBeCloseTo(-0.8, 3);
    expect(rig.rotors.find((r) => r.node.name === 'Part_Crank')!.theta).toBeCloseTo(1.6, 3);
  });

  it('winds the rope: the hook rises by 10.6 mm a radian of the drum, the rope shortens to meet it, and both stop at the end of the travel', async () => {
    const rig = await running(buildWinch, WINCH);
    const hook = find(rig, WINCH_NODE.hook);
    const rope = find(rig, WINCH_NODE.rope);
    const restY = hook.position.y;
    expect(restY).toBeCloseTo(WINCH_ROPE.hookRestY, 6);
    step(rig, 10);
    expect(hook.position.y - restY).toBeCloseTo(hookRise(3), 4); // 3 radians of drum in 10 s
    expect(rope.scale.y).toBeCloseTo((WINCH_ROPE.topY - hook.position.y) / (WINCH_ROPE.topY - WINCH_ROPE.hookRestY), 4);
    expect(rope.scale.y).toBeLessThan(0.6);
    step(rig, 40);
    expect(hook.position.y - restY).toBeCloseTo(WINCH_ROPE.travelM, 6); // clamped: the hook never goes through the drum
    expect(rope.scale.y).toBeGreaterThan(0.02);
    expect(hook.position.y).toBeLessThan(WINCH_ROPE.topY);
    expect(hookRise(-1)).toBe(0);
  });

  it('clicks the pawl once for each tooth the ratchet passes, tick and tock', async () => {
    const rig = await running(buildWinch, WINCH);
    const ticks: Array<0 | 1> = [];
    rig.audio = { pluck: () => undefined, chime: () => undefined, tick: (p: 0 | 1) => void ticks.push(p) } as TownAudio;
    step(rig, TAU / 0.4); // a whole turn of the middle shaft: 16 teeth
    expect(ticks.length).toBeGreaterThanOrEqual(15);
    expect(ticks.length).toBeLessThanOrEqual(17);
    expect(ticks.slice(0, 4).every((p, i, all) => i === 0 || p !== all[i - 1])).toBe(true);
  });

  it('keeps quiet and still while stopped: nothing ticks, the hook stays down', async () => {
    const rig = await running(buildWinch, WINCH);
    const ticks: number[] = [];
    rig.audio = { pluck: () => undefined, chime: () => undefined, tick: () => void ticks.push(1) } as TownAudio;
    rig.running = false;
    rig.speed = 0;
    step(rig, 3);
    expect(ticks).toEqual([]);
    expect(rotor(rig, 'drum').theta).toBe(0);
    expect(find(rig, WINCH_NODE.hook).position.y).toBeCloseTo(WINCH_ROPE.hookRestY, 6); // the GLB's own position is a float32
  });

  it('turns both pairs of gears through a whole tooth pitch without the surfaces crossing: the phase is in the sockets\' poses', async () => {
    const rig = await buildWinch(source, libraryRegistry());
    for (const [a, b] of [['drive_gear', 'mid_gear'], ['mid_pinion', 'drum_gear']] as const) {
      const { crossings, tightest } = meshThroughAPitch(rig, WINCH, a, b);
      expect(crossings, `${a} - ${b}`).toBe(0);
      expect(tightest, `${a} - ${b} clearance`).toBeGreaterThan(0.0001); // the Clock Tower's own floor between meshing teeth: 0.1 mm
    }
  }, 120000);

  it('bakes what can merge and leaves the moving parts alone, with the same picture', async () => {
    const rig = await running(buildWinch, WINCH);
    step(rig, 1);
    rig.root.updateWorldMatrix(true, true);
    const before = new Box3().setFromObject(rig.root, true);
    const meshesBefore = drawn(rig.root).length;
    const baked = bakeRig(rig, Object.values(WINCH_NODE));
    expect(drawn(rig.root).length).toBeLessThanOrEqual(meshesBefore);
    for (const merged of baked.merged) for (const name of Object.values(WINCH_NODE)) expect(merged.userData.bakedFrom as string[], merged.name).not.toContain(name);
    rig.root.updateWorldMatrix(true, true);
    const after = new Box3().setFromObject(rig.root, true);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(after.min[k]).toBeCloseTo(before.min[k], 5);
      expect(after.max[k]).toBeCloseTo(before.max[k], 5);
    }
    expect(find(rig, WINCH_NODE.hook)).toBeDefined();
    expect(find(rig, WINCH_NODE.rope)).toBeDefined();
  });
});

describe.skipIf(!present)('the finished Lighthouse from the real GLBs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    loaded.length = 0;
  });

  it('is built without a warning from the files the catalogue knows, every part at its pose and where the housing\'s empty is', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rig = await buildLighthouse(source, libraryRegistry());
    expect(warn).not.toHaveBeenCalled();
    expect(rig.machineId).toBe('lighthouse');
    expect([...new Set(loaded)].sort()).toEqual([...LIGHTHOUSE_MODEL_PATHS].sort());
    for (const s of LIGHTHOUSE.sockets) {
      const part = find(rig, `Part_${s.node}`);
      expect(part, s.id).toBeDefined();
      part.position.toArray().forEach((v, k) => expect(v, `${s.id} position ${k}`).toBeCloseTo(s.position![k], 9));
      expect(Math.abs(part.quaternion.dot(new Quaternion(...s.rotation!))), `${s.id} rotation`).toBeGreaterThan(1 - 1e-9);
      const empty = find(rig, `SOCKET_${s.node}`);
      expect(part.position.distanceTo(empty.position), `${s.id} empty`).toBeLessThan(1e-4);
      expect(Math.abs(part.quaternion.dot(empty.quaternion)), `${s.id} empty rotation`).toBeGreaterThan(1 - 1e-6);
    }
    expect((await buildMachine('lighthouse', source, libraryRegistry()))?.machineId).toBe('lighthouse');
  });

  it('turns ten rotors by the solver; the lens runs at 0.5 rad/s, the spring at 0.8 and every wheel at the angular speed the solver gives it', async () => {
    const rig = await running(buildLighthouse, LIGHTHOUSE);
    expect(rig.rotors.map((r) => r.socketId).sort()).toEqual(['bevel_a', 'bevel_b', 'drive_gear', 'lens', 'mid_gear', 'mid_pinion', 'pinion', 'shaft', 'spring', 'spring']);
    step(rig, 2);
    const w = rig.result!.angularVelocity;
    expect(Math.abs(w.lens)).toBeCloseTo(0.5, 9);
    expect(w.spring).toBeCloseTo(0.8, 9);
    for (const r of rig.rotors) expect(r.theta, r.socketId).toBeCloseTo(w[r.socketId] * 2, 3);
    expect(rotor(rig, 'lens').theta).toBeCloseTo(-1, 3); // the lens turns the way the bevels hand it on, about its own +Z
  });

  it('keeps the lens\'s axis straight up, so the beam sweeps level: a part seated with Rx(+90) turns about the world\'s vertical', async () => {
    const rig = await buildLighthouse(source, libraryRegistry());
    const lens = find(rig, 'Part_Lens');
    const up = new Vector3(0, 0, 1).applyQuaternion(lens.quaternion); // the lens's own +Z, which it turns about
    expect(Math.abs(up.y)).toBeCloseTo(1, 6);
  });

  it('glows only while it runs: the bulb has a material of its own, a tenth lit at rest, full at speed, and the two beams show and fade with it', async () => {
    const rig = await running(buildLighthouse, LIGHTHOUSE);
    const bulb = find(rig, LIGHTHOUSE_BULB_NODE) as Mesh;
    const library = libraryRegistry().get('Mat_WarmEmissive') as MeshStandardMaterial | undefined;
    const material = bulb.material as MeshStandardMaterial;
    expect(library === undefined || material !== library).toBe(true); // the shared library material is never dimmed
    const beams = rig.root.getObjectsByProperty('name', LIGHTHOUSE_BEAM_NAME) as Mesh[];
    expect(beams).toHaveLength(2);
    const lit = () => beams[0].material as unknown as { opacity: number };
    rig.running = false;
    rig.speed = 0;
    step(rig, 0.1);
    const dark = material.emissiveIntensity;
    expect(lit().opacity).toBe(0);
    rig.running = true;
    step(rig, 8); // the speed eases in over a second or two
    expect(material.emissiveIntensity).toBeCloseTo(dark / LAMP_OFF_GLOW, 3);
    expect(material.emissiveIntensity).toBeGreaterThan(dark * 5);
    expect(lit().opacity).toBeGreaterThan(0.4);
    // a beam is light, not a thing to grab: a ray through it hits nothing of its own
    const ray = new Raycaster(new Vector3(0, 0, 1), new Vector3(0, 0, -1));
    rig.root.updateWorldMatrix(true, true);
    for (const beam of beams) expect(ray.intersectObject(beam, false)).toEqual([]);
    rig.running = false;
    step(rig, 5);
    expect(material.emissiveIntensity).toBeCloseTo(dark, 2);
  });

  it('turns every pair of gears through a whole tooth pitch without the surfaces crossing: both spur stages and the bevel pair', async () => {
    const rig = await buildLighthouse(source, libraryRegistry());
    for (const [a, b] of [['pinion', 'mid_gear'], ['mid_pinion', 'drive_gear']] as const) {
      const { crossings, tightest } = meshThroughAPitch(rig, LIGHTHOUSE, a, b);
      expect(crossings, `${a} - ${b}`).toBe(0);
      expect(tightest, `${a} - ${b} clearance`).toBeGreaterThan(0.0001); // the Clock Tower's own floor between meshing teeth: 0.1 mm
    }
    const ba = rotor(rig, 'bevel_a');
    const bb = rotor(rig, 'bevel_b');
    for (let k = 0; k < 6; k++) {
      ba.theta = (TAU / 12 * k) / 6; // the solver's signs: A +0.5, B -0.5, one to one
      bb.theta = (-TAU / 12 * k) / 6;
      applyRotor(ba);
      applyRotor(bb);
      expect(surfaceCrossings(collectTriangles(ba.node), collectTriangles(bb.node)), `bevels at ${k}/6 of a pitch`).toBe(0);
    }
  }, 120000);

  it('bakes what can merge and leaves the moving parts alone, with the same picture', async () => {
    const rig = await running(buildLighthouse, LIGHTHOUSE);
    step(rig, 1);
    rig.root.updateWorldMatrix(true, true);
    const before = new Box3().setFromObject(rig.root, true);
    const meshesBefore = drawn(rig.root).length;
    bakeRig(rig);
    expect(drawn(rig.root).length).toBeLessThanOrEqual(meshesBefore);
    rig.root.updateWorldMatrix(true, true);
    const after = new Box3().setFromObject(rig.root, true);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(after.min[k]).toBeCloseTo(before.min[k], 5);
      expect(after.max[k]).toBeCloseTo(before.max[k], 5);
    }
    expect(find(rig, LIGHTHOUSE_BULB_NODE) ?? rig.root.getObjectByName(LIGHTHOUSE_BEAM_NAME)).toBeDefined();
  });
});
