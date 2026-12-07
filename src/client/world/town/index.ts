/**
 * Tockton in the scene: the frozen town with the Bakery, the theatre facade, Mira and Otto, the awake look and the wake ripple
 * done once in the shared library materials, the finished machines' motion, and the town's audio hooks.
 *
 * Wiring (src/index.ts), after the material registry, the stage and `installInteraction`:
 *
 *   const audio = new AudioEngine(); audio.installGestureUnlock(); bindInteractionAudio(audio);
 *   const town = await installTown(world, { registry: materials, audio, events: { placed, woke, lifted }, keepAwake: () => budget.wake() });
 *   town.restore(save.machines.filter((m) => m.placed).map((m) => m.plotId));   // a saved game: awake, no ripple
 *   const rig = await buildMachine('windmill', loadModel, materials);            // a saved machine reappears
 *   if (rig) { rig.result = ...; town.placeRig(rig); makeCarriable(world, rig); }
 *   // each frame after the solver: rig.result = solve(...); rig.running = machine is wound
 *
 * The dressing (houses, props, lamp posts, dressing.ts) comes with `installTown`, frozen and woken by the plot each row names; the
 * Night setting is `town.setNight(on)` (night.ts; src/index.ts calls it from the saved setting and the pause menu's `setting` event).
 *
 * A machine finished on the workbench: `createRig(id, root)` + `createRotor(node, solverSocketId)` per turning node, then
 * `town.addRig(rig)` and `makeCarriable(world, rig)`; the town does the rest (snap on its own plot, scale, wake, chime).
 * `makeCarriable` makes only the machine's COL_ empties colliders: destroy the machine's own socket entities (build mode's
 * `GlbInteraction.dispose()`) first, or it is within snap range of its own sockets wherever it is carried.
 * `installTown` patches the shared library materials once (a material already drawn recompiles once); the registry's textures
 * may still be loading. Note: GrabFeedbackSystem clones the materials of every `ReturnsToRest` entity, so a carriable machine
 * has its own (unpatched, so never frozen) materials while the town's scenery keeps the shared, patched ones.
 */
import type { World } from '@iwsdk/core';
import type { TownAudio } from '../audio/engine';
import type { MaterialRegistry } from '../materials';
import type { TownId } from '../../../shared/content/towns';
import { STAGE_NODE_ID, StageSystem } from '../stage';
import { bakeTown } from './bake';
import { TownRuntime } from './runtime';
import type { TownEvents } from './runtime';
import { saltwindGrid, loadSaltwind } from './saltwind';
import { loadModel, loadTown } from './scene';
import type { ModelSource } from './scene';
import { TownSystem } from './system';
import { createWakeUniforms, installWakeShading } from './wake-shader';
import type { WakeUniforms } from './wake-shader';

export { makeCarriable } from './carry';
export { MACHINE_SNAP_PART, PLOTS, WAKE_GROUP, WAKE_SOURCES } from './layout';
export { bakeRig, bakeStatic, bakeTown, disposeBaked } from './bake';
export type { BakeOptions, Baked } from './bake';
export { BLUEPRINT_SOCKET_IDS, buildMachine } from './machines';
export { buildDressing, loadDressingModels } from './dressing';
export type { Dressing, DressingModels } from './dressing';
export { DRESSING } from './dressing-table';
export { createEngravingPlate, plateText, showGiftPlate } from './engraving-plate';
export type { EngravingPlate, PlateText } from './engraving-plate';
export { createRig, createRotor } from './motion';
export type { MachineRig, Rotor } from './motion';
export { TownRuntime } from './runtime';
export type { TownEvents } from './runtime';
export { buildSaltwind, buildHarbour, buildLighthouse, loadSaltwind, saltwindGrid, SALTWIND_DRESSING } from './saltwind';
export { buildTown, loadModel, loadTown, plotSocket } from './scene';
export type { ModelSource, Town } from './scene';
export { emptyTownSource } from './stand-in';
export { TownSystem } from './system';
export { WAKE_RIPPLE_S, WakeField } from './wake';
export { addWorkshopLantern } from './workshop';

export interface InstallTownOptions {
  /** The shared library materials (ADR-032): patched once for the frozen and awake looks, then used for every town model. */
  registry: MaterialRegistry;
  audio?: TownAudio | null;
  events?: TownEvents;
  /**
   * Called every frame the town is still changing (a ripple, a machine running, a scale ease). Pass the 2D render budget's
   * `wake` (src/render-budget.ts): while it idles, the page stops both drawing and ticking the ECS, so the town would freeze.
   */
  keepAwake?: () => void;
  /** Defaults to `loadModel` (IWSDK's AssetManager). Tests pass their own. */
  source?: ModelSource;
  /** False leaves out the houses, props and lamp posts (the gift page never shows the town). Default true. */
  dressing?: boolean;
  /** The uniforms `prepareTownShading` made, when the shared materials were patched ahead of the town. Omitted: this call patches them. */
  uniforms?: WakeUniforms;
  /** The town to build (P2): Tockton unless the subreddit hosts Saltwind, a harbour built in code (saltwind.ts). */
  town?: TownId;
}

/** A translation that puts every fragment far outside the town's volume, so no fragment counts as scenery while there is no town to ask (`prepareTownShading`). */
const NO_TOWN_M = 1000;

/**
 * Patches the shared library materials with the wake shader (wake-shader.ts) WITHOUT a town: the page that draws its first picture
 * before the town's models are in (a first-time player's, src/index.ts `deferTown`) must patch them before anything is compiled, or every
 * material drawn first would compile twice. Pass the result as `InstallTownOptions.uniforms`. Until a town exists the matrix that maps the
 * world into the town's frame puts everything outside it, so the trunk and the bench are never taken for scenery; `TownRuntime` writes it every frame afterwards.
 */
export function prepareTownShading(registry: MaterialRegistry, town?: TownId): WakeUniforms {
  const uniforms = createWakeUniforms(town === 'saltwind' ? saltwindGrid() : undefined);
  installWakeShading(registry, uniforms);
  uniforms.uGfToTown.value.makeTranslation(NO_TOWN_M, NO_TOWN_M, NO_TOWN_M);
  return uniforms;
}

/**
 * Loads Tockton (or Saltwind, `options.town`), puts its `town` group under the stage root (StageSystem scales it with the table placement), registers
 * `TownSystem` and returns the runtime the game layer drives. Throws when the stage root is missing from the scene.
 */
export async function installTown(world: World, options: InstallTownOptions): Promise<TownRuntime> {
  const stage = world.getSceneObject(STAGE_NODE_ID);
  if (!stage) throw new Error(`Scene node "${STAGE_NODE_ID}" is missing; the town has nothing to stand on.`);
  let uniforms = options.uniforms;
  if (!uniforms) {
    uniforms = createWakeUniforms(options.town === 'saltwind' ? saltwindGrid() : undefined);
    installWakeShading(options.registry, uniforms);
  }
  const load = options.town === 'saltwind' ? loadSaltwind : loadTown;
  const town = await load(options.source ?? loadModel, options.registry, options.dressing ?? true);
  performance.mark('gf:town-built'); // User Timing: where the time of a town that loads behind the page goes (docs/evidence/WEBPERF_2026-11-15.md)
  bakeTown(town); // the town's static meshes, one per library material (bake.ts); the town is never taken down
  performance.mark('gf:town-baked');
  stage.add(town.group);
  const placement = world.getSystem(StageSystem);
  if (placement && placement.placement !== 'idle') town.group.scale.setScalar(placement.townScale); // the choice was made while the town loaded
  const runtime = new TownRuntime(town, uniforms, options.audio ?? null, options.events);
  world.registerSystem(TownSystem, { priority: 11 });
  world.getSystem(TownSystem)?.bind(runtime, options.keepAwake);
  return runtime;
}
