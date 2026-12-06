import { Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three';
import type { Entity, World } from '@iwsdk/core';
import { GrabFeedbackSystem } from '../../src/client/world/grab-feedback.js';
import { SnappedTo, WindKey } from '../../src/client/world/interaction/components.js';
import { seatNow } from '../../src/client/world/interaction/seat-now.js';
import { SocketSnapSystem } from '../../src/client/world/interaction/socket-snap-system.js';
import { WindSystem } from '../../src/client/world/interaction/wind-system.js';
import { toScreen } from '../../src/client/touch/pick.js';
import type { BenchView } from '../../src/client/touch/executor.js';
import { ReturnsToRest } from '../../src/client/world/returns-to-rest-component.js';
import { boot, housing, part, run, tick } from '../interaction/world.js';

export { run, tick };

export const W = 390;
export const H = 844;

/** A canvas that is just enough for the controller: listeners, a size, a style. Events are plain objects (Node has no PointerEvent). */
export class FakeCanvas {
  readonly style = Object.assign({}, { setProperty: (_k: string, _v: string) => undefined }) as unknown as CSSStyleDeclaration;
  private readonly listeners = new Map<string, Set<(e: never) => void>>();
  addEventListener(type: string, cb: (e: never) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(cb);
  }
  removeEventListener(type: string, cb: (e: never) => void): void {
    this.listeners.get(type)?.delete(cb);
  }
  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: W, height: H, right: W, bottom: H, x: 0, y: 0 } as DOMRect;
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  fire(type: string, x: number, y: number, at: number, extra: Partial<{ pointerType: string; pointerId: number; button: number; isPrimary: boolean }> = {}): void {
    const event = { type, clientX: x, clientY: y, timeStamp: at, pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, preventDefault() {}, ...extra };
    for (const cb of [...(this.listeners.get(type) ?? [])]) cb(event as never);
  }
}

/**
 * A small repair bench: the socket `drive` takes the gear `gear_a` (the fix) or `gear_b` (the faulty one, seated), `spring_seat` takes the spring,
 * `key_seat` takes the winding key (seated and wound). The camera looks down at it from the front, like the preview camera.
 */
export function bench() {
  const { world, scene } = boot();
  const hands = { start: false, end: false, active: false };
  Object.assign(world, {
    player: Object.assign(new Object3D(), { gripSpaces: { left: new Object3D(), right: new Object3D() }, indexTipSpaces: { left: new Object3D(), right: new Object3D() } }),
    input: { xr: { getSelectState: () => hands } },
    renderer: { xr: { getFrame: () => null, getReferenceSpace: () => null } },
  });
  const camera = new PerspectiveCamera(45, W / H, 0.01, 20);
  camera.position.set(0, 0.34, 0.26);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  Object.assign(world, { camera });

  world.registerSystem(GrabFeedbackSystem, { priority: 0 }).registerSystem(SocketSnapSystem, { priority: 10 }).registerSystem(WindSystem, { priority: 10 });

  const h = housing(world, scene, [
    { name: 'Drive', x: 0.0, accepts: ['gear_a', 'gear_b'] },
    { name: 'Spring', x: 0.05, accepts: ['spring_x'] },
    { name: 'Key', x: 0.1, accepts: ['winding_key'] },
  ]);
  const sockets = new Map<string, Entity>([
    ['drive', h.entities.Drive],
    ['spring_seat', h.entities.Spring],
    ['key_seat', h.entities.Key],
  ]);
  const make = (id: string, family: string, x: number): Entity => {
    const e = part(world, scene, id, family, x, 0);
    e.addComponent(ReturnsToRest, {});
    return e;
  };
  const faulty = make('gear_b', 'spur_gear', -0.04);
  const fix = make('gear_a', 'spur_gear', -0.1);
  const decoy = make('spring_x', 'spring', -0.12);
  const key = make('winding_key', 'winding_key', 0.2);
  tick(world);
  expectSeat(world, faulty, sockets.get('drive') as Entity);
  expectSeat(world, key, sockets.get('key_seat') as Entity);
  key.addComponent(WindKey, { axis: [0, 0, 1], maxUnits: 8 });
  run(world, 20);

  const plaque = new Mesh();
  plaque.name = 'UI_Run';
  scene.add(plaque);
  plaque.position.set(-0.06, 0.04, 0);
  plaque.updateMatrixWorld(true);
  const clicks: string[] = [];
  plaque.addEventListener('click', () => clicks.push('UI_Run'));
  const view: BenchView = { sockets: () => sockets, pressables: () => [{ name: 'UI_Run', active: true, object: plaque }] };

  const px = (o: Entity | Object3D): { x: number; y: number } => {
    const object = (o as Entity).object3D ?? (o as Object3D);
    return toScreen(object.getWorldPosition(new Vector3()), camera, W, H, { x: 0, y: 0 });
  };
  return { world, scene, camera, sockets, view, faulty, fix, decoy, key, plaque, clicks, px, socketNode: h.nodes };
}

function expectSeat(world: World, part: Entity, socket: Entity): void {
  if (!seatNow(world, part, socket)) throw new Error('the rig could not seat its part');
  if (!part.hasComponent(SnappedTo)) throw new Error('not seated');
}
