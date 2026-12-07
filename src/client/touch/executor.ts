// The executor: performs a Command on the live bench by ids, through the game's own paths and nothing else (contract C-CMD).
//   seat   -> seatNow (emits `snapped`), or `rejected` when the socket cannot take the part
//   pull   -> removes SnappedTo (SocketSnapSystem emits `unsnapped`), then the part goes home to its tray place
//   wind   -> WindSystem.addUnits (emits `wind` / `windEnd`)
//   xray   -> the lens flag (XRaySystem emits `xray`)
//   run, helper -> a click on the 3D plaque, which is what a hand or a tap does
// The touch controller uses it for every tap and drag, and a replay or a gallery can feed it a recorded list the same way.

import type { Entity, Object3D, World } from '@iwsdk/core';
import { Grabbed } from '@iwsdk/core';
import { GrabFeedbackSystem } from '../world/grab-feedback';
import { SnapPart, SnappedTo, Socket, WindKey } from '../world/interaction/components';
import { interactionIntents } from '../world/interaction/intents';
import { seatNow } from '../world/interaction/seat-now';
import { NO_PART, statusOf } from '../world/interaction/snap';
import type { SnapStatus } from '../world/interaction/snap';
import { WindSystem } from '../world/interaction/wind-system';
import { setXRayLens } from '../world/interaction/xray-state';
import type { Command, Executor } from './commands';

/** One pointer target of the 3D interface (`FlowUi.pressables()` has this shape). */
export interface Pressable {
  name: string;
  active: boolean;
  object: Object3D;
}

/** What the touch layer needs to know about the game: the socket ids of the machine on the bench and the interface's targets. The race controller supplies it. */
export interface BenchView {
  /** Blueprint socket id to the socket's entity, for the machine on the bench (`Build.machine.sockets`). */
  sockets(): ReadonlyMap<string, Entity>;
  /** The 3D interface's pointer targets (`FlowUi.pressables()`). */
  pressables(): Iterable<Pressable>;
}

/** Every live entity that carries all of `components`. The query is registered once and shared. */
export function entitiesWith(world: World, ...components: Parameters<World['queryManager']['registerQuery']>[0]['required']): Entity[] {
  return [...world.queryManager.registerQuery({ required: components }).entities].filter((e) => e.active);
}

export const partIdOf = (part: Entity): string => (part.getValue(SnapPart, 'partId') as string | undefined) ?? '';

/** What releasing `part` at `socket` would do: the same rule the snap system applies (`valid`, `family`, `occupied`, `order`). */
export function socketStatus(socket: Entity, part: Entity): SnapStatus {
  const occupant = socket.getValue(Socket, 'occupant') as Entity | null | undefined;
  return statusOf(
    {
      x: 0,
      y: 0,
      z: 0,
      accepts: (socket.getValue(Socket, 'accepts') as string[] | undefined) ?? [],
      occupant: occupant ? occupant.index : NO_PART,
      armed: socket.getValue(Socket, 'armed') as boolean,
    },
    { x: 0, y: 0, z: 0, id: partIdOf(part), family: (part.getValue(SnapPart, 'family') as string | undefined) ?? '', key: part.index },
  );
}

/** The socket id (blueprint) a part is seated in, or null when it is not seated on this bench. */
export function seatedIn(part: Entity, sockets: ReadonlyMap<string, Entity>): string | null {
  const socket = part.hasComponent(SnappedTo) ? (part.getValue(SnappedTo, 'socket') as Entity | null) : null;
  if (!socket) return null;
  for (const [id, entity] of sockets) if (entity === socket) return id;
  return null;
}

export class BenchExecutor implements Executor {
  constructor(
    private readonly world: World,
    private readonly view: BenchView,
  ) {}

  /** `part` says which part when several share an id (the one the player chose); it is only a preference, the ids in `cmd` decide. */
  apply(cmd: Command, part?: Entity): boolean {
    switch (cmd.kind) {
      case 'seat':
        return this.seat(cmd.partId, cmd.socket, part);
      case 'pull':
        return this.pull(cmd.partId, cmd.socket, part);
      case 'wind':
        return this.wind(cmd.units);
      case 'xray':
        setXRayLens(cmd.on);
        return true;
      case 'run':
        return this.press('UI_Run');
      case 'helper':
        return this.press('UI_Helper');
      default:
        return false;
    }
  }

  /** Clicks the 3D plaque named `name`, if it answers right now: what a ray or a poke does. */
  press(name: string): boolean {
    for (const p of this.view.pressables()) {
      if (p.name !== name || !p.active) continue;
      p.object.dispatchEvent({ type: 'click', object: p.object } as never);
      return true;
    }
    return false;
  }

  private seat(partId: string, socketId: string, prefer?: Entity): boolean {
    const socket = this.view.sockets().get(socketId);
    if (!socket) return false;
    const loose = entitiesWith(this.world, SnapPart).filter((e) => partIdOf(e) === partId && !e.hasComponent(SnappedTo) && !e.hasComponent(Grabbed));
    const part = prefer && loose.includes(prefer) ? prefer : loose[0];
    if (!part) return false;
    // `seatNow` is the game's own put-in and takes no notice of the stage a Grand Build has open: a hand does, so a socket that is not armed yet refuses the part here.
    const reason = socketStatus(socket, part);
    if (reason !== 'order' && seatNow(this.world, part, socket)) return true;
    // seatNow says no and nothing more: a wrong socket is the player's mistake, so the game hears it as a release there (the bonk, the Helper's count).
    if (reason !== 'valid') {
      interactionIntents.emit({ type: 'rejected', part, socket, socketName: socket.getValue(Socket, 'name') as string, partId, reason });
    }
    return false;
  }

  private pull(partId: string, socketId: string, prefer?: Entity): boolean {
    const socket = this.view.sockets().get(socketId);
    if (!socket) return false;
    const seated = entitiesWith(this.world, SnapPart, SnappedTo).filter((e) => partIdOf(e) === partId && e.getValue(SnappedTo, 'socket') === socket);
    const part = prefer && seated.includes(prefer) ? prefer : seated[0];
    if (!part || part.object3D?.userData.gfLocked === true) return false; // a locked part is the machine's own: a replay cannot pull it either
    part.removeComponent(SnappedTo); // SocketSnapSystem frees the socket and emits `unsnapped`
    this.world.getSystem(GrabFeedbackSystem)?.sendHome(part);
    return true;
  }

  private wind(units: number): boolean {
    const key = entitiesWith(this.world, WindKey, SnappedTo)[0];
    const system = this.world.getSystem(WindSystem);
    return key !== undefined && system !== undefined && system.addUnits(key, units) > 0;
  }
}
