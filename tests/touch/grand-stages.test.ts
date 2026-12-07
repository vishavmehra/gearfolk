import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Vector3 } from 'three';
import type { Entity } from '@iwsdk/core';
import { getBlueprint } from '../../src/shared/content/blueprints';
import type { Assembly } from '../../src/shared/content/blueprints';
import { requirePart } from '../../src/shared/content/parts';
import { grandSockets, grandStages, grandStart } from '../../src/shared/race';
import type { GrandStageView } from '../../src/client/game/grand-plan';
import { installTouch } from '../../src/client/touch/controller.js';
import { BenchExecutor, partIdOf } from '../../src/client/touch/executor.js';
import type { BenchView } from '../../src/client/touch/executor.js';
import { MIN_TARGET_PX, targetSize, toScreen } from '../../src/client/touch/pick.js';
import { GrabFeedbackSystem } from '../../src/client/world/grab-feedback.js';
import { GrandStages } from '../../src/client/world/grand-stages';
import { SnappedTo, Socket } from '../../src/client/world/interaction/components.js';
import { interactionIntents } from '../../src/client/world/interaction/intents.js';
import { SocketSnapSystem } from '../../src/client/world/interaction/socket-snap-system.js';
import type { PartInstance } from '../../src/client/world/parts';
import { ReturnsToRest } from '../../src/client/world/returns-to-rest-component.js';
import { boot, housing, part, record, run } from '../interaction/world.js';
import { FakeCanvas, H, W } from './rig.js';

// The Grand Build's stage gate on the real Music Box blueprint, with the real snap system and the real touch layer: a headless bench with the twelve big sockets and parts.

const bp = getBlueprint('music_box')!;
const STAGES = grandStages();
const IDS = grandSockets();
let rec = record();
beforeEach(() => {
  rec = record();
});
afterEach(() => rec.stop());

function grandBench() {
  const { world, scene } = boot();
  Object.assign(world, { renderer: { xr: { getFrame: () => null, getReferenceSpace: () => null } } });
  const camera = new PerspectiveCamera(45, W / H, 0.01, 20);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 2, 0.1);
  camera.lookAt(0, 0, 0.1);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  Object.assign(world, { camera });
  world.registerSystem(GrabFeedbackSystem, { priority: 0 }).registerSystem(SocketSnapSystem, { priority: 10 });

  // Twelve sockets in two rows of six, a hand's width apart on the screen; the parts lie in two rows below them.
  const at = (i: number, z: number): { x: number; z: number } => ({ x: ((i % 6) - 2.5) * 0.1, z: z + Math.floor(i / 6) * 0.1 });
  const h = housing(
    world,
    scene,
    IDS.map((id, i) => ({ name: id, x: at(i, -0.1).x, z: at(i, -0.1).z, accepts: [...(bp.sockets.find((s) => s.id === id)?.acceptedPartIds ?? [bp.intended[id]])] })),
  );
  const sockets = new Map<string, Entity>(IDS.map((id) => [id, h.entities[id]]));
  const parts: PartInstance[] = IDS.map((id, i) => {
    const partId = bp.intended[id];
    const e = part(world, scene, partId, requirePart(partId).family, at(i, 0.35).x, 0);
    (e.object3D as Object3D).position.z = at(i, 0.35).z;
    e.addComponent(ReturnsToRest, {});
    return { partId, entity: e, object: e.object3D as Object3D, warnings: [], sockets: [], dispose: () => undefined };
  });
  run(world, 2);
  const assembly = (): Assembly => {
    const out: Record<string, string> = { ...grandStart() };
    for (const [id, socket] of sockets) {
      const occupant = socket.getValue(Socket, 'occupant') as Entity | null;
      if (occupant) out[id] = partIdOf(occupant);
    }
    return out;
  };
  const views: GrandStageView[] = [];
  const sealed: Entity[] = [];
  const grand = new GrandStages({ blueprint: bp, plan: STAGES, sockets, parts: () => parts, assembly, seal: (e) => void sealed.push(e), onView: (v) => void views.push(v), reducedMotion: true });
  const off = interactionIntents.subscribe((i) => {
    if (i.type === 'snapped' || i.type === 'unsnapped') grand.sync(); // what Gameplay.onIntent does
  });
  const view: BenchView = { sockets: () => sockets, pressables: () => [] };
  const executor = new BenchExecutor(world, view);
  const partOf = (partId: string): PartInstance => parts.find((p) => p.partId === partId)!;
  const place = (socket: string): boolean => {
    const ok = executor.apply({ t: 0, kind: 'seat', partId: bp.intended[socket], socket });
    run(world, 4);
    return ok;
  };
  const px = (o: Object3D): { x: number; y: number } => toScreen(o.getWorldPosition(new Vector3()), camera, W, H, { x: 0, y: 0 });
  return { world, scene, camera, sockets, parts, grand, views, sealed, executor, view, partOf, place, px, nodes: h.nodes, off };
}

const shown = (b: ReturnType<typeof grandBench>): string[] => b.parts.filter((p) => p.object.visible).map((p) => p.partId);
const armedOf = (b: ReturnType<typeof grandBench>): string[] => IDS.filter((id) => b.sockets.get(id)!.getValue(Socket, 'armed') === true);

describe('GrandStages: one stage open at a time', () => {
  it('opens the frame: its two sockets are armed, its two brackets are the only parts in the tray, and the plaque says "Stage 1 of 7"', () => {
    const b = grandBench();
    const view = b.grand.sync();
    expect(view).toMatchObject({ stage: 1, total: 7, id: 'frame', title: 'the frame', done: 0, count: 2, complete: false });
    expect(view.armed).toEqual(['bracket_left', 'bracket_right']);
    expect(armedOf(b)).toEqual(['bracket_left', 'bracket_right']);
    expect(shown(b)).toEqual(['bracket_support_brass', 'bracket_support_brass']);
    expect(view.pips).toEqual(['open', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
    b.off();
  });

  it('refuses a part for a stage that is not open: the executor says `order`, nothing is seated, and the game hears a rejected release', () => {
    const b = grandBench();
    b.grand.sync();
    rec.intents.length = 0;
    expect(b.place('arbor')).toBe(false);
    expect(b.sockets.get('arbor')!.getValue(Socket, 'occupant')).toBeNull();
    expect(rec.intents.filter((i) => i.type === 'rejected')).toMatchObject([{ reason: 'order', partId: 'shaft_short_brass' }]);
    b.off();
  });

  it('builds the whole machine stage by stage, in the blueprint\'s order: seven stage changes, each stage\'s parts sealed when it closes, the plaque ending at "all built"', () => {
    const b = grandBench();
    b.grand.sync();
    const stageSeen: number[] = [b.grand.current()!.stage];
    for (const stage of STAGES.stages) {
      const open = b.grand.current()!;
      expect(open.id, 'the stage the build is at').toBe(stage.id);
      for (const socket of stage.byHand) {
        expect(b.grand.current()!.armed, `${socket} is armed in ${stage.id}`).toContain(socket);
        expect(b.place(socket), `${socket} takes its part`).toBe(true);
        if (b.grand.current()!.stage !== stageSeen[stageSeen.length - 1]) stageSeen.push(b.grand.current()!.stage);
      }
    }
    const end = b.grand.current()!;
    expect(end).toMatchObject({ complete: true, stage: 7, total: 7, armed: [] });
    expect(end.pips).toEqual(Array(7).fill('done'));
    expect(stageSeen).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(b.sealed).toHaveLength(12); // every part of every closed stage is the machine's own now
    expect(IDS.every((id) => b.sockets.get(id)!.getValue(Socket, 'occupant'))).toBe(true);
    expect(b.parts.every((p) => p.object.visible)).toBe(true);
    b.off();
  });

  it('shows only the open stage\'s parts, and a stage\'s sockets only once what they stand on is in', () => {
    const b = grandBench();
    b.grand.sync();
    expect(b.place('bracket_left')).toBe(true);
    expect(b.place('bracket_right')).toBe(true);
    // The frame is closed: its parts are sealed, the governor end is open with its shaft and gear in the tray, and the later stages' parts are still away.
    expect(b.grand.current()).toMatchObject({ id: 'governor_end', stage: 2, done: 0, count: 2 });
    expect(shown(b).sort()).toEqual(['bracket_support_brass', 'bracket_support_brass', 'gear_spur_16_m1_brass', 'shaft_short_brass']);
    expect(armedOf(b)).toEqual(['arbor']); // the gear's socket waits for the shaft
    expect(b.place('arbor')).toBe(true);
    expect(armedOf(b)).toEqual(['governor_wheel']);
    expect(b.grand.current()).toMatchObject({ stage: 2, done: 1, count: 2 });
    b.off();
  });

  it('the power stage opens the pinion and the key together once the spring is in', () => {
    const b = grandBench();
    b.grand.sync();
    for (const id of IDS.slice(0, IDS.indexOf('main_spring'))) expect(b.place(id), id).toBe(true);
    expect(b.grand.current()).toMatchObject({ id: 'power', stage: 7, done: 0, count: 3 });
    expect(armedOf(b)).toEqual(['main_spring']);
    expect(b.place('main_spring')).toBe(true);
    expect(armedOf(b).sort()).toEqual(['spring_pinion', 'winding_key']);
    b.off();
  });

  it('a part of the open stage can be taken back out; a part of a closed stage is sealed, and the stage does not go backwards', () => {
    const b = grandBench();
    b.grand.sync();
    expect(b.place('bracket_left')).toBe(true);
    expect(b.executor.apply({ t: 1, kind: 'pull', partId: 'bracket_support_brass', socket: 'bracket_left' })).toBe(true); // the open stage: nothing is sealed yet
    run(b.world, 4);
    expect(b.grand.current()).toMatchObject({ stage: 1, done: 0 });
    expect(b.place('bracket_left')).toBe(true);
    expect(b.place('bracket_right')).toBe(true);
    expect(b.grand.current()!.stage).toBe(2);
    expect(b.sealed).toHaveLength(2);
    b.off();
  });

  it('tells the Helper which part to show and where: the first open socket, and a loose part that belongs in it', () => {
    const b = grandBench();
    b.grand.sync();
    const first = b.grand.next();
    expect(first.part?.partId).toBe('bracket_support_brass');
    expect(first.node).toBe(b.nodes.bracket_left);
    for (const id of IDS) b.place(id);
    expect(b.grand.next()).toEqual({ part: undefined, node: null }); // all built: the key is next
    b.off();
  });

  it('reports a change of stage or progress once, and nothing when nothing changed', () => {
    const b = grandBench();
    b.grand.sync();
    const n = b.views.length;
    b.grand.sync();
    b.grand.sync();
    expect(b.views).toHaveLength(n);
    expect(b.place('bracket_left')).toBe(true);
    expect(b.views).toHaveLength(n + 1);
    b.off();
  });
});

describe('the touch layer on a Grand Build', () => {
  const setup = () => {
    const b = grandBench();
    const canvas = new FakeCanvas();
    const touch = installTouch(b.world, b.view, { canvas: canvas as unknown as HTMLElement, reducedMotion: true });
    let now = 1000;
    const tap = (p: { x: number; y: number }): void => {
      canvas.fire('pointerdown', p.x, p.y, now);
      now += 80;
      canvas.fire('pointerup', p.x, p.y, now);
      now += 200;
      run(b.world, 3);
    };
    b.grand.sync();
    return { ...b, touch, tap };
  };

  it('taps the open stage\'s part and then its socket: the part seats; a part of a stage that is not open is not in the tray to tap', () => {
    const s = setup();
    const bracket = s.partOf('bracket_support_brass');
    s.tap(s.px(bracket.object));
    expect(s.touch.selected()).toBe('bracket_support_brass');
    s.tap(s.px(s.nodes.bracket_left));
    expect(s.sockets.get('bracket_left')!.getValue(Socket, 'occupant')).toBeTruthy();
    // The shaft of the next stage lies hidden: a tap where it lies chooses nothing.
    const shaft = s.partOf('shaft_short_brass');
    expect(shaft.object.visible).toBe(false);
    s.tap(s.px(shaft.object));
    expect(s.touch.selected()).toBeNull();
    s.touch.dispose();
    s.off();
  });

  it('a socket that is not armed is no target: with a gear chosen, a tap on a later stage\'s gear socket seats nothing and is no rejected release', () => {
    const s = setup();
    for (const id of ['bracket_left', 'bracket_right', 'arbor']) expect(s.place(id)).toBe(true);
    expect(s.grand.current()).toMatchObject({ id: 'governor_end', done: 1 });
    const gear = s.partOf('gear_spur_16_m1_brass');
    s.tap(s.px(gear.object));
    expect(s.touch.selected()).toBe('gear_spur_16_m1_brass');
    const rings = (): number => s.scene.children.filter((o) => o.name === 'TouchRing').length;
    expect(rings(), 'one ring: the governor wheel; the three other gear sockets are not open').toBe(1);
    rec.intents.length = 0;
    s.tap(s.px(s.nodes.cylinder_wheel)); // takes a spur gear, but its stage is not open
    expect(rec.intents.filter((i) => i.type === 'rejected')).toEqual([]);
    expect(s.sockets.get('cylinder_wheel')!.getValue(Socket, 'occupant')).toBeNull();
    expect(gear.entity.hasComponent(SnappedTo)).toBe(false);
    s.tap(s.px(gear.object));
    s.tap(s.px(s.nodes.governor_wheel));
    expect(s.sockets.get('governor_wheel')!.getValue(Socket, 'occupant')).toBeTruthy();
    s.touch.dispose();
    s.off();
  });
});

describe('hit areas on a 390x844 phone', () => {
  const cam = (): PerspectiveCamera => {
    const c = new PerspectiveCamera(45, W / H, 0.01, 20);
    c.position.set(0, 0.35, 0.3);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld(true);
    c.updateProjectionMatrix();
    return c;
  };
  const mesh = (size: number, x: number): Mesh => {
    const m = new Mesh(new BoxGeometry(size, size, size), new MeshBasicMaterial());
    m.position.set(x, 0, 0);
    m.updateMatrixWorld(true);
    return m;
  };

  it('grows a part or socket, however small, to at least 44 px each way: the size of a thumb, not of a gear', () => {
    const c = cam();
    for (const size of [0.001, 0.004, 0.01, 0.02]) {
      const t = targetSize(mesh(size, 0), c, W, H)!;
      expect(t.w, `${size} m wide`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
      expect(t.h, `${size} m tall`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
    }
    // An empty (a socket's node has no mesh) is a point: it gets the floor too.
    const node = new Object3D();
    node.position.set(0.03, 0, 0);
    node.updateMatrixWorld(true);
    expect(targetSize(node, c, W, H)).toMatchObject({ w: MIN_TARGET_PX, h: MIN_TARGET_PX });
  });

  it('leaves a big part as it is, and has no target for what is behind the camera', () => {
    const c = cam();
    const big = targetSize(mesh(0.2, 0), c, W, H)!;
    expect(big.w).toBeGreaterThan(MIN_TARGET_PX);
    const behind = new Object3D();
    behind.position.set(0, 0.35, 0.9);
    behind.updateMatrixWorld(true);
    expect(targetSize(behind, c, W, H)).toBeNull();
  });
});
