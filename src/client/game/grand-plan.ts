// The Sunday Grand Build as a bench: all twelve big parts of the Music Box lie in their tray compartments from the start, and its seven stages open one at a time
// (`GrandStages` in world/grand-stages.ts does the opening). Pure (no ECS, no IWSDK), so Vitest holds it to the real blueprint; `Gameplay.startRace` is the one caller.

import { getBlueprint, stepState } from '../../shared/content/blueprints';
import type { Assembly, MachineBlueprint, StagesPlan } from '../../shared/content/blueprints';
import { requirePart } from '../../shared/content/parts';
import type { Challenge } from '../../shared/api';
import type { RepairSymptom } from '../../shared/game/content';
import { grandStages, grandStart, stageTitle } from '../../shared/race';
import { planBuild } from '../world/build-plan';
import type { RacePlan } from './race-plan';

/** Where a Grand Build stands, for the stage plaque and the touch layer: the stage that is open and how many parts of it are in. */
export interface GrandStageView {
  /** The open stage, 1 to `total`; `total` once every stage is built. */
  readonly stage: number;
  readonly total: number;
  /** The open stage's id and its name for the plaque ("the comb"); the last stage's while the machine is whole. */
  readonly id: string;
  readonly title: string;
  /** Parts of the open stage that are in, and how many it takes. */
  readonly done: number;
  readonly count: number;
  /** Each stage's state, in order: the pips of the plaque. */
  readonly pips: ReadonlyArray<'done' | 'open' | 'todo'>;
  /** Every stage is built: the key is next, then Run. */
  readonly complete: boolean;
  /** The sockets that take a part now (the open stage's, whose carrier and dependencies are in). */
  readonly armed: readonly string[];
  /** An Encore's plaque (`game/encore.ts`) names itself here ("Encore 2 of 3") and says what is wrong in `symptom`; a Grand Build sets neither. */
  readonly label?: string;
  readonly symptom?: RepairSymptom;
}

/** The same stage and the same progress: the plaque has nothing new to say. */
export const sameView = (a: GrandStageView | null | undefined, b: GrandStageView | null | undefined): boolean =>
  a === b ||
  (!!a && !!b && a.stage === b.stage && a.done === b.done && a.complete === b.complete && a.armed.length === b.armed.length && a.armed.every((id, i) => id === b.armed[i]));

/**
 * Plans the Grand Build bench. As on a repair day the game seats the hardware itself (`planBuild` puts every pin and screw in `fixed`); the player places the twelve
 * big parts, one stage at a time, so the tray is every one of them in stage order and the machine starts with nothing but its hardware. A big part whose socket the
 * housing does not give is the game's like any other (`fixed`) and is left out of the tray. Throws, naming the challenge, for a challenge that is not a Grand Build.
 */
export function planGrand(challenge: Challenge, socketCount: number, hasSocket: (socketId: string) => boolean): RacePlan {
  const blueprint = getBlueprint(challenge.machine);
  if (!blueprint || challenge.grand === undefined) throw new Error(`grand build ${challenge.day}: "${challenge.machine}" is not a Grand Build machine`);
  const stages = grandStages(challenge.machine);
  const planned = planBuild(blueprint, null, socketCount, hasSocket);
  const trayIds = stages.stages
    .flatMap((st) => st.byHand)
    .filter((id) => !(id in planned.fixed))
    .map((id) => blueprint.intended[id]);
  const spawnIds = trayIds.filter((id) => requirePart(id).grab.enabled);
  return {
    blueprint,
    faultySocket: challenge.faultySocket,
    start: grandStart(challenge.machine),
    unlocked: new Set(challenge.unlocked),
    locked: new Set(),
    trayIds,
    trayParts: new Set(trayIds),
    build: { ...planned, trayIds, seatNow: [], spawnIds, handBuilt: true },
    stages,
  };
}

/** The part ids each stage takes, in stage order (a part id belongs to one stage only: the machine's twelve are told apart by stage). */
export const stageParts = (blueprint: MachineBlueprint, stages: StagesPlan): string[][] => stages.stages.map((st) => st.byHand.map((id) => blueprint.intended[id]));

/** Where `assembly` stands in `stages` of `blueprint`. */
export function stageViewOf(blueprint: MachineBlueprint, stages: StagesPlan, assembly: Assembly): GrandStageView {
  const state = stepState(blueprint, stages, assembly);
  const total = stages.stages.length;
  const progress = state.stages[Math.min(state.stage, total - 1)];
  return {
    stage: Math.min(state.stage + 1, total),
    total,
    id: progress.id,
    title: stageTitle(progress.id, progress.name),
    done: progress.done,
    count: progress.total,
    pips: state.stages.map((st, i) => (st.complete ? 'done' : i === state.stage ? 'open' : 'todo')),
    complete: state.stage >= total,
    armed: state.armed,
  };
}

/** Where `assembly` stands in `plan`'s stages. Null for a plan with none (a repair). */
export const grandView = (plan: Pick<RacePlan, 'blueprint' | 'stages'>, assembly: Assembly): GrandStageView | null =>
  plan.stages ? stageViewOf(plan.blueprint, plan.stages, assembly) : null;
