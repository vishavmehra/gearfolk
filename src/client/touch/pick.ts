// Finds what is under a pointer, in screen space. A part is 1 to 3 cm, 10 to 30 pixels on a phone: a fingertip cannot hit it, so every target is
// its projected box grown to at least 44 CSS pixels (the touch-target floor), and a tap a little outside it still counts. Three.js only, no ECS.

import { Box3, Vector3 } from 'three';
import type { Camera, Object3D } from 'three';
import type { Hit } from './resolve';

/** The smallest a tap target is on the screen, CSS pixels (WCAG 2.2 target size, and the brief's 44 px floor). */
export const MIN_TARGET_PX = 44;
/** How far outside its target a tap still counts, CSS pixels. */
export const TAP_REACH_PX = 12;

export interface PickItems {
  /** Every part the player may touch; `socket` is the blueprint socket it is seated in, null in the tray; `key` marks the seated winding key. */
  parts: ReadonlyArray<{ partId: string; socket: string | null; key: boolean; object: Object3D; ref?: number }>;
  /** The empties of the sockets (blueprint id and the node the part lands on). */
  sockets: ReadonlyArray<{ id: string; object: Object3D }>;
  /** The pointer targets of the 3D interface that answer right now. */
  plaques: ReadonlyArray<{ name: string; object: Object3D }>;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Distance in front of the camera: nearer wins a tie. */
  depth: number;
}

const _box = new Box3();
const _v = new Vector3();
const _cam = new Vector3();

/** The screen box of an object (its world bounding box, or its position when it has no geometry), grown to the touch-target floor. Null when nothing of it is in front of the camera. */
function targetRect(object: Object3D, camera: Camera, width: number, height: number): Rect | null {
  object.updateWorldMatrix(true, true);
  _box.setFromObject(object);
  const points: Vector3[] = [];
  if (_box.isEmpty()) {
    points.push(object.getWorldPosition(new Vector3()));
  } else {
    for (const x of [_box.min.x, _box.max.x]) for (const y of [_box.min.y, _box.max.y]) for (const z of [_box.min.z, _box.max.z]) points.push(new Vector3(x, y, z));
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    _v.copy(p).project(camera);
    if (_v.z > 1) continue; // behind the camera
    const sx = ((_v.x + 1) / 2) * width;
    const sy = ((1 - _v.y) / 2) * height;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  if (!Number.isFinite(x0)) return null;
  const growX = Math.max(0, MIN_TARGET_PX - (x1 - x0)) / 2;
  const growY = Math.max(0, MIN_TARGET_PX - (y1 - y0)) / 2;
  const centre = _box.isEmpty() ? points[0] : _box.getCenter(_v.set(0, 0, 0));
  camera.getWorldPosition(_cam);
  return { x0: x0 - growX, y0: y0 - growY, x1: x1 + growX, y1: y1 + growY, depth: _cam.distanceTo(centre) };
}

const distance = (r: Rect, x: number, y: number): number => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));

/**
 * The hits under a pointer at (`x`, `y`) in the canvas's CSS pixels: every plaque, part, key and socket whose target is within `TAP_REACH_PX`,
 * nearest the camera first (the resolver breaks ties by order). `camera` needs its matrices current (the render loop keeps them).
 */
export function gatherHits(items: PickItems, camera: Camera, width: number, height: number, x: number, y: number): Hit[] {
  const found: Array<{ hit: Hit; depth: number }> = [];
  const add = (object: Object3D, make: (distPx: number) => Hit): void => {
    const rect = targetRect(object, camera, width, height);
    if (!rect) return;
    const d = distance(rect, x, y);
    if (d <= TAP_REACH_PX) found.push({ hit: make(d), depth: rect.depth });
  };
  for (const p of items.plaques) add(p.object, (d) => ({ kind: 'plaque', name: p.name, distPx: d }));
  for (const p of items.parts) {
    add(p.object, (d) =>
      p.key && p.socket !== null ? { kind: 'key', partId: p.partId, socket: p.socket, distPx: d, ref: p.ref } : { kind: 'part', partId: p.partId, socket: p.socket, distPx: d, ref: p.ref },
    );
  }
  for (const s of items.sockets) add(s.object, (d) => ({ kind: 'socket', socket: s.id, distPx: d }));
  return found.sort((a, b) => a.depth - b.depth).map((f) => f.hit);
}

/** Where a world point lands on the canvas, CSS pixels (for the winding circle's centre and the socket magnet). */
export function toScreen(point: Vector3, camera: Camera, width: number, height: number, out: { x: number; y: number }): { x: number; y: number } {
  _v.copy(point).project(camera);
  out.x = ((_v.x + 1) / 2) * width;
  out.y = ((1 - _v.y) / 2) * height;
  return out;
}
