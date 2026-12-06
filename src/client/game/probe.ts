// `?debug` only: where the bench's parts, sockets and plaques are on the screen, so a browser test can aim a finger at them. It reads; it never acts
// (a test that bypassed the touch path would prove nothing about it).

import type { Entity, Object3D, World } from '@iwsdk/core';
import { SnapPart, Socket } from '../world/interaction/components.js';
import { entitiesWith, partIdOf, seatedIn } from '../touch/executor.js';
import type { BenchView } from '../touch/executor.js';
import { pointOn, targetCentre } from '../touch/pick.js';

/** A point on the page, CSS pixels. */
export type Px = { x: number; y: number };

export interface BenchProbe {
  /** Every part on the bench: its id, the socket it is seated in (null: loose in the tray), whether it is the machine's own, and where a finger lands on it. */
  parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>;
  /** Every socket of the machine: its blueprint id, the part in it (an id) or null, and where it is. */
  sockets(): Array<{ id: string; occupant: string | null; at: Px }>;
  /** The 3D interface's targets (the Run plaque and the rest): name, live now or not, where. */
  plaques(): Array<{ name: string; active: boolean; at: Px }>;
}

export function benchProbe(world: World, view: BenchView): BenchProbe {
  /** The middle of the thing's tap target, where the touch layer reckons it to be (not its origin: a key's origin is not the middle of the key). */
  const at = (object: Object3D | undefined): Px => {
    const c = object ? targetCentre(object, world.camera, window.innerWidth, window.innerHeight) : null;
    return { x: Math.round(c?.x ?? -1), y: Math.round(c?.y ?? -1) };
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
          at: on ? { x: Math.round(on.x), y: Math.round(on.y) } : at(e.object3D ?? undefined),
        };
      });
    },
    sockets: () =>
      [...view.sockets()].map(([id, e]) => {
        const occupant = e.getValue(Socket, 'occupant') as Entity | null | undefined;
        return { id, occupant: occupant ? partIdOf(occupant) : null, at: at(e.getValue(Socket, 'node') as Object3D | undefined) };
      }),
    plaques: () => [...view.pressables()].map((p) => ({ name: p.name, active: p.active, at: at(p.object) })),
  };
}
