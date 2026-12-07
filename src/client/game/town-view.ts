// "See Tockton" (P1.8): the town as the finished card's backdrop. The race never loads the town (it is 4.4 MiB of models the bench does not need), so this builds
// it on the first ask, behind a "loading" state, takes the bench out of sight, wakes the districts the server says are awake, and lets today's district ripple awake.
// Leaving puts the bench back. Phone-safe by being on demand: nothing here runs, or is downloaded, unless the player asks to see the town.

import type { Object3D, World } from '@iwsdk/core';
import type { TownId } from '../../shared/content/towns';
import type { PlotId } from '../../shared/game/content';
import type { TownAudio } from '../world/audio';
import type { MaterialRegistry } from '../world/materials';
import type { RenderBudget } from '../world/render-budget';
import { STAGE_NODE_ID, STAND_NODE_ID } from '../world/stage';
import { installTown, PLOTS } from '../world/town';
import type { TownRuntime } from '../world/town';
import type { TownPort } from './race';

/** The wake ripple starts this long after the town is in view, so the player sees it begin rather than finding it done. */
export const RIPPLE_DELAY_MS = 500;

export interface TownViewOptions {
  world: World;
  materials: MaterialRegistry;
  budget: RenderBudget;
  audio?: TownAudio | null;
  /** The page re-frames itself (`fitStand`): the town is wider than the bench, so the zoom changes while it shows. */
  refit(): void;
  /** The town this subreddit hosts (`init.settings?.town`): Saltwind is built in code instead of Tockton's models. Absent means Tockton. */
  town?: TownId;
}

export interface TownView extends TownPort {
  /** True while the town is on show: the page frames the town, not the bench. */
  showing(): boolean;
  /** Where today's district stands along the street (stage-local metres, 0 is the square): a phone frames a crop of the street round it. */
  focusX(): number;
  /** The town that is on show, or null: the QA hook (`?debug`) re-dresses it for the Great Clock and the night without a second race. */
  runtime(): TownRuntime | null;
}

export function createTownView(opt: TownViewOptions): TownView {
  const { world, budget } = opt;
  let loading: Promise<TownRuntime> | null = null;
  let shown: TownRuntime | null = null;
  let focus: PlotId | null = null;
  let rippleTimer: ReturnType<typeof setTimeout> | null = null;
  /** What was on the stage before the town came, and whether it was visible: the bench, the tray, the parts, the props. */
  const hidden = new Map<Object3D, boolean>();

  const load = (): Promise<TownRuntime> => {
    loading ??= installTown(world, { registry: opt.materials, audio: opt.audio ?? null, keepAwake: () => budget.wake(), town: opt.town }).catch((e: unknown) => {
      loading = null; // the next ask tries again
      throw e;
    });
    return loading;
  };

  function hideBench(town: TownRuntime): void {
    const stage = world.getSceneObject(STAGE_NODE_ID);
    if (!stage) return;
    const stand = world.getSceneObject(STAND_NODE_ID);
    for (const child of stage.children) {
      if (child === town.town.group || child === stand || hidden.has(child)) continue;
      hidden.set(child, child.visible);
      child.visible = false;
    }
  }

  function showBench(): void {
    for (const [object, was] of hidden) object.visible = was;
    hidden.clear();
  }

  return {
    showing: () => shown !== null,
    focusX: () => (focus ? PLOTS[focus].x : 0),
    runtime: () => shown,
    async open({ awake, ripple, night, greatClock }) {
      const town = await load();
      if (rippleTimer !== null) clearTimeout(rippleTimer);
      town.reset(); // a second visit starts from the frozen town again
      town.restore(awake);
      town.setNight(night, true);
      town.setGreatClock(greatClock ?? 0, typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); // this week's milestone dresses the street
      hideBench(town);
      town.town.group.visible = true;
      shown = town;
      focus = ripple;
      opt.refit();
      budget.wake();
      if (ripple) {
        rippleTimer = setTimeout(() => {
          rippleTimer = null;
          if (shown === town) town.wakePlot(ripple as PlotId);
          budget.wake();
        }, RIPPLE_DELAY_MS);
      }
    },
    close() {
      if (rippleTimer !== null) clearTimeout(rippleTimer);
      rippleTimer = null;
      if (!shown) return;
      shown.town.group.visible = false;
      shown.setNight(false, true); // the room's light comes back with the bench
      shown = null;
      showBench();
      opt.refit();
      budget.wake();
    },
  };
}
