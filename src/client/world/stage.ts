import { createSystem } from '@iwsdk/core';

/** Scene node id of the stage root in public/scenes/main.iwsdk.scene.json. */
export const STAGE_NODE_ID = 'stage';
/** The velvet stand under the stage root. */
export const STAND_NODE_ID = 'stand';
/**
 * The town group under the stage root. Its scale is `StageSystem.townScale`. The race has no town (the group is never made); the town code that
 * remains for the season's awakening (src/client/world/town) still builds it under this id.
 */
export const TOWN_NODE_ID = 'town';

/** Where the stage stands: `idle` until a placement is chosen. A flat page never chooses one, so it stays `idle`; `table` and `stand` are kept for the types the town reads. */
export type StagePlacement = 'idle' | 'table' | 'stand';

/**
 * The stage root's placement for the session. Gearfolk plays on a flat page, so the stage stays where the scene file put it and the town keeps its
 * authored size: nothing is detected, anchored or recentred (the headset's table placement that used to live here is gone with the headset).
 */
export class StageSystem extends createSystem({}) {
  /** Where the placement is. Always `idle` on a flat page. */
  get placement(): StagePlacement {
    return 'idle';
  }
  /** Town scale for the session: always 1. The trunk, the bench and the town size themselves from it. */
  get townScale(): number {
    return 1;
  }
}
