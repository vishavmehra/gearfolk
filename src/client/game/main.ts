// Entry of the expanded game view (game.html): boots IWSDK on a flat page and sets today's repair on the bench.
//
// The order, and why:
//   1. What needs no world starts at once: the workshop's GLBs, the shared material library, and `GET /api/init` (the challenge). When the challenge is in,
//      the race machine's GLBs are queued too. The town, the trunk, the letter's envelope and the parcel are never fetched (P0.14).
//   2. IWSDK builds the world while those download.
//   3. The bench is set from the challenge (game/bench.ts -> Gameplay.startRace); the controller builds the page's one `RaceController`.
//   4. The shaders are built behind the page, then the first picture is drawn, and only then does the race clock start and `/api/race/start` stamp the server.
//   5. The DOM panels (letter, HUD medallions, score card, board) mount over the page, and the touch layer reads the bench: a tap or a drag on the canvas becomes
//      pull / seat / wind commands on the bus the controller records. The day's channel feeds the board live (game/live-board.ts).
import { Vector3, World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { AudioEngine, bindInteractionAudio } from '../world/audio/index.js';
import { demoRequest, DEMO_HINT, installDemo } from '../world/debug/demo.js';
import { Gameplay, installGameplay } from '../world/gameplay.js';
import { GameSession } from '../world/game/session.js';
import { GrabFeedbackSystem } from '../world/grab-feedback.js';
import { GrabModeSystem } from '../world/grab-mode.js';
import { installInteraction } from '../world/interaction/index.js';
import { installToneMapping } from '../world/lighting.js';
import { createMaterialRegistry, type MaterialRegistry } from '../world/materials/index.js';
import { machineAssetIds, PartLoader } from '../world/parts/index.js';
import { preloadRaceMachine, preloadRaceWorkshop } from '../world/preload.js';
import { installRenderBudget, type RenderBudget } from '../world/render-budget.js';
import { compileBehindLanding, installRenderGate, type RenderGate } from '../world/render-gate.js';
import { STAGE_NODE_ID, StageSystem } from '../world/stage.js';
import { setXRayLook, XRAY_LOOK, XRAY_LOOK_PHONE } from '../world/town/xray-view.js';
import { DecorBench } from '../world/decor.js';
import { benchFrame, benchPortrait, benchView, townFrame, townView as townViewOf, type CameraPose } from '../world/stage-framing.js';
import { installFlowUi } from '../world/ui/index.js';
import { commandClock, installTouch } from '../touch/index.js';
import type { BenchView, Touch } from '../touch/index.js';
import { prefs } from '../ui/prefs.js';
import { mountRaceUi } from '../ui/race-ui.js';
import { playFanfare, watchShow } from '../show/index.js';
import { getBlueprint } from '../../shared/content/blueprints/index.js';
import type { InitResponse } from '../../shared/api.js';
import { callApi } from './api.js';
import { benchPortOf, type RaceBench } from './bench.js';
import { createEncore, withEncore } from './encore.js';
import { buzzOnCommands, createHaptics } from './haptics.js';
import { watchBoard } from './live-board.js';
import { benchProbe } from './probe.js';
import { linkPrefs } from './prefs-link.js';
import { createRaceController, type RaceControllerHandle } from './race.js';
import { createTownView, type TownView } from './town-view.js';
import { townLightsHour } from './town-lights.js';

const sceneContainer = document.getElementById('scene-container') as HTMLDivElement;
const statusLine = document.getElementById('status') as HTMLDivElement | null;
/** What the 2D page shows while the scene is built (a one-line status). The real loading screen is the DOM panels' (mounted once the race is installed, below). */
const say = (text: string | null): void => {
  if (!statusLine) return;
  statusLine.textContent = text ?? '';
  statusLine.hidden = text === null;
};

let world: World | undefined;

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

/** Whether the stage is turned a quarter (a phone held upright: the tray below the machine). */
let portrait = false;
/** The camera the page last looked through (a tower is seen from a lower one). */
let seen: CameraPose | undefined;
/** Today's machine, for the portrait framing (a tower needs more height than a mill). */
let machineId: string | undefined;
/** A Sunday Grand Build: its tray holds all twelve parts, so a phone frames the tray further along (`TRAY_REACH_GRAND`). */
let grandBuild = false;
/** The town on show behind the finished card (P1.8): while it is, the page frames the town, not the bench. */
let townView: TownView | null = null;
/** The touch layer, once it is installed (after the controller): the replay and the view of a build act through its executor. */
let touch: Touch | undefined;
/** Told whenever the bench is turned or turned back (the race's flow UI hides its 3D run sign and the blueprint sheet while it is turned). */
let onPortrait: ((portrait: boolean) => void) | null = null;
/** Told when the scroll on the bench is tapped: the page's own panel opens the full-screen repair checklist (set once the panels are mounted). */
let onChecklist: (() => void) | null = null;

/** Frames the 2D view: the workbench, in the part of the window the panels leave free (the top of the page held upright, see `benchInsets`). */
function fitStand(): void {
  if (!world) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const want = benchPortrait(w, h);
  const town = townView?.showing() ? townView : null;
  const view = town ? townViewOf(w, h, town.focusX()) : benchView(w, h, machineId);
  if (want !== portrait || view.camera !== seen) {
    // A phone held upright turns the stage a quarter and looks at it from above and in front; the preview camera is the authored one (the camera may sit under a rig, hence the local position).
    const stage = world.getSceneObject(STAGE_NODE_ID);
    if (stage) stage.rotation.y = view.yaw;
    const camera = world.camera;
    const eye = new Vector3(...view.camera.position);
    camera.parent?.worldToLocal(eye);
    camera.position.copy(eye);
    camera.up.set(0, 1, 0);
    camera.fov = view.camera.fovDeg; // the phone's bench is seen through a long lens (stage-framing.ts PHONE_LENS)
    camera.updateWorldMatrix(true, false);
    camera.lookAt(...view.camera.lookAt);
    seen = view.camera;
    if (want !== portrait) {
      portrait = want;
      setXRayLook(want ? XRAY_LOOK_PHONE : XRAY_LOOK);
      onPortrait?.(portrait);
    }
  }
  const frame = town ? townFrame(w, h, town.focusX()) : benchFrame(w, h, undefined, machineId, grandBuild);
  world.camera.zoom = frame.zoom;
  world.camera.setViewOffset(w, h, frame.offsetX, frame.offsetY, w, h);
  world.camera.updateProjectionMatrix();
}

/**
 * Today's race: the session (in memory only: nothing of the race is saved on the player's side), interaction, audio, the flow UI in its race form, the loop,
 * and the controller that the DOM panels read. Returns the controller (not yet begun) and the loop (what `?debug` exposes).
 */
async function installRace(
  gameWorld: World,
  materials: MaterialRegistry,
  texturesReady: Promise<void>,
  budget: RenderBudget,
  gate: RenderGate,
  init: InitResponse,
): Promise<{ controller: RaceControllerHandle; gameplay: Gameplay; bench: RaceBench; decor: DecorBench | undefined; audio: AudioEngine; session: GameSession }> {
  const session = new GameSession({ storage: null });
  session.beginRace();
  session.setSetting('easySnap', true); // touch first: a part released near its socket seats
  const onPrefsEvent = linkPrefs(session, prefs); // Vibration and Town lights start from what the player stored, and follow the sheet's Settings group and Pause
  installInteraction(gameWorld, { easySnap: true, gazeMode: false, level: 'standard' });
  const audio = new AudioEngine();
  audio.installGestureUnlock();
  bindInteractionAudio(audio, { snaps: false }); // the loop plays every snap itself, in the voice of the part's material (world/assembly/feedback.ts)
  const gameplay = new Gameplay(gameWorld, { session, materials, audio, texturesReady, keepAwake: () => budget.wake() });
  gameplay.loader = new PartLoader(gameWorld, materials);
  gameplay.ui = await installFlowUi(gameWorld, {
    session,
    race: true,
    townScale: () => gameWorld.getSystem(StageSystem)?.townScale ?? 1,
    materials,
    onEvent: (event) => {
      if (event.type === 'checklist') return onChecklist?.();
      onPrefsEvent(event);
      gameplay.onFlow(event);
    },
  });
  installGameplay(gameWorld, gameplay);
  const bench = { ...benchPortOf(gameplay), keepAwake: () => budget.wake() };
  machineId = init.challenge.machine;
  grandBuild = init.isGrandBuildDay === true;
  onPortrait = (on) => gameplay.ui.setSignHidden(on); // a turned bench has no room for the 3D run sign, and its blueprint would read sideways: the page's own panels carry Run, the wind count and the letter
  onPortrait(portrait);
  const stage = gameWorld.getSceneObject(STAGE_NODE_ID);
  const decor = stage ? new DecorBench({ stage, machine: init.challenge.machine, materials, keepAwake: () => budget.wake() }) : undefined;
  townView = createTownView({ world: gameWorld, materials, budget, audio, refit: fitStand, town: init.settings?.town });
  const controller = createRaceController({
    init,
    bench,
    executor: () => touch?.executor,
    decor,
    town: townView,
    hour: () => townLightsHour(session.save.settings.townLights, new Date().getHours()), // Pause's Town lights: auto follows the clock, day and night do not
    // The race starts when the bench can be seen: the shaders are built behind the page, then the first picture is drawn.
    visible: async () => {
      await texturesReady;
      mark('seated');
      await compileBehindLanding(gameWorld.renderer, gameWorld.scene, gameWorld.camera, { visibleOnly: true });
      mark('compiled');
      gate.open();
      budget.wake();
      fitStand();
    },
  });
  claimAnchorTaps(gameWorld, controller, decor);
  return { controller, gameplay, bench, decor, audio, session };
}

/**
 * While a flourish is armed, a tap on one of the three anchors puts it there: the tap is the page's, not the bench's (it would otherwise pull the part under it).
 * Capture phase on the canvas's parent, so the touch layer on the canvas never hears the pointer that was claimed.
 */
function claimAnchorTaps(gameWorld: World, controller: RaceControllerHandle, decor: DecorBench | undefined): void {
  if (!decor) return;
  let claimed: number | null = null;
  sceneContainer.addEventListener(
    'pointerdown',
    (ev) => {
      if (!controller.snapshot().armedDecor) return;
      const rect = gameWorld.renderer.domElement.getBoundingClientRect();
      const anchor = decor.anchorAt(gameWorld.camera, rect.width, rect.height, ev.clientX - rect.left, ev.clientY - rect.top);
      const item = controller.snapshot().armedDecor;
      if (!anchor || !item) return;
      claimed = ev.pointerId;
      ev.stopPropagation();
      controller.placeDecor?.(anchor, item);
    },
    true,
  );
  const release = (ev: PointerEvent): void => {
    if (claimed !== ev.pointerId) return;
    claimed = null;
    ev.stopPropagation();
  };
  sceneContainer.addEventListener('pointerup', release, true);
  sceneContainer.addEventListener('pointercancel', release, true);
}

try {
  mark('boot');
  say('Unpacking the workshop…');
  const demo = demoRequest(location.search); // ?debug&demo=<machine>: a finished machine running, no race, no API (world/debug/demo.ts)
  preloadRaceWorkshop();
  // The challenge is asked for now, and the race machine's GLBs queued the moment it is in: both overlap the world's own start-up.
  const initReady: Promise<InitResponse> | null = demo
    ? null
    : callApi('GET /api/init').then((init) => {
        const blueprint = getBlueprint(init.challenge.machine);
        if (blueprint) preloadRaceMachine(machineAssetIds(blueprint, [init.challenge.faultyPartId, ...init.challenge.tray.map((t) => t.partId)]));
        return init;
      });
  initReady?.catch(() => undefined); // an unhandled rejection is reported once, below, where it is awaited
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
  // The 2D render budget only draws and steps the ECS for a moment after activity. A touch game is always live, and the bench needs frames while it seats.
  setInterval(() => budget.wake(), 500);
  world.registerSystem(StageSystem).registerSystem(GrabModeSystem, { configData: { hands: false } }).registerSystem(GrabFeedbackSystem);
  let debugHandle: Record<string, unknown> | undefined;
  if (demo) {
    await installDemo(world, materials, texturesReady, budget, demo);
    say(DEMO_HINT);
    await texturesReady;
    await compileBehindLanding(world.renderer, world.scene, world.camera, { visibleOnly: true });
    gate.open();
  } else if (initReady) {
    let init: InitResponse;
    try {
      init = await initReady;
    } catch (error) {
      console.error('[gearfolk] Could not get today\'s race:', error);
      say('Today\'s repair could not be fetched. Reload the post to try again.');
      throw error;
    }
    mark('init');
    say('Setting out today\'s repair…');
    const { controller, gameplay, bench, decor, audio, session } = await installRace(world, materials, texturesReady, budget, gate, init);
    // The panels first: the controller replays its current state to a panel that subscribes, and its first state is `loading`.
    const encore = createEncore({ init, race: controller, bench, decor }); // Encore: three more faults after the day's finish; the panels read the controller through it
    const panels = mountRaceUi(document.body, withEncore(controller, encore, init), init);
    bench.onWind(panels.setWind);
    // The scroll on the bench shows the checklist's steps in large type and opens the full sheet when tapped; what is crossed off there is struck on the scroll too.
    onChecklist = panels.openChecklist;
    const showSteps = (): void => gameplay.ui.setChecklist(panels.checklistView());
    panels.onChecklist(showSteps);
    showSteps();
    // Then the finger: tap, drag and wind on the bench, reported on the command bus the controller counts from. The HUD's Run, X-ray and Helper medallions go
    // through the controller to the same plaques, so every route to a command ends on that one bus.
    const view: BenchView = { sockets: () => gameplay.benchSockets(), pressables: () => gameplay.ui.pressables() };
    touch = installTouch(world, view, { wake: () => budget.wake() });
    // A short buzz when a part seats and a longer one when the fault is pulled out (Pause's Vibration; nothing where the device has no motor).
    buzzOnCommands(createHaptics({ enabled: () => session.save.settings.vibration }), init.challenge.faultyPartId);
    // The command clock runs from the race's own start: "Begin the repair" (or the first touch), and again for a practice go.
    let phase = controller.snapshot().phase;
    controller.onState((s) => {
      if (s.phase === 'diagnose' && phase !== 'diagnose') commandClock.reset();
      phase = s.phase;
    });
    // Another player's finish moves the board at once (the sheet's Board tab also reads `/api/board` when it opens).
    if (init.postDay === init.today) watchBoard(init.challenge.day, panels.pushBoard);
    // Opening night: the show plays over the 3D view, never over a race on the clock (the letter, the first look and the finished card are fine). The fanfare is the game's alone.
    watchShow({ canPlay: () => ['loading', 'letter', 'finished'].includes(controller.snapshot().phase) && encore.snapshot().mode === 'idle', fanfare: () => playFanfare(audio) });
    debugHandle = { ...gameplay.debug(), race: controller, encore, touch, probe: benchProbe(world, view, init.challenge.machine), decor: { points: () => decor?.screenPoints(world!.camera, window.innerWidth, window.innerHeight) ?? [] }, town: townView };
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __world: world, __gf: debugHandle }); // opt-in QA hook: set before the bench is loaded
    try {
      await controller.load();
    } catch (error) {
      console.error('[gearfolk] Could not set the bench:', error);
      say('The workshop could not be set out. Reload the post to try again.');
      throw error;
    }
    mark('loaded');
  }
  // Opt-in QA hook (?debug): browser tests read scene state and drive the loop through it. Nothing is exposed otherwise.
  if (demo && new URLSearchParams(location.search).has('debug')) Object.assign(window, { __world: world, __gf: debugHandle });
  mark('installed');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) sceneContainer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
  if (!demo) {
    fitStand(); // the demo orbits a machine on its own camera (world/debug/demo.ts): the bench's zoom would crop its tower
    window.addEventListener('resize', fitStand);
  }
  say(demo ? DEMO_HINT : null);
  budget.setMode('live');
} catch (error) {
  console.error('[gearfolk] Could not start the 3D view:', error);
  const failed = statusLine?.textContent ?? '';
  if (!failed.includes('Reload')) say('This browser could not start the 3D view. Try a recent Chrome, Edge or Safari.');
}
