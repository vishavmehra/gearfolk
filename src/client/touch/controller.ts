// The touch controller: DOM pointer events on the canvas -> what is under them -> a decision -> the executor -> the command bus.
// One path for a finger, a pen and a mouse (pointer events cover all three). It replaces IWSDK's own forwarding of canvas pointer events and the
// grab components of the parts, so nothing else acts on the same press.
//
//   tap a seated part        pulls it out (and it goes home to its tray place)
//   tap a tray part          chooses it: it glows and the sockets that take it show a ring
//   tap a socket             seats the chosen part there (`seatNow`); a socket that cannot take it is a `rejected`
//   drag a tray part         carries it on a plane over the bench; near a socket that takes it, it is drawn to the socket; let go to seat it, or it goes home
//   drag a seated part       pulls it out and carries it on
//   drag round the key       winds it, one unit for each quarter turn; turning back earns nothing
//   tap the seated key       winds one unit
//   tap a 3D plaque          clicks it, like a ray does (Run, X-ray and Helper are also commands)

import { CanvasPointerSystem, createSystem, Grabbed } from '@iwsdk/core';
import type { Entity, Object3D, World } from '@iwsdk/core';
import { Color, DoubleSide, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import { GrabFeedbackSystem } from '../world/grab-feedback';
import { GrabModeSystem } from '../world/grab-mode';
import { SnapPart, SnappedTo, Socket, WindKey } from '../world/interaction/components';
import { WindSystem } from '../world/interaction/wind-system';
import { isXRayLensOn } from '../world/interaction/xray-state';
import { MAX_WIND_UNITS } from '../world/interaction/wind';
import { commands, stamp } from './commands';
import type { CommandBody, Executor } from './commands';
import { BenchExecutor, entitiesWith, partIdOf, seatedIn, socketStatus } from './executor';
import type { BenchView } from './executor';
import { CircleWind, PointerGesture } from './gesture';
import { gatherHits, toScreen } from './pick';
import type { PickItems } from './pick';
import { commandOf, plaqueCommand, resolveDown, resolvePointer } from './resolve';
import type { Action, DownTarget, Hit } from './resolve';

export interface TouchOptions {
  /** The element that gets the pointer events; the renderer's canvas by default. */
  canvas?: HTMLElement;
  /** Keeps the 2D page drawing (the render budget's `wake`). Called on every pointer event and while a ring pulses. */
  wake?: () => void;
  /** `prefers-reduced-motion`: the rings do not pulse. */
  reducedMotion?: boolean;
}

export interface Touch {
  /** Performs recorded commands (replay, gallery) through the same paths a tap uses, without putting them on the bus. */
  readonly executor: Executor;
  /** Applies a command and, when it took effect, puts it on the bus stamped with the race clock: what a tap does, for other UI (the HUD's Run medallion) to share. */
  perform(body: CommandBody): boolean;
  /** The tray part the player has chosen, or null. */
  selected(): string | null;
  dispose(): void;
}

/** A part follows the finger this far above the bench so it clears the machine, metres. */
const CARRY_LIFT_M = 0.025;
/** A carried part is drawn to a socket that takes it when the finger is within this many CSS pixels of it. */
const MAGNET_PX = 38;

const RING_COLOR = new Color('#FFC66D');
const SELECTED_GLOW = 0.8;

type Mode =
  | { kind: 'none' }
  | { kind: 'carry'; part: Entity; offset: Vector3; planeY: number; sockets: Array<{ id: string; node: Object3D }> }
  | { kind: 'wind'; key: Entity; circle: CircleWind; sent: number };

interface Press {
  id: number;
  gesture: PointerGesture;
  target: DownTarget;
  hits: Hit[];
  mode: Mode;
}

const ticks = new WeakMap<World, (dt: number) => void>();

/** Calls the controller's per-frame work (the pulse of the rings). Registered by `installTouch`. */
class TouchSystem extends createSystem({}) {
  update(dt: number): void {
    ticks.get(this.world)?.(dt);
  }
}

/**
 * Takes the pointer for the bench: touch, pen and mouse all act through the executor and report on the command bus. Call it once, after the
 * interaction systems, `GrabModeSystem` and `GrabFeedbackSystem` exist and the bench's machine is known to `view`.
 */
export function installTouch(world: World, view: BenchView, options: TouchOptions = {}): Touch {
  const canvas = options.canvas ?? world.renderer.domElement;
  const executor = new BenchExecutor(world, view);
  const reduced = options.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const wake = (): void => options.wake?.();

  const canvasPointer = world.getSystem(CanvasPointerSystem);
  const forwarded = canvasPointer?.config.enabled.peek() ?? false;
  if (canvasPointer) canvasPointer.config.enabled.value = false; // this controller owns the pointer; IWSDK's forwarding would click the plaques twice
  world.getSystem(GrabModeSystem)?.useTouch();
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.setProperty('-webkit-tap-highlight-color', 'transparent');

  let selected: Entity | null = null;
  let press: Press | null = null;
  let clock = 0;
  const rings = new Map<Entity, Mesh>();
  const ringGeometry = new RingGeometry(0.011, 0.0155, 28);
  const ringMaterial = new MeshBasicMaterial({ color: RING_COLOR, transparent: true, opacity: 0.95, side: DoubleSide, depthTest: false, depthWrite: false });

  // ---- the bench as the picker sees it -------------------------------------------------------------------------------

  const sockets = (): ReadonlyMap<string, Entity> => view.sockets();

  const items = (): PickItems => {
    const map = sockets();
    const parts: PickItems['parts'][number][] = [];
    for (const e of entitiesWith(world, SnapPart)) {
      const object = e.object3D;
      if (!object || !visible(object) || e.hasComponent(Grabbed)) continue;
      const socket = seatedIn(e, map);
      if (e.hasComponent(SnappedTo) && socket === null) continue; // seated somewhere that is not this machine
      if (isLocked(object) && !e.hasComponent(WindKey)) continue; // the machine's own part: nothing to pull, and one target fewer on a crowded phone screen
      parts.push({ partId: partIdOf(e), socket, key: e.hasComponent(WindKey), object, ref: e.index });
    }
    const nodes: PickItems['sockets'][number][] = [];
    for (const [id, entity] of map) {
      if (entity.getValue(Socket, 'occupant')) continue; // a socket with a part in it takes nothing: a tap there is a tap on the part
      if (entity.getValue(Socket, 'armed') === false) continue; // not open yet (a Grand Build's later stages): nothing to tap, and one target fewer on a crowded phone screen
      const node = entity.getValue(Socket, 'node') as Object3D | undefined;
      if (node) nodes.push({ id, object: node });
    }
    const plaques = [...view.pressables()].filter((p) => p.active && visible(p.object)).map((p) => ({ name: p.name, object: p.object }));
    return { parts, sockets: nodes, plaques };
  };

  const point = (event: PointerEvent): { x: number; y: number; w: number; h: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top, w: r.width, h: r.height };
  };

  /** The part entity with `partId` that is seated in `socket` (null: lying loose); `ref` picks between parts that share an id. */
  const partEntity = (partId: string, socket: string | null, ref?: number): Entity | undefined => {
    const map = sockets();
    const found = entitiesWith(world, SnapPart).filter((e) => partIdOf(e) === partId && seatedIn(e, map) === socket);
    return found.find((e) => e.index === ref) ?? found[0];
  };

  // ---- the chosen part and its rings -------------------------------------------------------------------------------

  const clearSelection = (): void => {
    if (selected) world.getSystem(GrabFeedbackSystem)?.highlight(selected, 0);
    selected = null;
    for (const ring of rings.values()) ring.removeFromParent();
    rings.clear();
    wake();
  };

  const choose = (part: Entity): void => {
    clearSelection();
    selected = part;
    world.getSystem(GrabFeedbackSystem)?.highlight(part, SELECTED_GLOW);
    for (const [, socket] of sockets()) {
      if (socketStatus(socket, part) !== 'valid') continue;
      const node = socket.getValue(Socket, 'node') as Object3D | undefined;
      if (!node) continue;
      const ring = new Mesh(ringGeometry, ringMaterial);
      ring.renderOrder = 999;
      ring.name = 'TouchRing';
      node.getWorldPosition(ring.position);
      ring.quaternion.copy(world.camera.quaternion); // the camera never moves on the 2D page: the ring faces it once
      world.scene.add(ring);
      rings.set(socket, ring);
    }
    wake();
  };

  const perform = (body: CommandBody, part?: Entity): boolean => {
    const cmd = stamp(body);
    if (!executor.apply(cmd, part)) return false;
    commands.emit(cmd);
    return true;
  };

  // ---- taps ---------------------------------------------------------------------------------------------------------

  const selectedId = (): string | null => (selected && selected.active && !selected.hasComponent(SnappedTo) ? partIdOf(selected) : null);

  /** Marks each socket hit with whether the chosen part fits it now. */
  const fitted = (hits: readonly Hit[]): Hit[] => {
    const map = sockets();
    return hits.map((h) => {
      const entity = h.kind === 'socket' && selected ? map.get(h.socket) : undefined;
      return entity && selected ? { ...h, fits: socketStatus(entity, selected) === 'valid' } : h;
    });
  };

  const tap = (hits: readonly Hit[]): void => {
    if (selected && (!selected.active || selected.hasComponent(SnappedTo))) clearSelection(); // placed by the Helper, or gone
    const action: Action = resolvePointer(fitted(hits), selectedId());
    switch (action.type) {
      case 'press': {
        const body = plaqueCommand(action.name, isXRayLensOn());
        if (body) perform(body);
        else executor.press(action.name);
        break;
      }
      case 'select': {
        const part = partEntity(action.partId, null, action.ref);
        if (part) choose(part);
        break;
      }
      case 'clear':
        clearSelection();
        break;
      case 'seat':
        if (perform(commandOf(action) as CommandBody, selected ?? undefined)) clearSelection();
        break;
      case 'pull':
        if (perform(commandOf(action) as CommandBody)) clearSelection();
        break;
      case 'wind':
        perform(commandOf(action) as CommandBody);
        break;
      default:
        break;
    }
    wake();
  };

  // ---- drags --------------------------------------------------------------------------------------------------------

  const ray = new Vector3();
  const origin = new Vector3();
  const _at = new Vector3();
  const _screen = { x: 0, y: 0 };

  /** Where the pointer's ray meets the horizontal plane `y`, or null when the ray does not point down at it. */
  const onPlane = (x: number, y: number, w: number, h: number, planeY: number, out: Vector3): Vector3 | null => {
    const cam = world.camera;
    cam.getWorldPosition(origin);
    ray.set((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(cam).sub(origin).normalize();
    if (Math.abs(ray.y) < 1e-6) return null;
    const t = (planeY - origin.y) / ray.y;
    return t > 0 ? out.copy(origin).addScaledVector(ray, t) : null;
  };

  const place = (part: Entity, world3: Vector3): void => {
    const object = part.object3D;
    if (!object?.parent) return;
    object.position.copy(object.parent.worldToLocal(_at.copy(world3)));
  };

  const beginDrag = (p: Press, x: number, y: number, w: number, h: number): void => {
    const target = p.target;
    if (!target) return;
    if (target.type === 'key') {
      const key = partEntity(target.partId, target.socket, target.ref);
      const object = key?.object3D;
      if (!key || !object) return;
      const centre = toScreen(object.getWorldPosition(new Vector3()), world.camera, w, h, _screen);
      const circle = new CircleWind(centre.x, centre.y, key.getValue(WindKey, 'units') ?? 0, key.getValue(WindKey, 'maxUnits') ?? MAX_WIND_UNITS);
      circle.update(p.gesture.startX, p.gesture.startY); // the angle the finger started at
      p.mode = { kind: 'wind', key, circle, sent: 0 };
      drag(p, x, y, w, h);
      return;
    }
    const part = partEntity(target.partId, target.socket, target.ref);
    if (!part?.object3D) return;
    if (target.socket !== null && !perform({ kind: 'pull', partId: target.partId, socket: target.socket }, part)) return;
    clearSelection();
    const object = part.object3D;
    const start = object.getWorldPosition(new Vector3());
    const hit = onPlane(p.gesture.startX, p.gesture.startY, w, h, start.y, new Vector3());
    const offset = hit ? start.clone().sub(hit) : new Vector3();
    const open: Array<{ id: string; node: Object3D }> = [];
    for (const [id, socket] of sockets()) {
      const node = socket.getValue(Socket, 'node') as Object3D | undefined;
      if (node && socketStatus(socket, part) === 'valid') open.push({ id, node });
    }
    part.addComponent(Grabbed); // the snap system now previews sockets for it, and the glow follows
    p.mode = { kind: 'carry', part, offset, planeY: start.y + CARRY_LIFT_M, sockets: open };
    drag(p, x, y, w, h);
  };

  const drag = (p: Press, x: number, y: number, w: number, h: number): void => {
    const mode = p.mode;
    if (mode.kind === 'carry') {
      let best: Object3D | null = null;
      let bestPx = MAGNET_PX;
      for (const s of mode.sockets) {
        toScreen(s.node.getWorldPosition(_at), world.camera, w, h, _screen);
        const d = Math.hypot(_screen.x - x, _screen.y - y);
        if (d < bestPx) {
          best = s.node;
          bestPx = d;
        }
      }
      if (best) {
        place(mode.part, best.getWorldPosition(new Vector3()));
        return;
      }
      const hit = onPlane(x, y, w, h, mode.planeY, new Vector3());
      if (hit) place(mode.part, hit.add(mode.offset));
    } else if (mode.kind === 'wind') {
      const gained = mode.circle.update(x, y);
      if (gained > 0) {
        mode.sent += world.getSystem(WindSystem)?.addUnits(mode.key, gained, 'right', false) ?? 0;
      }
    }
  };

  const endPress = (p: Press): void => {
    const mode = p.mode;
    if (mode.kind === 'carry') {
      mode.part.removeComponent(Grabbed); // SocketSnapSystem seats it, rejects it, or GrabFeedbackSystem takes it home
      const socket = seatedIn(mode.part, sockets());
      if (socket !== null) commands.emit(stamp({ kind: 'seat', partId: partIdOf(mode.part), socket }));
    } else if (mode.kind === 'wind' && mode.sent > 0) {
      world.getSystem(WindSystem)?.endWind(mode.key, mode.sent, 'right');
      commands.emit(stamp({ kind: 'wind', units: mode.sent }));
    }
    p.mode = { kind: 'none' };
  };

  // ---- pointer events -----------------------------------------------------------------------------------------------

  const onDown = (event: PointerEvent): void => {
    if (press || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    wake();
    const { x, y, w, h } = point(event);
    const hits = gatherHits(items(), world.camera, w, h, x, y);
    press = { id: event.pointerId, gesture: new PointerGesture(x, y, event.timeStamp), target: resolveDown(hits), hits, mode: { kind: 'none' } };
    canvas.setPointerCapture?.(event.pointerId);
  };

  const onMove = (event: PointerEvent): void => {
    if (!press || event.pointerId !== press.id) return;
    wake();
    const { x, y, w, h } = point(event);
    if (press.gesture.move(x, y)) beginDrag(press, x, y, w, h);
    else if (press.gesture.isDrag) drag(press, x, y, w, h);
  };

  const finish = (event: PointerEvent, cancelled: boolean): void => {
    if (!press || event.pointerId !== press.id) return;
    const p = press;
    press = null;
    wake();
    canvas.releasePointerCapture?.(event.pointerId);
    endPress(p);
    if (!cancelled && p.gesture.end(event.timeStamp) === 'tap') tap(p.hits);
  };
  const onUp = (event: PointerEvent): void => finish(event, false);
  const onCancel = (event: PointerEvent): void => finish(event, true);

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);

  // ---- per-frame: the pulse of the rings ----------------------------------------------------------------------------

  ticks.set(world, (dt) => {
    clock += dt;
    if (rings.size === 0) return;
    const s = reduced ? 1 : 1 + 0.18 * Math.sin(clock * 6);
    for (const ring of rings.values()) {
      ring.scale.setScalar(s);
      ring.quaternion.copy(world.camera.quaternion);
    }
    wake();
  });
  if (!world.hasSystem(TouchSystem)) world.registerSystem(TouchSystem, { priority: 11 });

  return {
    executor,
    perform: (body) => perform(body),
    selected: selectedId,
    dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      if (press) endPress(press);
      press = null;
      clearSelection();
      ringGeometry.dispose();
      ringMaterial.dispose();
      ticks.delete(world);
      if (canvasPointer) canvasPointer.config.enabled.value = forwarded;
    },
  };
}

/** The machine's own part (`Gameplay.lockPart` marks it): it stays where it is. Its winding key is the one thing a hand still does to it (wind). */
const isLocked = (object: Object3D): boolean => object.userData.gfLocked === true;

/** Is the object and every ancestor visible: a hidden plaque or a part of a hidden panel is not a target. */
function visible(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}
