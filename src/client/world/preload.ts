import { modelPath } from '../../shared/content/parts/models';

/**
 * Starts the downloads of the GLBs the first screen of the game needs the moment the game module begins to run, BEFORE the world exists:
 * the loaders (IWSDK's asset manager) cannot ask for a file until `World.create` has finished, which is a second or more on a slow
 * laptop, and the network would sit idle for all of it. They are fetched with the loaders' own request shape (same URL, same-origin
 * credentials), so the loaders later find them in the browser's preload cache and nothing is downloaded twice.
 *
 * It is NOT started from the entry (src/main.ts), beside the scripts: the scripts would arrive later on servers that share the connection
 * evenly between requests (measured on `vite preview`: the game script ran 2 s later), and the scripts are what everything waits for.
 * Starting it when the game's script has finished downloading (a PerformanceObserver in main.ts) was tried and measured no better.
 * This file imports nothing heavy. `tests/preload.test.ts` keeps STARTUP_MODELS and TOWN_MODELS in step with the loaders that ask for them.
 */

/** GLBs (relative to `assets/models/`) every game page loads before it is usable: the trunk and the workshop (the stand is IWSDK's own critical asset, loaded inside World.create). */
export const STARTUP_MODELS: readonly string[] = [
  'tockton/trunk/trunk_main.glb',
  'tockton/workshop/letter_envelope.glb',
  'tockton/workshop/parcel.glb',
  'tockton/workshop/blueprint_sheet.glb',
  'tockton/workshop/parts_tray.glb',
  'tockton/workshop/workbench.glb',
];

/**
 * GLBs of the town: its ground, Bakery, theatre and two figures, the houses, props and lamp posts, and the workshop lantern. A first-time
 * player's page does not wait for them: the town is hidden until the trunk opens (src/index.ts `deferTown`), so they download after the
 * buttons work (4.4 MiB of the 9.4 MiB that were fetched before; docs/evidence/WEBPERF_2026-11-15.md). A returning player's town is
 * visible at once, so for them the page asks for these too, at the start.
 */
export const TOWN_MODELS: readonly string[] = [
  'tockton/environment/town_ground.glb',
  'tockton/bakery/bakery_building.glb',
  'tockton/theatre/theatre_facade.glb',
  'tockton/characters/figure_otto.glb',
  'tockton/characters/figure_mira.glb',
  'tockton/environment/town_houses.glb',
  'tockton/environment/town_props_set.glb',
  'tockton/environment/lamp_post.glb',
  'tockton/workshop/lantern_workbench.glb',
];

const absolute = (path: string): string => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

function preload(href: string): void {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'fetch';
  link.crossOrigin = 'anonymous'; // fetch() with same-origin credentials, as the loaders do
  link.href = href;
  document.head.append(link);
}

/** Queues the startup GLBs (and the town's, when the page waits for it). Never throws and never blocks; a file that fails to preload is simply fetched when asked for. */
export function preloadStartup(withTown: boolean): void {
  try {
    for (const model of withTown ? [...STARTUP_MODELS, ...TOWN_MODELS] : STARTUP_MODELS) preload(absolute(`assets/models/${model}`));
  } catch {
    // preloading is an optimisation only
  }
}

/**
 * GLBs (relative to `assets/models/`) the race bench stands on: the workbench, the parts tray and the blueprint sheet. Nothing else is fetched before the
 * challenge is known: the trunk, the envelope, the parcel and the whole town are not loaded in the race (P0.14).
 */
export const RACE_WORKSHOP_MODELS: readonly string[] = ['tockton/workshop/workbench.glb', 'tockton/workshop/parts_tray.glb', 'tockton/workshop/blueprint_sheet.glb'];

/** Queues the workshop's GLBs for the race. Call it first thing, before the challenge has arrived. */
export function preloadRaceWorkshop(): void {
  try {
    for (const model of RACE_WORKSHOP_MODELS) preload(absolute(`assets/models/${model}`));
  } catch {
    // preloading is an optimisation only
  }
}

/** The GLB paths (relative to `assets/models/`) of these asset ids (`machineAssetIds`): the race machine's housing and the parts its bench can use. */
export function raceMachineModels(assetIds: readonly string[]): string[] {
  return assetIds.flatMap((id) => {
    const path = modelPath(id);
    return path === undefined ? [] : [path];
  });
}

/** Queues the race machine's GLBs once today's challenge is known. */
export function preloadRaceMachine(assetIds: readonly string[]): void {
  try {
    for (const model of raceMachineModels(assetIds)) preload(absolute(`assets/models/${model}`));
  } catch {
    // preloading is an optimisation only
  }
}
