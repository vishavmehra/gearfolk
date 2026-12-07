// `?debug` only: where the bench's parts, sockets and plaques are on the screen, so a browser test can aim a finger at them. It reads; it never acts
// (a test that bypassed the touch path would prove nothing about it).

import type { Entity, Object3D, World } from '@iwsdk/core';
import { Vector3 } from 'three';
import type { Mesh } from 'three';
import { SnapPart, Socket } from '../world/interaction/components.js';
import { STAGE_NODE_ID } from '../world/stage.js';
import { entitiesWith, partIdOf, seatedIn } from '../touch/executor.js';
import type { BenchView } from '../touch/executor.js';
import { pointOn, targetCentre, targetSize } from '../touch/pick.js';

/** A point on the page, CSS pixels. */
export type Px = { x: number; y: number };
/** The size of a tap target, CSS pixels. */
export type Size = { w: number; h: number };

export interface BenchProbe {
  /** Every part on the bench: its id, the socket it is seated in (null: loose in the tray), whether it is the machine's own, whether it is on show (a Grand Build keeps the later stages' parts hidden), where a finger lands on it and how big its tap target is. */
  parts(): Array<{ partId: string; socket: string | null; locked: boolean; visible: boolean; at: Px; size: Size }>;
  /** Every socket of the machine: its blueprint id, the part in it (an id) or null, whether it takes a part now (a Grand Build opens one stage at a time), where it is and how big its tap target is. */
  sockets(): Array<{ id: string; occupant: string | null; armed: boolean; at: Px; size: Size }>;
  /** The 3D interface's targets (the Run plaque and the rest): name, live now or not, where. */
  plaques(): Array<{ name: string; active: boolean; at: Px }>;
  /** The machine as it is on the screen: the box round its housing and every seated part's meshes, CSS pixels, or null with nothing seated (the framing tests measure it). */
  machineBox(): { x0: number; y0: number; x1: number; y1: number } | null;
}

const _p = new Vector3();

export function benchProbe(world: World, view: BenchView, machine?: string): BenchProbe {
  /** The middle of the thing's tap target, where the touch layer reckons it to be (not its origin: a key's origin is not the middle of the key). */
  const at = (object: Object3D | undefined): Px => {
    const c = object ? targetCentre(object, world.camera, window.innerWidth, window.innerHeight) : null;
    return { x: Math.round(c?.x ?? -1), y: Math.round(c?.y ?? -1) };
  };
  const sizeOf = (object: Object3D | undefined): Size => {
    const s = object ? targetSize(object, world.camera, window.innerWidth, window.innerHeight) : null;
    return { w: Math.round(s?.w ?? 0), h: Math.round(s?.h ?? 0) };
  };
  const shown = (object: Object3D | undefined): boolean => {
    for (let o: Object3D | null = object ?? null; o; o = o.parent) if (!o.visible) return false;
    return object !== undefined;
  };
  return {
    parts: () => {
      const all = entitiesWith(world, SnapPart);
      const objects = all.flatMap((e: Entity) => (e.object3D ? [e.object3D] : []));
      return all.map((e: Entity) => {
        // Parts a few pixels apart overlap: aim at a point where this one is what the finger is on (its box's middle may be over its neighbour).
        const on = e.object3D ? pointOn(e.object3D, objects, world.camera, window.innerWidth, window.innerHeight) : null;
        return {
          partId: partIdOf(e),
          socket: seatedIn(e, view.sockets()),
          locked: e.object3D?.userData.gfLocked === true,
          visible: shown(e.object3D ?? undefined),
          at: on ? { x: Math.round(on.x), y: Math.round(on.y) } : at(e.object3D ?? undefined),
          size: sizeOf(e.object3D ?? undefined),
        };
      });
    },
    sockets: () =>
      [...view.sockets()].map(([id, e]) => {
        const occupant = e.getValue(Socket, 'occupant') as Entity | null | undefined;
        const node = e.getValue(Socket, 'node') as Object3D | undefined;
        return { id, occupant: occupant ? partIdOf(occupant) : null, armed: e.getValue(Socket, 'armed') !== false, at: at(node), size: sizeOf(node) };
      }),
    plaques: () => [...view.pressables()].map((p) => ({ name: p.name, active: p.active, at: at(p.object) })),
    machineBox: () => {
      // The true silhouette: every vertex of every visible mesh of the housing (the stage's group named for the machine) and of the seated parts, projected (a box's corners would overstate it).
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      const roots = entitiesWith(world, SnapPart).flatMap((e: Entity) => (e.object3D && seatedIn(e, view.sockets()) !== null ? [e.object3D] : []));
      const housing = machine ? world.getSceneObject(STAGE_NODE_ID)?.getObjectByName(machine) : undefined;
      if (housing) roots.push(housing);
      for (const root of roots) {
        root.updateWorldMatrix(true, true);
        root.traverseVisible((o) => {
          const position = (o as Mesh).geometry?.getAttribute('position');
          if (!position || o.userData.gfProxy !== undefined) return;
          for (let i = 0; i < position.count; i++) {
            _p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).project(world.camera);
            const [sx, sy] = [((_p.x + 1) / 2) * window.innerWidth, ((1 - _p.y) / 2) * window.innerHeight];
            [x0, y0, x1, y1] = [Math.min(x0, sx), Math.min(y0, sy), Math.max(x1, sx), Math.max(y1, sy)];
          }
        });
      }
      return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
    },
  };
}
