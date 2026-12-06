// Entry of the expanded game view (game.html): boots IWSDK in its non-immersive mode and installs the game.
//
// This is the carried-over town-and-bench flow with every immersive-session and share/gift hook removed. The race lane replaces
// `installGame` with the daily-race bench; the world it builds on (stage, interaction, town, materials) stays as it is.
import { World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { AudioEngine, bindInteractionAudio } from '../world/audio/index.js';
import { getBlueprint, INTRICATE_ASSEMBLY } from '../../shared/content/blueprints/index.js';
import { demoRequest, DEMO_HINT, installDemo } from '../world/debug/demo.js';
import { Gameplay, installGameplay } from '../world/gameplay.js';
import { GameSession } from '../world/game/session.js';
import { GrabFeedbackSystem } from '../world/grab-feedback.js';
import { GrabModeSystem } from '../world/grab-mode.js';
import { installInteraction } from '../world/interaction/index.js';
import { installToneMapping } from '../world/lighting.js';
import { createMaterialRegistry, type MaterialRegistry } from '../world/materials/index.js';
import { PartLoader } from '../world/parts/index.js';
import { preloadStartup } from '../world/preload.js';
import { installRenderBudget, type RenderBudget } from '../world/render-budget.js';
import { compileBehindLanding, installRenderGate } from '../world/render-gate.js';
import { StageSystem } from '../world/stage.js';
import { stageFrame } from '../world/stage-framing.js';
import { addWorkshopLantern, installTown, loadModel, prepareTownShading } from '../world/town/index.js';
import type { WakeUniforms } from '../world/town/wake-shader.js';
import { precompileNight } from '../world/town/night.js';
import { installFlowUi, MASTER_AVAILABLE, type FlowEvent } from '../world/ui/index.js';

const sceneContainer = document.getElementById('scene-container') as HTMLDivElement;
const statusLine = document.getElementById('status') as HTMLDivElement | null;
/** What the 2D page shows while the scene is built (a one-line status; the real loading screen belongs to the race lane). */
const say = (text: string | null): void => {
  if (!statusLine) return;
  statusLine.textContent = text ?? '';
  statusLine.hidden = text === null;
};

let world: World | undefined;
/** A first-time player: the trunk is closed and the town hidden until it opens, so the town's models load after the page is usable (`installGame`). */
let deferTown = false;
/** Loads the town once the page is usable (set when the game is installed with `deferTown`). */
let loadTown: (() => Promise<void>) | undefined;

/** User Timing marks (`performance.getEntriesByType('mark')`): where the start-up time goes. */
const mark = (name: string): void => void performance.mark(`gf:${name}`);

/**
 * Loads the library textures (each material's three images). Needs no world, so it runs while the world is created. Never rejects: a
 * material whose textures fail keeps its constants.
 */
function loadLibraryTextures(materials: MaterialRegistry): Promise<void> {
  return Promise.all(materials.names().map((name) => materials.loadTextures([name])))
    .then(() => undefined)
    .catch((e: unknown) => console.warn('[gearfolk] library textures did not load:', e));
}

/**
 * The playable game: session, interaction, audio, flow UI and the loop that joins them (world/gameplay.ts), and the town. The loop is made
 * first and given its parts as they arrive. With `deferTown` the town is NOT loaded here: `loadTown` does it, after the page has become
 * usable. Returns what `?debug` exposes and `loadTown` (the same promise however often it is called).
 */
async function installGame(
  gameWorld: World,
  materials: MaterialRegistry,
  texturesReady: Promise<void>,
  budget: RenderBudget,
  session: GameSession,
  wake: WakeUniforms,
  deferTown: boolean,
): Promise<{ debug: ReturnType<Gameplay['debug']>; loadTown: () => Promise<void> }> {
  installInteraction(gameWorld, { easySnap: session.save.settings.easySnap, gazeMode: session.save.settings.gazeMode, level: session.save.settings.difficulty ?? 'standard' });
  const audio = new AudioEngine();
  audio.installGestureUnlock();
  bindInteractionAudio(audio, { snaps: false }); // the game loop plays every snap itself, in the voice of the part's material (world/assembly/feedback.ts)
  const play = new Gameplay(gameWorld, { session, materials, audio, texturesReady, keepAwake: () => budget.wake() });
  play.loader = new PartLoader(gameWorld, materials);
  /** The Night setting: the town's lamps, windows and the room lights. Kept here for a town that is not in yet. */
  let night = session.save.settings.night;
  play.ui = await installFlowUi(gameWorld, {
    session,
    townScale: () => gameWorld.getSystem(StageSystem)?.townScale ?? 1,
    materials,
    assembly: {
      enabled: INTRICATE_ASSEMBLY,
      deepBuild: (letter) => letter?.objective.type === 'build_and_run' && getBlueprint(letter.objective.blueprintId)?.stages !== undefined,
      masterAvailable: MASTER_AVAILABLE,
    },
    onEvent: (event: FlowEvent) => {
      if (event.type === 'town-retry') {
        startTownLoad();
        return;
      }
      if (event.type === 'setting' && event.key === 'night') {
        night = event.value;
        play.town?.setNight(event.value);
      }
      play.onFlow(event);
    },
  });
  installGameplay(gameWorld, play);
  play.start();

  let loading: Promise<void> | null = null;
  /** Loads the town's models, builds it under the stage and hands it to the loop. */
  const loadTown = (): Promise<void> =>
    (loading ??= (async () => {
      play.townLoading();
      try {
        const town = await installTown(gameWorld, { registry: materials, audio, events: play.townEvents, keepAwake: () => budget.wake(), uniforms: wake });
        town.setNight(night, true); // a saved night: the town loads dark, with no fade
        void addWorkshopLantern(play.ui.benchRoot, loadModel, materials);
        await play.attachTown(town); // also restores a returning player's town
        // The first night would compile a shader program for every lit material (the lamp lights): do it now, behind the page.
        const lamps = town.town.dressing?.lamps.map((lamp) => lamp.light) ?? [];
        void texturesReady
          .then(() => precompileNight(gameWorld.renderer, gameWorld.scene, gameWorld.camera, lamps))
          .catch((e: unknown) => console.warn('[gearfolk] could not prepare the night shaders; the first night may hitch once:', e));
        budget.wake();
      } catch (error) {
        loading = null; // a retry loads it again: the files that did arrive are cached, the others are fetched afresh
        play.townFailed();
        throw error;
      }
    })());
  if (!deferTown) await loadTown();
  return { debug: play.debug(), loadTown };
}

/** Frames the 2D view: the whole stage on the page. */
function fitStand(): void {
  if (!world) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const frame = stageFrame(w, h);
  world.camera.zoom = frame.zoom;
  world.camera.setViewOffset(w, h, frame.offsetX, frame.offsetY, w, h);
  world.camera.updateProjectionMatrix();
}

try {
  mark('boot');
  say('Unpacking Tockton…');
  const demo = demoRequest(location.search); // ?debug&demo=<machine>: a finished machine running, no flow, no save (world/debug/demo.ts)
  // The save decides what the first screen shows. A player who has opened the trunk (or turned the night on) sees the town at once; a first-time
  // player sees the closed trunk, and the town waits until the buttons work.
  const session = demo ? null : new GameSession();
  deferTown = session !== null && session.mode === 'intro' && !session.save.settings.night;
  if (!demo) preloadStartup(!deferTown);
  // The library and its textures need no world: they download and decode while IWSDK builds one.
  const materialsReady = createMaterialRegistry();
  const texturesReady = materialsReady.then(loadLibraryTextures, () => undefined);
  const [created, materials] = await Promise.all([World.create(sceneContainer, projectOptions), materialsReady]);
  world = created;
  installToneMapping(world.renderer); // AgX instead of the scene file's ACES (world/lighting.ts)
  mark('world');
  // No 2D draw until the finished scene's shader programs are built (below): a draw that compiles blocks the page for seconds.
  const gate = installRenderGate(world);
  const budget: RenderBudget = installRenderBudget(world);
  world
    .registerSystem(StageSystem)
    .registerSystem(GrabModeSystem, { configData: { hands: false } })
    .registerSystem(GrabFeedbackSystem);
  let debugHandle: ReturnType<Gameplay['debug']> | undefined;
  try {
    if (demo) {
      await installDemo(world, materials, texturesReady, budget, demo);
      say(DEMO_HINT);
      budget.setMode('live');
    } else if (session) {
      // The shared materials get the wake shading before anything is compiled, town or no town (world/town/index.ts `prepareTownShading`).
      const game = await installGame(world, materials, texturesReady, budget, session, prepareTownShading(materials), deferTown);
      debugHandle = game.debug;
      loadTown = game.loadTown;
    }
  } catch (error) {
    console.error('[gearfolk] Could not start the game:', error);
    say('The town could not be unpacked. Reload the page to try again.');
  }
  // Opt-in QA hook (?debug): browser tests read scene state and drive the loop through it. Nothing is exposed otherwise.
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __world: world, __gf: debugHandle });
  mark('installed');
  await texturesReady;
  mark('textures');
  // The shaders of what the first picture shows (the textures are in), built on the GPU's own threads; then the first picture.
  await compileBehindLanding(world.renderer, world.scene, world.camera, { visibleOnly: true });
  mark('compiled');
  gate.open();
  budget.wake();
  // The rest (the town, hidden until the trunk opens) is built behind the page, long before anyone can open it.
  if (!deferTown) void compileBehindLanding(world.renderer, world.scene, world.camera);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) sceneContainer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
  fitStand();
  window.addEventListener('resize', fitStand);
  if (!demo) say(null);
  budget.setMode('live');
  // The 2D render budget only draws and steps the ECS for a moment after activity (a look-only preview). A touch game is always live.
  setInterval(() => budget.wake(), 500);
} catch (error) {
  console.error('[gearfolk] Could not start the 3D view:', error);
  say('This browser could not start the 3D view. Try a recent Chrome, Edge or Safari.');
}

/**
 * Loads a deferred town and builds its shaders the moment it is in. If it cannot be loaded the status line says so, and so does the slip over
 * the town (world/ui/flow-ui.ts `townCue`), whose "Try again" calls this again (`installGame`'s `town-retry`).
 */
function startTownLoad(): void {
  if (!loadTown || !world) return;
  const loaded = world;
  void loadTown()
    .then(() => {
      mark('town');
      say(null);
      return compileBehindLanding(loaded.renderer, loaded.scene, loaded.camera);
    })
    .catch((error: unknown) => {
      console.error('[gearfolk] The town could not be loaded:', error);
      say('The town could not be unpacked. Reload the page to try again.');
    });
}

// The page is usable. A first-time player's town loads now, behind it: nothing they can do before the trunk opens needs it, and the trunk's
// opening shows it as soon as it is in (world/gameplay.ts `attachTown`). Its shaders are built the moment it is.
if (deferTown) startTownLoad();
