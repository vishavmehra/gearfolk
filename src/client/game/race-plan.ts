// Today's `Challenge` as a bench: which parts start where, which sockets the player may change, what the tray holds, and what the finish
// request names. Pure (no ECS, no IWSDK), so Vitest holds it to the real blueprints; `Gameplay.startRace` is the one caller.
//
// A repair is the machine as it stood with one wrong part in it (`repairStart`); the race adds the tray the generator chose (the fix, the
// in-band alternatives, the decoys) and the set of sockets that are unlocked. Everything else on the bench is part of the machine: its
// parts are seated for the player and cannot be pulled.

import { getBlueprint, repairStart, unmetDependencies } from '../../shared/content/blueprints';
import type { Assembly, MachineBlueprint, StagesPlan } from '../../shared/content/blueprints';
import { requirePart } from '../../shared/content/parts';
import type { RepairDef, RepairId } from '../../shared/game/content';
import type { Challenge } from '../../shared/api';
import { planBuild } from '../world/build-plan';
import type { BuildPlan } from '../world/build-plan';

/** The bench a challenge starts. */
export interface RacePlan {
  readonly blueprint: MachineBlueprint;
  /** The socket holding the faulty part. */
  readonly faultySocket: string;
  /** The machine as it starts: the intended build with the faulty part in its socket (hardware included). */
  readonly start: Assembly;
  /** The sockets the player may change; the finish request names only these. */
  readonly unlocked: ReadonlySet<string>;
  /** Every seated socket that is not unlocked: its part is the machine's own and is locked in place. */
  readonly locked: ReadonlySet<string>;
  /** Every tray part id, one entry per piece (quantity expanded), in the generator's order. */
  readonly trayIds: readonly string[];
  /** The distinct part ids in the tray. */
  readonly trayParts: ReadonlySet<string>;
  /** What to spawn and seat: `planBuild`'s answer with the race's own tray in place of the repair's single fix. */
  readonly build: BuildPlan;
  /** A Sunday Grand Build only: the stages it is built in, one open at a time (`game/grand-plan.ts`). A repair has none. */
  readonly stages?: StagesPlan;
}

/**
 * The repair a challenge is, in the shape `planBuild` takes. Its `id` and `letterId` are placeholders: nothing reads them. `socketId` names the faulty socket: a machine
 * that holds the same part twice (the Clock Tower's 10-tooth gear) cannot be told from the part alone, and `repairStart` reads it from here.
 */
export function repairOf(challenge: Challenge, blueprint: MachineBlueprint): RepairDef & { readonly socketId: string } {
  return {
    socketId: challenge.faultySocket,
    id: 'race' as RepairId,
    blueprintId: challenge.machine,
    letterId: 'letter_1',
    faultyPartId: challenge.faultyPartId,
    correctPartId: blueprint.intended[challenge.faultySocket],
    symptom: challenge.symptom,
  };
}

/**
 * Plans the bench. `socketCount` is how many sockets the housing GLB gives and `hasSocket` says which blueprint socket one of them is
 * (both from the spawned machine). Throws, naming the challenge, when it cannot be a bench: an unknown machine or part, a faulty socket
 * the blueprint does not have, or an unlocked socket that is not on the blueprint.
 */
export function planRace(challenge: Challenge, socketCount: number, hasSocket: (socketId: string) => boolean): RacePlan {
  const blueprint = getBlueprint(challenge.machine);
  if (!blueprint) throw new Error(`race ${challenge.day}: unknown machine "${challenge.machine}"`);
  if (blueprint.intended[challenge.faultySocket] === undefined) throw new Error(`race ${challenge.day}: "${challenge.faultySocket}" is not a socket of ${blueprint.id}`);
  for (const id of challenge.unlocked) if (blueprint.intended[id] === undefined) throw new Error(`race ${challenge.day}: unlocked socket "${id}" is not a socket of ${blueprint.id}`);
  const repair = repairOf(challenge, blueprint);
  const start = repairStart(repair);
  if (!start) throw new Error(`race ${challenge.day}: "${repair.correctPartId}" does not sit in exactly one socket of ${blueprint.id}`);
  const trayIds: string[] = [];
  for (const entry of challenge.tray) {
    requirePart(entry.partId); // throws for an unknown id
    for (let i = 0; i < entry.quantity; i++) trayIds.push(entry.partId);
  }
  const planned = planBuild(blueprint, repair, socketCount, hasSocket);
  const spawnIds = [...trayIds.filter((id) => requirePart(id).grab.enabled), ...planned.seatNow.map(([, partId]) => partId)];
  const unlocked = new Set(challenge.unlocked);
  const locked = new Set(Object.keys(start.assembly).filter((id) => !unlocked.has(id)));
  return {
    blueprint,
    faultySocket: challenge.faultySocket,
    start: start.assembly,
    unlocked,
    locked,
    trayIds,
    trayParts: new Set(trayIds),
    build: { ...planned, trayIds, spawnIds, handBuilt: true },
  };
}

/**
 * The finish request's `build`: the unlocked sockets whose part is not the one they started with, socket id to part id. A socket the player
 * did not change is absent (so the unit's own parts, put back where they were, are never claimed as tray parts), a socket outside the
 * unlocked set is never named, and an empty socket is absent.
 */
export function finishBuild(plan: Pick<RacePlan, 'start' | 'unlocked'>, assembly: Assembly): Record<string, string> {
  const build: Record<string, string> = {};
  for (const socket of plan.unlocked) {
    const part = assembly[socket];
    if (part !== undefined && part !== plan.start[socket]) build[socket] = part;
  }
  return build;
}

/**
 * The sockets the next wave of the settle puts a part in: empty, the blueprint's socket on this machine, everything it stands on already seated, and the part the
 * start holds there lying loose (`looseIds`: the ids of the parts nobody holds). Once the race has begun (`wide` false) only the machine's own sockets go back:
 * a part the player pulled out of an unlocked socket stays out. Socket id and part id, in blueprint order.
 */
export function settleWave(
  plan: Pick<RacePlan, 'blueprint' | 'start' | 'locked'>,
  assembly: Assembly,
  looseIds: readonly string[],
  hasSocket: (socketId: string) => boolean,
  wide: boolean,
): Array<[socketId: string, partId: string]> {
  return Object.entries(plan.start).filter(
    ([id, partId]) => (wide || plan.locked.has(id)) && assembly[id] === undefined && hasSocket(id) && unmetDependencies(plan.blueprint, assembly, id).length === 0 && looseIds.includes(partId),
  );
}

/** "spur_gear" as "Spur gear": what the sheet calls a socket the player may change. */
const roleName = (family: string): string => {
  const words = family.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The blueprint sheet's slots for the race. A socket the machine owns is named by the part that belongs there, as in the story; a socket the player may change
 * is named by its role ("Spring", "Spur gear"), because the part's own name is the answer; a Grand Build has no answer to hide, so every slot is named by its part. Hardware is not a slot.
 */
export function sheetSlots(plan: Pick<RacePlan, 'blueprint' | 'unlocked' | 'stages'>): Array<{ id: string; label: string }> {
  return plan.blueprint.sockets
    .filter((s) => s.family !== 'fastener')
    .map((s) => {
      const part = requirePart(plan.blueprint.intended[s.id]);
      return { id: s.id, label: plan.unlocked.has(s.id) && plan.stages === undefined ? roleName(part.family) : part.name };
    });
}
