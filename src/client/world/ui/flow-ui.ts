import { AssetManager, PokeInteractable, RayInteractable } from '@iwsdk/core';
import type { Entity, World } from '@iwsdk/core';
import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import type { Object3D } from 'three';
import { ENGRAVINGS, type EngravingId, type LetterDef, type MachineId, type RepairDef } from '../../../shared/game/content.js';
import { dateKey } from '../../../shared/game/date.js';
import type { Difficulty, TownLights } from '../../../shared/game/save.js';
import type { GameSession } from '../game/session.js';
import type { Mode } from '../game/modes.js';
import { giftableMachines } from '../../../shared/game/progression.js';
import { SocketSnapSystem } from '../interaction/socket-snap-system.js';
import { isXRayLensOn, setXRayLens, xrayFlag } from '../interaction/xray-state.js';
import { setupGlbInteraction, type GlbInteraction } from '../interaction/glb-interaction.js';
import { applyLibraryMaterials, type MaterialRegistry } from '../materials/index.js';
import type { SolveResult } from '../../../shared/sim/index.js';
import { findHinge, applyHinge, Progress } from './anim.js';
import { HELPER_COOLDOWN_S, HELPER_HOLD_S, NO_HELPER, STEP_REVEAL_S, assemblyKey, offerGlow, type AssemblyView, type HelperView } from './assembly.js';
import {
  DIFFICULTY_CARD,
  DIFFICULTY_COPY,
  DIFFICULTY_ORDER,
  DIFFICULTY_ROW,
  HELPER_COPY,
  HINTS,
  MACHINE_NAMES,
  MASTER_AVAILABLE,
  RECOMMENDED_DIFFICULTY,
  SETTING_ROWS,
  STEP_SHEET,
  TOWN_WAIT,
  XRAY_HINT,
  describeResult,
  difficultyRowLabel,
  giftMakeErrorText,
  nextDifficulty,
  nextTownLights,
  settingLabel,
  windLabel,
  type ResultHints,
} from './copy.js';
import {
  BENCH,
  DAILY_SPOT,
  GIFT_SPOT,
  HELPER_HINT_SPOT,
  HELPER_SPOT,
  LENS_HINT_SPOT,
  LENS_SPOT,
  LETTER_SPOT,
  PANEL_BUTTON,
  PANEL_SPOT,
  PAUSE_BUTTON_ROW_Y,
  PAUSE_PANEL_BASE,
  PAUSE_PANEL_SCALE,
  PAUSE_PANEL_SPOT,
  PAUSE_SPOT,
  READING_SPOT,
  RUN_PLAQUE,
  RUN_SIGN_HEIGHT,
  RUN_SIGN_SLIP,
  RUN_SIGN_SLIP_HEIGHT,
  SETTING_PLAQUE,
  SETTING_ROW_STEP,
  SETTING_ROW_Y,
  SHEET_PAPER,
  STEP_HELP,
  TOWN_RETRY_SPOT,
  TOWN_WAIT_SPOT,
  benchPoint,
  benchZ,
  latchSpot,
} from './layout.js';
import { createGiftLink, shortLink, showLinkInPage, type GiftHost, type ShareEnv } from './gift-flow.js';
import { PX_PER_M, paintBlueprint, paintChecklistScroll, paintChoice, paintClosing, paintLetter, paintMedallion, paintPanel, paintSlip, paintStepSheet, resultSlip, type BlueprintSlot, type ChecklistFace } from './paint.js';
import { PALETTE, ensureFonts } from './palette.js';
import { Plaque, Surface, domCanvas, type CanvasFactory } from './surface.js';
import { freshLocal, viewFor, type LocalFlow, type TownLoad, type View } from './view.js';

/** The stage root's scene node id (`STAGE_NODE_ID` in src/stage.ts, repeated so this module does not pull the placement code in). */
const STAGE_NODE = 'stage';

/** What the UI tells the integrator. The UI changes the mode itself (it calls the session); these are for the scene and the machine. */
export type FlowEvent =
  /** The lid is opening: start the town's unfolding. */
  | { type: 'trunk-opened' }
  | { type: 'letter-accepted'; letter: LetterDef }
  /** The player pressed the "Repair" medallion: the session is in Build for today's daily repair (`repair`, started on local date `date`). The parcel opens as for a letter, with `letter` of its `parcel-opened` to be ignored. */
  | { type: 'daily-repair'; repair: RepairDef; date: string }
  /** The parcel is open: put the machine's housing and parts out (`traySlots`, `revealParts`), then `showBlueprint`. `letter` is the session's active letter: after a `daily-repair` event the build is the daily repair's, not that letter's. */
  | { type: 'parcel-opened'; letter: LetterDef | null }
  /** Run was pressed: solve the machine and call `showResult`. */
  | { type: 'run' }
  /** Adjust was pressed: the session is back in Build. */
  | { type: 'adjust' }
  | { type: 'setting'; key: 'easySnap' | 'xrayHint' | 'night' | 'vibration'; value: boolean }
  /** The Town lights row was pressed: how the town is lit from now on (`auto` follows the device's clock). */
  | { type: 'town-lights'; value: TownLights }
  /** Restart was confirmed and progress is deleted: reset the town and the machine. */
  | { type: 'restarted' }
  | { type: 'gift-link'; machineId: MachineId; url: string; delivered: 'copied' | 'shared' | 'shown' }
  /** The town's models did not load and the player pressed "Try again" on the slip over the town: load them again, then `setTownLoad`. */
  | { type: 'town-retry' }
  /** A sound cue for the audio layer, at the moment of the action (UI_UX_SPEC section 22): the latch, paper, and every other press. */
  | { type: 'cue'; cue: 'latch' | 'paper' | 'button' }
  /**
   * The build difficulty was chosen on the first-build card (`first`), or Pause closed on a level other than the one it opened on (once, however often the row
   * was pressed); it is already in the save (ADR-050, design §6).
   */
  | { type: 'difficulty'; value: Difficulty; first: boolean }
  /** The Helper medallion was pressed: a tap, or `long` for a hold in hands mode (design §7.2). The ladder (show, demonstrate, place) is the director's. */
  | { type: 'helper'; long: boolean }
  /** The scroll on the bench was tapped (a race): open the full-screen repair checklist. The page's own panel does it; the scene has nothing to do. */
  | { type: 'checklist' };

/** Intricate assembly (ADR-050). Left out, or `enabled: false`: today's build, with no card, Helper, step list or Difficulty row. */
export interface AssemblyOptions {
  /** The `INTRICATE_ASSEMBLY` fallback constant of the blueprints. */
  enabled: boolean;
  /** Whether the build for this letter has stages (today the Music Box only): the first-build difficulty card is due only before such a build. */
  deepBuild: (letter: LetterDef | null) => boolean;
  /** Master is offered only if the 3.8 cm bin-pitch spacing test passes (design §3.5); `false` greys it out with a note. Defaults to `MASTER_AVAILABLE`. */
  masterAvailable?: boolean;
}

export interface FlowUiOptions {
  session: GameSession;
  assembly?: AssemblyOptions;
  /**
   * The daily race (`View.race`): the bench is the whole game. The trunk, the letter and the parcel are not loaded (empty stand-ins keep the props' fields
   * whole), the tray and the sheet are out from the first frame, and there is no pause, gift or daily medallion. The session must already be in Build
   * (`GameSession.beginRace`).
   */
  race?: boolean;
  /** The stage root's entity. Defaults to the scene node `stage`. */
  stage?: Entity;
  /** Town scale for the session (`StageSystem.townScale`): the trunk and its latch scale with it, the bench never does. */
  townScale?: () => number;
  /** Loads a GLB under `public/assets/models/` as a fresh scene. Defaults to IWSDK's cached loader. */
  loadGlb?: (path: string) => Promise<Object3D>;
  /** The shared material library (ADR-032). The workshop GLBs carry constants-only proxy materials, so pass it. */
  materials?: MaterialRegistry;
  onEvent?: (event: FlowEvent) => void;
  gift?: GiftHost;
  share?: ShareEnv;
  createCanvas?: CanvasFactory;
  /** World position of the player's head, written into `out`. Defaults to the XR rig's head. */
  head?: (out: Vector3) => Vector3;
}

export interface BlueprintView {
  title: string;
  slots: readonly BlueprintSlot[];
}

const GLB = {
  trunk: 'tockton/trunk/trunk_main.glb',
  envelope: 'tockton/workshop/letter_envelope.glb',
  parcel: 'tockton/workshop/parcel.glb',
  sheet: 'tockton/workshop/blueprint_sheet.glb',
  tray: 'tockton/workshop/parts_tray.glb',
  bench: 'tockton/workshop/workbench.glb',
} as const;

/** One pointer target: a ray or poke click on `object` calls `press` with the object actually hit, while `active`. */
class Hot {
  active = false;
  constructor(
    readonly entity: Entity,
    readonly press: (hit: Object3D) => void,
    readonly hover?: (on: boolean) => void,
  ) {}
}

/** The tray rises this far (metres) as the parcel opens; parts are seated for its rest pose. */
const TRAY_RISE = 0.02;
const PANEL_GIFT = { w: 0.29, h: 0.3 } as const;
/** The race scroll's texture density (the blueprint sheet's is `PX_PER_M`): the checklist is read, not just looked at, so its words are drawn at 1.5 times the texels. */
const RACE_SHEET_PX_PER_M = 6000;
/** The pause panel with the Difficulty row (ADR-050): one setting row (0.056) taller. It grows upward, so its bottom edge stays where the five-row panel's was. */
const PANEL_TALL = { w: PAUSE_PANEL_BASE.w, h: PAUSE_PANEL_BASE.h + SETTING_ROW_STEP } as const;
/** The first-build difficulty card: three choices (0.23 x 0.07, 0.075 apart) under the title, the note under them. */
const PANEL_DIFFICULTY = { w: 0.27, h: 0.34 } as const;
const CHOICE = { w: 0.23, h: 0.07, y0: 0.085, step: 0.075 } as const;
/** The Helper's offer halo: a lamp-glow ring just outside the medallion's brass rim. */
const HALO = { inner: 0.0245, outer: 0.034 } as const;
/** The gift panel's machine selector (centre, metres from the panel's centre): under the two message lines (they end about 9 cm above the centre) and over the first engraving row (its top edge is at 4.3 cm). */
const GIFT_MACHINE_ROW_Y = 0.066;

/**
 * The flow of the game's 3D panels: trunk and latch, the letter, parcel and workbench, the run sign, the
 * pause menu and the gift panel. Everything is a physical prop or a painted paper or brass plaque in the scene; nothing is DOM.
 * The mode is the session's (`GameSession`); this class only presents it and turns pinches into session commands.
 *
 * Integrator contract:
 *   const ui = new FlowUi(world, { session, townScale: () => stage.townScale, materials, onEvent, gift });
 *   await ui.init();                  // loads the GLBs and builds the props, hidden until the mode says otherwise
 *   ui.onModeChange(session.mode);    // after any mode change the UI did not make itself (assembly done, machine ran, placed)
 *   ui.setWind(units, max);           // while winding
 *   ui.showResult(solveResult);       // after a `run` event
 *   ui.update(dt);                    // every frame (FlowUiSystem does this)
 *
 * Start-up order: `installInteraction` before `installFlowUi`, so the settings in the save reach the systems at once: Easy Snap
 * (`SocketSnapSystem`) is applied here, at start and on every toggle; the X-ray hint is the UI's own
 * (a slip above the lens button after a run that failed). The lens button turns X-ray on and off through `setXRayLens`.
 * `cue` events are sound cues at the moment of the action (latch, paper, button); `parcel-opened` carries `letter: null` for a build
 * that has no letter (the daily repair), which the UI does not start: the integrator calls `session.beginDailyRepair` and then `onModeChange`.
 * The daily repair starts from a brass "Repair" medallion in the town, shown only while `session.dailyRepair(today)` is on offer:
 * pressing it calls `session.beginDailyRepair` and emits `daily-repair`.
 *
 * Intricate assembly (ADR-050; pass `assembly` in the options, else none of this exists): `setAssembly(view)` gives the blueprint sheet its stage
 * list, step and progress dial and shows the Helper medallion (press it: a `helper` event; `setHelper` lights its offer glow and its one-line slip);
 * the first-build difficulty card stands over the closed parcel until the player answers (`difficulty` event, saved as `settings.difficulty`);
 * Pause gets a Difficulty row. The UI paints what the director gives it and decides nothing about the ladder, the steps or the offers.
 */
export class FlowUi {
  private readonly session: GameSession;
  private readonly local: LocalFlow;
  private readonly factory: CanvasFactory;
  private readonly head = new Vector3();
  private readonly hots: Hot[] = [];
  private readonly disposables: Array<() => void> = [];
  private readonly surfaces: Surface[] = [];
  private world: World;
  private stage!: Entity;
  private ready = false;
  private lastScale = 1;
  /** The stage's yaw when the billboards last faced the player: the table anchor or a recentre turns the stage after they were placed. */
  private facedYaw = 0;
  private view: View | null = null;
  private shownLetter: string | null = null;
  /** Whether the town's models are in (`setTownLoad`). Ready until the integrator says otherwise, so a page with no deferred town shows no cue. */
  private townLoad: TownLoad = 'ready';

  // Animations
  private readonly lid = new Progress(1.1);
  private readonly withdraw = new Progress(0.9);
  private readonly appear = new Progress(0.7);
  private readonly flap = new Progress(0.55);
  private readonly card = new Progress(0.5);
  private readonly slide = new Progress(0.8);
  private readonly parcelFlap = new Progress(0.6);
  private readonly reveal = new Progress(0.7);
  private readonly parcelAway = new Progress(0.5);
  private pops: Array<{ object: Object3D; base: number; progress: Progress }> = [];

  // Props
  private trunk!: { root: Object3D; entity: Entity; hot: Hot; hinge: ReturnType<typeof findHinge> };
  private envelope!: { root: Object3D; entity: Entity; hot: Hot; hinge: ReturnType<typeof findHinge> };
  private bench!: { root: Object3D; entity: Entity };
  /** The workbench's scene root, for props that stand on it (the workshop lantern, src/town/workshop.ts). Valid after `init`. */
  get benchRoot(): Object3D {
    return this.bench.root;
  }
  private parcel!: { root: Object3D; entity: Entity; hot: Hot; hinge: ReturnType<typeof findHinge> };
  private tray!: { root: Object3D; entity: Entity };
  private sheet!: { root: Object3D; entity: Entity; overlay: Surface };
  private cardGroup!: Group;
  private cardPaper!: Surface;
  private accept!: Plaque;
  private closingCard!: Surface;
  private hint!: Surface;
  private signGroup!: Group;
  private signSlip!: Surface;
  private signHidden = false;
  /** A race has the page's own X-ray and Helper medallions (the HUD's dock) on every window: the 3D ones beside the table would float over the stand, so they are not drawn there. They still answer `pressPlaque`. */
  private get pageMedallions(): boolean {
    return this.opt.race === true;
  }
  private runPlaque!: Plaque;
  private adjustPlaque!: Plaque;
  private pauseMed!: Surface;
  private giftMed!: Surface;
  private dailyMed!: Surface;
  private lensMed!: Surface;
  private lensHint!: Surface;
  private helperMed!: Surface;
  private helperHint!: Surface;
  private helperHalo!: Mesh;
  private stepHelp!: Plaque;
  private townSlip!: Surface;
  private townRetry!: Plaque;
  private townRetryHot!: Hot;
  private panelGroup!: Group;
  private panelBase!: Surface;
  private panelTallBase!: Surface;
  private panelGiftBase!: Surface;
  private panelDifficultyBase!: Surface;
  private choices!: Plaque[];
  private difficultyRow!: Plaque;
  private toggles!: Plaque[];
  private machineBtn!: Plaque;
  private chips!: Plaque[];
  private btnL!: Plaque;
  private btnR!: Plaque;
  private acceptHot!: Hot;
  private pauseHot!: Hot;
  private giftHot!: Hot;
  private dailyHot!: Hot;
  private lensHot!: Hot;
  private helperHot!: Hot;
  private stepHelpHot!: Hot;
  /** The scroll as a tap target (a race only): it opens the full-screen checklist. */
  private checklistHot!: Hot;
  /** The steps the bench's scroll shows in a race (`setChecklist`), or null: the blueprint list. */
  private checklist: ChecklistFace | null = null;
  private choiceHots: Hot[] = [];
  /** What the lens medallion was last painted as, so the per-frame check repaints only on a change. */
  private lensLit = false;
  private lensHover = false;
  private helperHover = false;
  /** Intricate assembly (ADR-050): the step list the director gave, the Helper's state, and its timers (seconds). */
  private assembly: AssemblyView | null = null;
  private helperState: HelperView = NO_HELPER;
  private helperOfferAge = 0;
  private helperCooldown = 0;
  /** Seconds the Helper has been held down, or -1 when it is not. */
  private helperHold = -1;
  /** Seconds left of the Master "?" showing the current step. */
  private stepReveal = 0;
  /**
   * The level before the first press of the Pause row in this pause, or null. The director hears the level only when Pause closes, so cycling Standard to
   * Relaxed (through Master, whose trays, once out, stay out) never re-plans the build through a level the player only passed on the way.
   */
  private levelBeforeCycle: Difficulty | null = null;
  private masterOn: boolean;
  private runHot!: Hot;
  private adjustHot!: Hot;
  /** The panel's buttons: live only while the panel shows them. */
  private readonly panelHots: Hot[] = [];
  private panelKind: View['panel'] = 'none';
  private readonly glbs: GlbInteraction[] = [];

  // Content state
  private blueprint: BlueprintView | null = null;
  private filled = new Set<string>();
  private wind = { units: 0, max: 8 };
  private giftState = { machines: [] as MachineId[], index: 0, engraving: ENGRAVINGS[0].id as EngravingId, busy: false, lines: [] as string[] };
  private closeLinkBox: (() => void) | null = null;

  constructor(
    world: World,
    private readonly opt: FlowUiOptions,
  ) {
    this.world = world;
    this.session = opt.session;
    this.masterOn = opt.assembly?.masterAvailable ?? MASTER_AVAILABLE;
    this.factory = opt.createCanvas ?? domCanvas;
    this.local = freshLocal();
    // A returning player's town is already out: the introduction plays once (PRODUCT_SPEC §3.2).
    if (this.session.mode !== 'intro' || opt.race === true) this.local.trunk = 'gone';
  }

  // ---- Public API --------------------------------------------------------------------------------------------------------

  /** Loads the props and builds the surfaces. Call once, after the scene exists and before the first frame that needs the UI. */
  async init(): Promise<void> {
    await ensureFonts();
    const stage = this.opt.stage ?? this.world.getSceneEntity(STAGE_NODE);
    if (!stage?.object3D) throw new Error('FlowUi needs the stage root (scene node "stage").');
    this.stage = stage;
    const load = this.opt.loadGlb ?? defaultLoad;
    // In the race the trunk, the letter's envelope and the parcel never show: they are not downloaded, and empty groups stand in for them.
    const race = this.opt.race === true;
    const standIn = (name: string) => (race ? Promise.resolve(Object.assign(new Group(), { name })) : undefined);
    const [trunk, envelope, parcel, sheet, tray, bench] = await Promise.all([
      standIn('Trunk') ?? load(GLB.trunk),
      standIn('Envelope') ?? load(GLB.envelope),
      standIn('Parcel') ?? load(GLB.parcel),
      load(GLB.sheet),
      load(GLB.tray),
      load(GLB.bench),
    ]);
    const roots = [trunk, envelope, parcel, sheet, tray, bench];
    if (this.opt.materials) await this.libraryMaterials(roots, this.opt.materials);
    this.buildTrunk(trunk);
    this.buildBench(bench, tray, sheet, parcel);
    this.buildEnvelope(envelope);
    this.buildSurfaces();
    this.lastScale = this.scale();
    this.ready = true;
    this.applySnap();
    this.sync();
  }

  /** Call after any mode change the UI did not make itself. */
  onModeChange(_mode?: Mode): void {
    this.sync();
  }

  /** The town's models are loading, in, or could not be loaded: once the trunk has opened, a slip over the town says so (`View.townCue`). */
  setTownLoad(state: TownLoad): void {
    if (state === this.townLoad) return;
    this.townLoad = state;
    this.sync();
  }

  /**
   * Hides the 3D run sign (the post, the Run plaque and the wind slip), the blueprint sheet and the lens, Helper and pause medallions while the page's own panels carry
   * Run, the wind count, the letter and the medallions: a phone held upright, where the sign would sit under the clock, the sheet's text would read sideways and the
   * medallions beside the bench would float over the timer. The plaques still answer `pressPlaque` (they are only not drawn), so the page's Run and Helper medallions work the same.
   */
  setSignHidden(hidden: boolean): void {
    if (hidden === this.signHidden) return;
    this.signHidden = hidden;
    this.sync();
  }

  /** Wind counter and the Run control while winding (INTERACTION_SPEC §10, UI_UX_SPEC §12). */
  setWind(units: number, max: number): void {
    this.wind = { units, max };
    if (this.ready) this.paintSign();
  }

  /** Forgets the last verdict (the race starts another go): the sign shows the wind counter again. Call after the session is back in Build. */
  clearResult(): void {
    this.local.result = null;
    this.sync();
  }

  /** The solver's verdict after Run: the machine shows it, and a small label says it in words (UI_UX_SPEC §13). */
  showResult(result: Pick<SolveResult, 'status' | 'jamReason' | 'wrongTargets' | 'missingSockets'>, hints?: ResultHints): void {
    this.local.result = describeResult(result, hints);
    this.sync();
  }

  /** The blueprint sheet's content: the machine's name and its numbered slots. */
  showBlueprint(view: BlueprintView): void {
    this.blueprint = view;
    this.filled = new Set();
    const had = this.assembly !== null;
    this.assembly = null; // a build with stages calls `setAssembly` after this
    this.stepReveal = 0;
    if (!this.ready) return;
    if (had) this.sync();
    else this.paintBlueprint();
  }

  /** A race: the scroll shows these steps in large type instead of the parts list, and a tap on it opens the full sheet. `null` brings the parts list back. */
  setChecklist(face: ChecklistFace | null): void {
    this.checklist = face;
    if (!this.ready) return;
    this.paintBlueprint();
    this.showChecklistHot();
  }

  /**
   * The step list of a build with stages (ADR-050): the sheet shows its stage rows, the current step and the progress dial, and the Helper
   * medallion appears with the tray. Call it after `showBlueprint` and again as parts seat and are removed; `null` is the classic sheet.
   * Ignored while `options.assembly.enabled` is false.
   */
  setAssembly(view: AssemblyView | null): void {
    const was = this.assembly !== null;
    this.assembly = this.opt.assembly?.enabled === true ? view : null;
    if (!this.ready) return;
    if (was !== (this.assembly !== null)) this.sync();
    else this.paintBlueprint();
  }

  /** The Helper's glow and slip (design §7.1, §7.3). The director raises `offer` after mistakes or idle time and lowers it on progress. */
  setHelper(view: HelperView): void {
    if (view.offer && !this.helperState.offer) this.helperOfferAge = 0;
    this.helperState = view;
    if (this.ready) this.showHelper(this.view);
  }

  /** Master is offered only if the 3.8 cm bin-pitch spacing test passes (design §3.5): `false` greys it out on the card and skips it in Pause. */
  setMasterAvailable(available: boolean): void {
    if (this.masterOn === available) return;
    this.masterOn = available;
    if (this.ready) this.sync();
  }

  /** Ticks a slot on the sheet as a part is seated or removed. */
  setSlotFilled(slotId: string, filled: boolean): void {
    if (filled === this.filled.has(slotId)) return;
    if (filled) this.filled.add(slotId);
    else this.filled.delete(slotId);
    if (this.ready) this.paintBlueprint();
  }

  /**
   * World positions of the tray's compartments, in order (the `SOCKET_SlotNN` empties of parts_tray.glb), read with the bench seated
   * and the tray risen: the bench slides in and the tray rises as the parcel opens, and parts are seated for where they end up.
   */
  traySlots(): Vector3[] {
    const bench = this.bench.root;
    const tray = this.tray.root;
    const benchAt = bench.position.z;
    const trayAt = tray.position.y;
    bench.position.z = benchZ(this.scale());
    tray.position.y = BENCH.tray.y;
    tray.updateWorldMatrix(true, true);
    const slots: Array<{ name: string; position: Vector3 }> = [];
    tray.traverse((n) => {
      if (/^SOCKET_Slot\d+$/.test(n.name)) slots.push({ name: n.name, position: n.getWorldPosition(new Vector3()) });
    });
    bench.position.z = benchAt;
    tray.position.y = trayAt;
    tray.updateWorldMatrix(true, true);
    return slots.sort((a, b) => (a.name < b.name ? -1 : 1)).map((s) => s.position);
  }

  /**
   * Parts appear in the tray: part `i` is moved to compartment `i` (position only) and pops in, 0.12 s apart. Call it before the
   * parts take their rest pose, since a part that is let go returns to where it was when the scene was loaded.
   */
  revealParts(parts: readonly Object3D[]): void {
    const slots = this.traySlots();
    parts.forEach((object, i) => {
      const slot = slots[i];
      if (slot) {
        const local = object.parent ? object.parent.worldToLocal(slot.clone()) : slot;
        object.position.copy(local);
      }
      const base = object.scale.x;
      const progress = new Progress(0.35);
      progress.go(1, i * 0.12);
      object.scale.setScalar(base * 0.001);
      this.pops.push({ object, base, progress });
    });
  }

  /** Per frame. Steps animations and poses props; allocates nothing. */
  update(dt: number): void {
    if (!this.ready) return;
    const s = this.scale();
    if (s !== this.lastScale) {
      this.lastScale = s;
      this.poseTrunk();
      this.poseBench();
    }
    const yaw = this.stage.object3D?.rotation.y ?? 0;
    if (Math.abs(yaw - this.facedYaw) > 0.017) this.reface(yaw);
    if (xrayFlag.active !== this.lensLit) this.paintLens(); // X-ray also starts from the palm gesture: the lens shows the real state
    if (this.session.mode === 'pause') return; // a paused game stays as it was, animations included
    if (this.helperMed.mesh.visible) this.stepHelper(dt);
    if (this.stepReveal > 0) this.stepRevealing(dt);
    this.stepTrunk(dt);
    if (this.appear.moving || this.flap.moving || this.card.moving) this.stepLetter(dt);
    if (this.slide.moving || this.parcelFlap.moving || this.reveal.moving || this.parcelAway.moving) this.stepBench(dt);
    if (this.pops.length) this.stepPops(dt);
  }

  /** True while the bench is still sliding in or the parcel is opening: what stands on it is still moving (the caddy's bin mouths, ADR-050). */
  benchMoving(): boolean {
    return this.slide.moving || this.parcelFlap.moving || this.reveal.moving || this.parcelAway.moving;
  }

  /** True while a panel (pause, gift, restart, the difficulty card) is on screen: the Helper is quiet then (ADR-050). */
  panelOpen(): boolean {
    return this.panelKind !== 'none';
  }

  dispose(): void {
    this.closeLinkBox?.();
    for (const g of this.glbs) g.dispose();
    for (const d of this.disposables) d();
    for (const h of this.hots) this.setHot(h, false);
    for (const s of this.surfaces) s.dispose();
    this.surfaces.length = 0;
    this.ready = false;
  }

  // ---- Building ---------------------------------------------------------------------------------------------------------

  private scale(): number {
    return this.opt.townScale?.() ?? 1;
  }

  private mount(object: Object3D, parent: Entity = this.stage): Entity {
    return this.world.createTransformEntity(object, { parent });
  }

  /** Makes `entity`'s object answer to rays and pokes (INTERACTION_SPEC §13) once `setHot(hot, true)` is called. */
  private hot(entity: Entity, press: (hit: Object3D) => void, hover?: (on: boolean) => void): Hot {
    const hot = new Hot(entity, press, hover);
    const object = entity.object3D as Object3D;
    object.addEventListener('click', (e) => {
      if (hot.active) press(e.object);
    });
    object.addEventListener('pointerenter', () => hot.active && hover?.(true));
    object.addEventListener('pointerleave', () => hover?.(false));
    this.hots.push(hot);
    return hot;
  }

  private setHot(hot: Hot, active: boolean): void {
    if (hot.active === active) return;
    hot.active = active;
    if (active) {
      hot.entity.addComponent(RayInteractable, {});
      hot.entity.addComponent(PokeInteractable, {});
    } else {
      hot.entity.removeComponent(RayInteractable);
      hot.entity.removeComponent(PokeInteractable);
      hot.hover?.(false);
    }
  }

  /** A surface or plaque as a pressable child of `parent`, at `position`. */
  private button(surface: Surface, parent: Entity, press: () => void, hover?: (on: boolean) => void): Hot {
    return this.hot(this.mount(surface.mesh, parent), () => press(), hover);
  }

  private async libraryMaterials(roots: Object3D[], registry: MaterialRegistry): Promise<void> {
    const names = new Set<string>();
    for (const root of roots) {
      root.traverse((n) => {
        const m = (n as Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) if (mat.name.startsWith('Mat_')) names.add(mat.name);
      });
    }
    await registry.loadTextures(names);
    for (const root of roots) applyLibraryMaterials(root, registry);
  }

  private buildTrunk(root: Object3D): void {
    const entity = this.mount(root);
    this.glbs.push(setupGlbInteraction(this.world, root));
    // The collider is a 1.8 cm sphere at the top of the latch plate; a pinch on the brass plate itself counts as well.
    const hot = this.hot(entity, (hit) => {
      if ((hit.userData.gfProxy as { purpose?: string } | undefined)?.purpose === 'latch' || /latch/i.test(hit.name)) this.pinchLatch();
    });
    this.trunk = { root, entity, hot, hinge: findHinge(root, 'PIV_Lid') };
    root.visible = false;
  }

  private buildEnvelope(root: Object3D): void {
    const entity = this.mount(root);
    this.glbs.push(setupGlbInteraction(this.world, root));
    const hot = this.hot(entity, () => this.openEnvelope());
    this.envelope = { root, entity, hot, hinge: findHinge(root, 'PIV_Flap') };
    root.visible = false;
  }

  private buildBench(benchRoot: Object3D, trayRoot: Object3D, sheetRoot: Object3D, parcelRoot: Object3D): void {
    const bench = this.mount(benchRoot);
    this.bench = { root: benchRoot, entity: bench };
    const trayEntity = this.mount(trayRoot, bench);
    trayRoot.position.set(BENCH.tray.x, BENCH.tray.y, BENCH.tray.z);
    this.tray = { root: trayRoot, entity: trayEntity };
    const sheetEntity = this.mount(sheetRoot, bench);
    sheetRoot.position.set(BENCH.blueprint.x, BENCH.blueprint.y, BENCH.blueprint.z);
    // A race's scroll is the checklist, set in big type: its texture is sharper (6000 px per metre) and the paper is a tap target.
    const overlay = new Surface(this.factory, SHEET_PAPER.w, SHEET_PAPER.h, this.opt.race === true ? RACE_SHEET_PX_PER_M : PX_PER_M);
    overlay.mesh.rotation.x = -Math.PI / 2;
    overlay.mesh.position.y = SHEET_PAPER.y;
    overlay.mesh.name = 'UI_Checklist';
    sheetRoot.add(overlay.mesh);
    this.sheet = { root: sheetRoot, entity: sheetEntity, overlay };
    this.checklistHot = this.hot(this.world.createTransformEntity(overlay.mesh, { parent: sheetEntity }), () => this.openChecklist());
    const parcelEntity = this.mount(parcelRoot, bench);
    parcelRoot.position.set(BENCH.blueprint.x, BENCH.blueprint.y, BENCH.blueprint.z);
    this.glbs.push(setupGlbInteraction(this.world, parcelRoot));
    const hot = this.hot(parcelEntity, () => this.openParcel());
    this.parcel = { root: parcelRoot, entity: parcelEntity, hot, hinge: findHinge(parcelRoot, 'PIV_Flap') };
    for (const o of [benchRoot, trayRoot, sheetRoot, parcelRoot]) o.visible = false;
  }

  private buildSurfaces(): void {
    const f = this.factory;
    const stage = this.stage;
    const place = (s: Surface, p: { x: number; y: number; z: number }): Entity => {
      s.mesh.position.set(p.x, p.y, p.z);
      s.mesh.visible = false;
      return this.mount(s.mesh, stage);
    };

    // The reading card and its Accept plaque share a group so they rise and face the player together.
    this.cardGroup = new Group();
    this.cardGroup.visible = false;
    const cardEntity = this.mount(this.cardGroup);
    this.cardPaper = new Surface(f, 0.22, 0.15);
    this.cardGroup.add(this.cardPaper.mesh);
    this.accept = new Plaque(f, 0.09, 0.034);
    this.accept.mesh.name = 'UI_Accept';
    this.accept.mesh.position.set(0, -0.108, 0.003);
    this.acceptHot = this.button(this.accept, cardEntity, () => this.acceptLetter(), (on) => this.accept.set('Accept', on ? 'hover' : 'idle'));
    this.accept.set('Accept');
    this.closingCard = new Surface(f, 0.22, 0.12);
    place(this.closingCard, READING_SPOT);
    this.hint = new Surface(f, 0.15, 0.04);
    place(this.hint, { x: 0, y: 0.2, z: 0.1 });

    // Pause and gift medallions.
    this.pauseMed = new Surface(f, 0.05, 0.05);
    this.giftMed = new Surface(f, 0.05, 0.05);
    this.pauseMed.mesh.name = 'UI_Pause';
    this.giftMed.mesh.name = 'UI_Gift';
    const pauseEntity = place(this.pauseMed, PAUSE_SPOT);
    const giftEntity = place(this.giftMed, GIFT_SPOT);
    const medHover = (s: Surface, glyph: 'pause' | 'gift' | 'repair', label: string) => (on: boolean) => s.paint(`${glyph}|${on}`, (c, w) => paintMedallion(c, w, glyph, label, on));
    const pauseHover = medHover(this.pauseMed, 'pause', 'Pause');
    const giftHover = medHover(this.giftMed, 'gift', 'Gift');
    pauseHover(false);
    giftHover(false);
    this.pauseHot = this.hot(pauseEntity, () => this.pauseGame(), pauseHover);
    this.giftHot = this.hot(giftEntity, () => this.openGift(), giftHover);
    this.dailyMed = new Surface(f, 0.05, 0.05);
    this.dailyMed.mesh.name = 'UI_Daily';
    const dailyEntity = place(this.dailyMed, DAILY_SPOT);
    const dailyHover = medHover(this.dailyMed, 'repair', 'Repair');
    dailyHover(false);
    this.dailyHot = this.hot(dailyEntity, () => this.startDaily(), dailyHover);

    // The lens: the accessible way to X-ray (INTERACTION_SPEC §11), lit while X-ray shows, and the slip that points to it.
    this.lensMed = new Surface(f, 0.05, 0.05);
    this.lensMed.mesh.name = 'UI_Lens';
    this.lensHot = this.hot(
      place(this.lensMed, LENS_SPOT),
      () => this.toggleLens(),
      (on) => {
        this.lensHover = on;
        this.paintLens();
      },
    );
    this.lensHint = new Surface(f, 0.17, 0.045);
    this.lensHint.mesh.name = 'UI_XrayHint';
    place(this.lensHint, LENS_HINT_SPOT);

    // The Helper (ADR-050): a medallion above Pause with a halo ring for its offer glow (an opacity, never a repaint), and its one-line slip.
    this.helperMed = new Surface(f, 0.05, 0.05);
    this.helperMed.mesh.name = 'UI_Helper';
    this.helperHalo = new Mesh(new RingGeometry(HALO.inner, HALO.outer, 40), new MeshBasicMaterial({ color: PALETTE.lamp, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    this.helperHalo.position.z = -0.0005;
    this.helperHalo.visible = false;
    this.helperHalo.raycast = () => undefined; // the halo is light, not a target
    this.helperMed.mesh.add(this.helperHalo);
    this.disposables.push(() => {
      this.helperHalo.geometry.dispose();
      (this.helperHalo.material as MeshBasicMaterial).dispose();
    });
    const helperEntity = place(this.helperMed, HELPER_SPOT);
    this.helperHot = this.hot(helperEntity, () => this.pressHelper(false), (on) => {
      this.helperHover = on;
      this.paintHelper();
    });
    // A hold in hands mode is the third rung at once (design §7.2); a tap arrives as a click, which IWSDK only sends for a press shorter than 0.8 s.
    const helperObject = helperEntity.object3D as Object3D;
    helperObject.addEventListener('pointerdown', () => {
      if (this.helperHot.active) this.helperHold = 0;
    });
    helperObject.addEventListener('pointerup', () => (this.helperHold = -1));
    helperObject.addEventListener('pointerleave', () => (this.helperHold = -1));
    this.helperHint = new Surface(f, 0.15, 0.04);
    this.helperHint.mesh.name = 'UI_HelperHint';
    place(this.helperHint, HELPER_HINT_SPOT);
    this.paintHelper();

    // The "?" corner of the sheet (Master): lies flat on the paper, in the page's own plane (layout.ts STEP_HELP).
    this.stepHelp = new Plaque(f, STEP_HELP.size, STEP_HELP.size);
    this.stepHelp.mesh.name = 'UI_StepHelp';
    this.stepHelp.mesh.rotation.x = -Math.PI / 2;
    this.stepHelp.mesh.position.set(STEP_HELP.x, SHEET_PAPER.y + 0.0015, -STEP_HELP.y);
    this.stepHelp.mesh.visible = false;
    this.stepHelp.set(STEP_SHEET.helpLabel);
    this.stepHelpHot = this.button(this.stepHelp, this.sheet.entity, () => this.showStepNow(), (on) => this.stepHelp.set(STEP_SHEET.helpLabel, on ? 'hover' : 'idle'));

    // The town's models are late (or could not be fetched): a slip over the town, and a plaque that tries again (`View.townCue`).
    this.townSlip = new Surface(f, 0.15, 0.056);
    this.townSlip.mesh.name = 'UI_TownWait';
    place(this.townSlip, TOWN_WAIT_SPOT);
    this.townRetry = new Plaque(f, 0.09, 0.034);
    this.townRetry.mesh.name = 'UI_TownRetry';
    this.townRetryHot = this.hot(place(this.townRetry, TOWN_RETRY_SPOT), () => this.retryTown(), (on) => this.townRetry.set(TOWN_WAIT.retry, on ? 'hover' : 'idle'));
    this.townRetry.set(TOWN_WAIT.retry);

    // The run sign: a post, the Run plaque, an Adjust plaque after a failed run, and one slip for the counter or the result.
    this.signGroup = new Group();
    this.signGroup.visible = false;
    const signEntity = this.mount(this.signGroup, this.bench.entity);
    const post = new Mesh(new CylinderGeometry(0.0025, 0.0025, RUN_SIGN_HEIGHT - 0.012, 8), new MeshBasicMaterial({ color: PALETTE.brass }));
    post.position.set(0, (RUN_SIGN_HEIGHT - 0.012) / 2, -0.004); // behind the plaques, so it never pokes through them
    this.signGroup.add(post);
    this.runPlaque = new Plaque(f, RUN_PLAQUE.w, RUN_PLAQUE.h);
    this.runPlaque.mesh.position.set(0, RUN_SIGN_HEIGHT, 0);
    this.runPlaque.mesh.name = 'UI_Run';
    this.adjustPlaque = new Plaque(f, RUN_PLAQUE.w, RUN_PLAQUE.h);
    this.adjustPlaque.mesh.name = 'UI_Adjust';
    this.adjustPlaque.mesh.position.set(0, RUN_SIGN_HEIGHT - 0.04, 0); // under Run, so no plaque hangs over the blueprint
    this.signSlip = new Surface(f, RUN_SIGN_SLIP.w, RUN_SIGN_SLIP.h);
    this.signSlip.mesh.position.set(0, RUN_SIGN_SLIP_HEIGHT, 0);
    this.signGroup.add(this.signSlip.mesh);
    this.runHot = this.button(this.runPlaque, signEntity, () => this.press({ type: 'run' }), (on) => this.paintRun(on));
    this.adjustHot = this.button(this.adjustPlaque, signEntity, () => this.adjust(), (on) => this.adjustPlaque.set('Adjust', on ? 'hover' : 'idle'));
    this.adjustPlaque.set('Adjust');
    this.signGroup.position.set(BENCH.runSign.x, BENCH.runSign.y, BENCH.runSign.z);
    this.bench.root.add(this.signGroup);

    // Pause, restart and gift panels share one group at the reading spot.
    this.panelGroup = new Group();
    this.panelGroup.visible = false;
    const panelEntity = this.mount(this.panelGroup);
    this.panelBase = new Surface(f, PAUSE_PANEL_BASE.w, PAUSE_PANEL_BASE.h);
    this.panelTallBase = new Surface(f, PANEL_TALL.w, PANEL_TALL.h);
    this.panelGiftBase = new Surface(f, PANEL_GIFT.w, PANEL_GIFT.h);
    this.panelDifficultyBase = new Surface(f, PANEL_DIFFICULTY.w, PANEL_DIFFICULTY.h);
    this.panelGroup.add(this.panelBase.mesh, this.panelTallBase.mesh, this.panelGiftBase.mesh, this.panelDifficultyBase.mesh);
    this.toggles = SETTING_ROWS.map((row, i) => {
      const p = new Plaque(f, SETTING_PLAQUE.w, SETTING_PLAQUE.h);
      p.mesh.name = `UI_Toggle_${row.key}`;
      p.mesh.position.z = 0.003;
      this.panelGroup.add(p.mesh);
      this.hotButton(p, panelEntity, () => this.toggle(i));
      return p;
    });
    // The Difficulty row of the pause panel, and the three answers of the first-build card (ADR-050).
    this.difficultyRow = new Plaque(f, SETTING_PLAQUE.w, SETTING_PLAQUE.h);
    this.difficultyRow.mesh.name = 'UI_Difficulty';
    this.difficultyRow.mesh.position.z = 0.003;
    this.panelGroup.add(this.difficultyRow.mesh);
    this.hotButton(this.difficultyRow, panelEntity, () => this.cycleDifficulty());
    this.choices = DIFFICULTY_ORDER.map((d, i) => {
      const p = new Plaque(f, CHOICE.w, CHOICE.h);
      p.mesh.name = `UI_Difficulty_${d}`;
      p.mesh.position.set(0, CHOICE.y0 - i * CHOICE.step, 0.003);
      this.panelGroup.add(p.mesh);
      this.choiceHots.push(this.hotButton(p, panelEntity, () => this.chooseDifficulty(d)));
      return p;
    });
    this.btnL = new Plaque(f, PANEL_BUTTON.w, PANEL_BUTTON.h);
    this.btnR = new Plaque(f, PANEL_BUTTON.w, PANEL_BUTTON.h);
    this.machineBtn = new Plaque(f, 0.21, 0.032);
    this.btnL.mesh.name = 'UI_PanelLeft';
    this.btnR.mesh.name = 'UI_PanelRight';
    this.machineBtn.mesh.name = 'UI_Machine';
    for (const p of [this.btnL, this.btnR, this.machineBtn]) {
      p.mesh.position.z = 0.003;
      this.panelGroup.add(p.mesh);
    }
    // The machine selector sits in the band between the message lines and the first engraving row (it used to be left at the panel's
    // centre, behind the chips, a dim stray plaque).
    this.machineBtn.mesh.position.y = GIFT_MACHINE_ROW_Y;
    this.hotButton(this.btnL, panelEntity, () => this.panelLeft());
    this.hotButton(this.btnR, panelEntity, () => this.panelRight());
    this.hotButton(this.machineBtn, panelEntity, () => this.cycleMachine());
    this.chips = ENGRAVINGS.map((e, i) => {
      const p = new Plaque(f, 0.122, 0.03);
      p.mesh.name = `UI_Engraving_${e.id}`;
      p.mesh.position.set(i % 2 === 0 ? -0.067 : 0.067, 0.028 - Math.floor(i / 2) * 0.036, 0.003);
      this.panelGroup.add(p.mesh);
      this.hotButton(p, panelEntity, () => this.pickEngraving(e.id));
      return p;
    });
    this.surfaces.push(this.sheet.overlay, this.cardPaper, this.accept, this.closingCard, this.hint, this.pauseMed, this.giftMed, this.dailyMed, this.lensMed, this.lensHint, this.townSlip, this.townRetry, this.signSlip, this.runPlaque, this.adjustPlaque);
    this.surfaces.push(this.panelBase, this.panelGiftBase, this.btnL, this.btnR, this.machineBtn, ...this.toggles, ...this.chips);
    this.surfaces.push(this.helperMed, this.helperHint, this.stepHelp, this.panelTallBase, this.panelDifficultyBase, this.difficultyRow, ...this.choices);
  }

  /** A plaque that is a child of the panel group: it is already in the group's tree, so only its entity is created here. */
  private hotButton(plaque: Plaque, parent: Entity, press: () => void): Hot {
    const entity = this.world.createTransformEntity(plaque.mesh, { parent });
    const hot = this.hot(entity, () => press());
    this.panelHots.push(hot);
    return hot;
  }

  // ---- Sync: the mode state decides what exists (view.ts) ---------------------------------------------------------------

  private sync(): void {
    if (!this.ready) return;
    const letter = this.session.letter;
    const view = viewFor(this.session.modeState, this.local, {
      letter,
      closing: this.session.closing,
      giftAvailable: this.session.giftAvailable,
      dailyAvailable: this.session.dailyRepair(dateKey(new Date())) !== null,
      xrayHint: this.session.save.settings.xrayHint,
      helper: this.assembly !== null || this.opt.race === true,
      chooseDifficulty: this.opt.race !== true && this.assemblyOn() && this.session.save.settings.difficulty === null && (this.opt.assembly?.deepBuild(letter) ?? false),
      townLoad: this.townLoad,
      race: this.opt.race === true,
    });
    const before = this.view;
    this.view = view;

    // A returning or restarted session: put the props back to their start.
    if (this.session.mode === 'intro' && this.local.trunk === 'gone') this.resetTrunk();
    if ((letter?.id ?? null) !== this.shownLetter) {
      this.shownLetter = letter?.id ?? null;
      this.local.envelope = 'sealed';
      this.flap.jump(0);
      this.card.jump(0);
      this.appear.jump(0);
      if (letter) this.appear.go(1, this.local.trunk === 'withdrawing' ? 1.6 : 0.4);
    }
    if (view.bench && !before?.bench) this.resetBench();
    if (!view.bench && before?.bench) this.local.result = null;

    // While a panel is up, nothing under it answers (a paused game stays as it was, and untouched).
    const free = view.panel === 'none';

    // Trunk
    this.trunk.root.visible = view.trunk;
    this.setHot(this.trunk.hot, free && view.trunk && this.local.trunk === 'closed');
    this.poseTrunk();

    // Letter
    const showEnvelope = view.envelope !== 'hidden';
    this.envelope.root.visible = showEnvelope && this.appear.value > 0;
    this.setHot(this.envelope.hot, free && view.envelope === 'sealed' && this.appear.value >= 1);
    this.poseLetter();
    this.setHot(this.acceptHot, free && view.envelope === 'open' && this.card.value >= 1);
    if (letter) this.paintLetter(letter);
    const closing = this.session.closing;
    this.closingCard.mesh.visible = view.closingCard;
    if (closing) this.closingCard.paint(closing, (c, w, h) => paintClosing(c, w, h, closing));
    this.faceIfShown(this.closingCard.mesh, view.closingCard);

    // Bench
    for (const o of [this.bench.root]) o.visible = view.bench;
    this.parcel.root.visible = view.parcel !== 'hidden' && this.parcelAway.value < 1;
    this.setHot(this.parcel.hot, free && view.parcel === 'closed');
    this.tray.root.visible = view.tray;
    this.sheet.root.visible = view.blueprint && !this.signHidden;
    this.poseBench();
    this.signGroup.visible = view.runSign && !this.signHidden;
    if (this.signGroup.visible) this.faceHead(this.signGroup, true);
    this.paintSign();
    if (view.blueprint) this.paintBlueprint();

    // Medallions and the hint slip
    this.pauseMed.mesh.visible = view.pauseButton && !this.signHidden;
    this.giftMed.mesh.visible = view.giftButton;
    this.dailyMed.mesh.visible = view.dailyButton;
    this.faceIfShown(this.pauseMed.mesh, view.pauseButton);
    this.faceIfShown(this.giftMed.mesh, view.giftButton);
    this.faceIfShown(this.dailyMed.mesh, view.dailyButton);
    this.setHot(this.pauseHot, free && view.pauseButton);
    this.setHot(this.giftHot, free && view.giftButton);
    this.setHot(this.dailyHot, free && view.dailyButton);
    this.lensMed.mesh.visible = view.lens && !this.signHidden && !this.pageMedallions;
    this.faceIfShown(this.lensMed.mesh, view.lens && !this.signHidden && !this.pageMedallions);
    this.setHot(this.lensHot, free && view.lens);
    this.paintLens();
    this.showXrayHint(view);
    this.showHint(view);
    this.showHelper(view);
    this.showStepHelp(view);
    this.showChecklistHot();
    this.showTownCue(view);

    // Panels
    this.showPanel(view.panel);
    this.facedYaw = this.stage.object3D?.rotation.y ?? 0;
    if (this.levelBeforeCycle !== null && view.panel !== 'pause' && view.panel !== 'restart') this.settleDifficulty();
  }

  /** The stage turned (the table anchor settled, or the player recentred): every billboard that is showing turns to face the player again. */
  private reface(yaw: number): void {
    this.facedYaw = yaw;
    if (this.cardGroup.visible) this.faceHead(this.cardGroup);
    if (this.closingCard.mesh.visible) this.faceHead(this.closingCard.mesh);
    if (this.hint.mesh.visible) this.faceHead(this.hint.mesh);
    if (this.pauseMed.mesh.visible) this.faceHead(this.pauseMed.mesh);
    if (this.giftMed.mesh.visible) this.faceHead(this.giftMed.mesh);
    if (this.dailyMed.mesh.visible) this.faceHead(this.dailyMed.mesh);
    if (this.lensMed.mesh.visible) this.faceHead(this.lensMed.mesh);
    if (this.lensHint.mesh.visible) this.faceHead(this.lensHint.mesh);
    if (this.helperMed.mesh.visible) this.faceHead(this.helperMed.mesh);
    if (this.helperHint.mesh.visible) this.faceHead(this.helperHint.mesh);
    if (this.townSlip.mesh.visible) this.faceHead(this.townSlip.mesh);
    if (this.townRetry.mesh.visible) this.faceHead(this.townRetry.mesh);
    if (this.signGroup.visible) this.faceHead(this.signGroup, true);
    if (this.panelGroup.visible) this.faceHead(this.panelGroup);
  }

  private cue(cue: 'latch' | 'paper' | 'button'): void {
    this.opt.onEvent?.({ type: 'cue', cue });
  }

  // ---- Actions (a pinch or a poke) ---------------------------------------------------------------------------------------

  private pinchLatch(): void {
    if (this.local.trunk !== 'closed') return;
    this.cue('latch');
    this.local.trunk = 'opening';
    this.lid.go(1);
    this.sync();
  }

  private stepTrunk(dt: number): void {
    if (!this.lid.moving && !this.withdraw.moving) return;
    this.lid.step(dt);
    this.withdraw.step(dt);
    this.poseTrunk();
    if (this.local.trunk === 'opening' && this.lid.value >= 0.5) {
      if (!this.session.openTrunk()) return; // refused: the session is not in the introduction, so the story does not move on
      this.local.trunk = 'withdrawing';
      this.withdraw.go(1, 1.3); // the opened lid stays a moment while the town unfolds, then the trunk sinks away (TOCKTON_DIMENSIONS §4, T1)
      this.opt.onEvent?.({ type: 'trunk-opened' });
      this.sync();
    } else if (this.local.trunk === 'withdrawing' && this.withdraw.value >= 1) {
      this.local.trunk = 'gone';
      this.sync();
    }
  }

  private poseTrunk(): void {
    const t = this.trunk;
    if (t.hinge) applyHinge(t.hinge.node, t.hinge.pivot, this.lid.eased);
    const s = this.scale();
    const e = this.withdraw.eased;
    t.root.scale.setScalar(Math.max(0.001, s * (1 - e)));
    t.root.position.y = -0.2 * s * e;
  }

  private openEnvelope(): void {
    if (this.local.envelope !== 'sealed') return;
    this.cue('paper');
    this.local.envelope = 'open';
    this.flap.go(1);
    this.card.go(1, 0.25);
    this.sync();
  }

  private stepLetter(dt: number): void {
    const appeared = this.appear.value;
    const carded = this.card.value;
    this.appear.step(dt);
    this.flap.step(dt);
    this.card.step(dt);
    this.poseLetter();
    // What can be pressed depends on how far the animations have got (the envelope once it has settled, Accept once the card is up).
    const crossed = (before: number, after: number): boolean => (before === 0) !== (after === 0) || (before < 1) !== (after < 1);
    if (crossed(appeared, this.appear.value) || crossed(carded, this.card.value)) this.sync();
  }

  private poseLetter(): void {
    const env = this.envelope;
    const a = this.appear.eased;
    env.root.position.set(LETTER_SPOT.x, LETTER_SPOT.y + 0.06 * (1 - a), LETTER_SPOT.z);
    env.root.scale.setScalar(0.4 + 0.6 * a);
    if (env.hinge) applyHinge(env.hinge.node, env.hinge.pivot, this.flap.eased);
    const c = this.card.eased;
    this.cardGroup.visible = this.card.value > 0 && this.view?.envelope === 'open' && this.view.panel === 'none';
    this.cardGroup.position.set(READING_SPOT.x, LETTER_SPOT.y + 0.02 + (READING_SPOT.y - LETTER_SPOT.y - 0.02) * c, LETTER_SPOT.z + (READING_SPOT.z - LETTER_SPOT.z) * c);
    this.cardGroup.scale.setScalar(0.25 + 0.75 * c);
    if (this.cardGroup.visible && !this.cardGroup.userData.faced) {
      this.cardGroup.userData.faced = true;
      this.faceHead(this.cardGroup);
    }
    if (!this.cardGroup.visible) this.cardGroup.userData.faced = false;
  }

  private acceptLetter(): void {
    const letter = this.session.letter;
    if (!letter || this.local.envelope !== 'open') return;
    if (!this.session.acceptLetter(letter.id)) return;
    this.cue('button');
    this.local.parcel = 'closed';
    this.opt.onEvent?.({ type: 'letter-accepted', letter });
    this.sync();
  }

  private resetBench(): void {
    if (this.opt.race === true) {
      // The race's bench is already unpacked: the tray and the sheet are out, only the bench slides in.
      this.local.parcel = 'open';
      this.parcelFlap.jump(1);
      this.parcelAway.jump(1);
      this.reveal.jump(1);
      this.slide.jump(0);
      this.slide.go(1);
      this.filled = new Set();
      return;
    }
    this.local.parcel = 'closed';
    this.parcelFlap.jump(0);
    this.parcelAway.jump(0);
    this.reveal.jump(0);
    this.slide.jump(0);
    this.slide.go(1);
    this.filled = new Set();
  }

  private openParcel(): void {
    if (this.local.parcel !== 'closed' || !this.view?.bench) return;
    this.cue('paper');
    this.local.parcel = 'open';
    this.parcelFlap.go(1);
    this.parcelAway.go(1, 0.7);
    this.reveal.go(1, 0.7);
    const letter = this.session.letter;
    this.sync();
    this.opt.onEvent?.({ type: 'parcel-opened', letter });
  }

  private stepBench(dt: number): void {
    this.slide.step(dt);
    this.parcelFlap.step(dt);
    this.parcelAway.step(dt);
    this.reveal.step(dt);
    this.poseBench();
  }

  private poseBench(): void {
    const s = this.scale();
    const e = this.slide.eased;
    this.bench.root.position.set(0, 0, benchZ(s) + 0.22 * (1 - e));
    if (this.parcel.hinge) applyHinge(this.parcel.hinge.node, this.parcel.hinge.pivot, this.parcelFlap.eased);
    const gone = this.parcelAway.eased;
    this.parcel.root.scale.setScalar(Math.max(0.001, 1 - gone));
    this.parcel.root.visible = this.view ? this.view.parcel !== 'hidden' && gone < 1 : false;
    const r = this.reveal.eased;
    this.sheet.root.scale.set(1, Math.max(0.001, r), 1);
    this.tray.root.position.y = BENCH.tray.y - TRAY_RISE * (1 - r);
  }

  private stepPops(dt: number): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.progress.step(dt);
      const e = p.progress.eased;
      p.object.scale.setScalar(Math.max(0.001, p.base * e));
      if (p.progress.value >= 1) {
        p.object.scale.setScalar(p.base);
        this.pops.splice(i, 1);
      }
    }
  }

  private press(event: FlowEvent): void {
    this.cue('button');
    this.opt.onEvent?.(event);
  }

  private adjust(): void {
    if (!this.session.backToBuild()) return;
    this.cue('button');
    this.local.result = null;
    this.opt.onEvent?.({ type: 'adjust' });
    this.sync();
  }

  private pauseGame(): void {
    if (this.session.pause()) {
      this.cue('button');
      this.sync();
    }
  }

  /** The daily repair (ADR-027): the session goes to Build for today's repair, and the integrator sets the machine out when the parcel opens. */
  private startDaily(): void {
    const today = dateKey(new Date());
    const repair = this.session.dailyRepair(today);
    if (!repair || !this.session.beginDailyRepair(today)) return;
    this.cue('button');
    this.opt.onEvent?.({ type: 'daily-repair', repair, date: today });
    this.sync(); // the bench appears with its parcel closed (`resetBench`)
  }

  /** The lens button: X-ray on or off. Inspection only: nothing about the machine changes (GAMEPLAY_SYSTEMS §15). */
  private toggleLens(): void {
    setXRayLens(!isXRayLensOn());
    this.cue('button');
    this.paintLens();
  }

  /** The lens medallion shows whether X-ray is on, from the real flag (gesture or lens), and a lit rim under a pointer. */
  private paintLens(): void {
    this.lensLit = xrayFlag.active;
    const lit = this.lensLit;
    const hover = this.lensHover;
    this.lensMed.paint(`lens|${lit}|${hover}`, (c, w) => paintMedallion(c, w, 'lens', 'X-ray', hover, lit));
  }

  /** The X-ray hint: a slip above the lens after a run that did not work out, a press of the lens. */
  private showXrayHint(view: View): void {
    const show = view.xrayHint && view.panel === 'none' && !this.signHidden;
    this.lensHint.mesh.visible = show;
    if (!show) return;
    this.lensHint.paint(XRAY_HINT.hint, (c, w, h) => paintSlip(c, w, h, XRAY_HINT.title, XRAY_HINT.hint, 'good'));
    this.faceHead(this.lensHint.mesh);
  }

  private openGift(): void {
    if (this.session.openGift()) {
      this.cue('button');
      this.sync();
    }
  }

  private resetTrunk(): void {
    this.local.trunk = 'closed';
    this.lid.jump(0);
    this.withdraw.jump(0);
    this.poseTrunk();
  }

  // ---- Panels: pause, restart, gift -------------------------------------------------------------------------------------

  private showPanel(kind: View['panel']): void {
    const was = this.panelKind;
    this.panelKind = kind;
    this.panelGroup.visible = kind !== 'none';
    if (kind === 'none') {
      for (const hot of this.panelHots) this.setHot(hot, false);
      return;
    }
    // Pause and restart stand in front of the machine on the bench, smaller; the gift panel, shown in the town, and the first-build difficulty card,
    // shown over the closed parcel before a machine stands on the bench, keep the spot behind where the bench stands (layout.ts).
    // The pause panel carries the Difficulty row once the level is chosen (ADR-050): one row taller, growing upward so its bottom edge stays put.
    const compact = kind === 'pause' || kind === 'restart';
    const tall = kind === 'pause' && this.difficultyRowOn();
    const shift = tall ? SETTING_ROW_STEP : 0;
    const scale = compact ? PAUSE_PANEL_SCALE : 1;
    const spot = compact ? PAUSE_PANEL_SPOT : PANEL_SPOT;
    this.panelGroup.position.set(spot.x, spot.y + (shift / 2) * scale, spot.z);
    this.panelGroup.scale.setScalar(scale);
    if (was === 'none') this.faceHead(this.panelGroup);
    if (kind === 'gift' && was !== 'gift') {
      // Reopened later: the machines standing in the town may have changed since the last visit.
      this.giftState.machines = [];
      this.giftState.lines = [];
    }
    const gift = kind === 'gift';
    this.panelBase.mesh.visible = (kind === 'pause' && !tall) || kind === 'restart';
    this.panelTallBase.mesh.visible = tall;
    this.panelGiftBase.mesh.visible = gift;
    this.panelDifficultyBase.mesh.visible = kind === 'difficulty';
    const settings = this.session.save.settings;
    if (kind === 'pause') {
      const rowY = (i: number): number => SETTING_ROW_Y + shift / 2 - i * SETTING_ROW_STEP;
      const captions = SETTING_ROWS.map((row, i) => ({ y: rowY(i) - 0.0235, text: row.hint }));
      if (tall) captions.push({ y: rowY(SETTING_ROWS.length) - 0.0235, text: DIFFICULTY_ROW.hint });
      (tall ? this.panelTallBase : this.panelBase).paint(tall ? 'pause-tall' : 'pause', (c, w, h) => paintPanel(c, w, h, 'Paused', [], 0.2, captions));
      SETTING_ROWS.forEach((row, i) => {
        const on = row.key === 'townLights' ? settings.townLights !== 'auto' : settings[row.key];
        this.toggles[i].set(settingLabel(row, settings), on ? 'on' : 'idle');
        this.toggles[i].mesh.position.y = rowY(i);
      });
      if (tall && settings.difficulty !== null) {
        this.difficultyRow.set(difficultyRowLabel(settings.difficulty));
        this.difficultyRow.mesh.position.y = rowY(SETTING_ROWS.length);
      }
      this.btnL.set('Resume');
      this.btnR.set('Restart chapter');
    } else if (kind === 'restart') {
      this.panelBase.paint('restart', (c, w, h) => paintPanel(c, w, h, 'Start over?', ['This clears your progress.', 'Your settings stay.'], 0.38));
      this.btnL.set('Keep playing');
      this.btnR.set('Restart');
    } else if (kind === 'difficulty') {
      this.paintDifficultyCard();
    } else {
      this.paintGiftPanel();
    }
    for (const t of this.toggles) t.mesh.visible = kind === 'pause';
    this.difficultyRow.mesh.visible = tall;
    for (const c of this.choices) c.mesh.visible = kind === 'difficulty';
    for (const c of this.chips) c.mesh.visible = gift;
    this.btnL.mesh.visible = this.btnR.mesh.visible = kind !== 'difficulty';
    // One machine to gift is the usual case and needs no selector; none (a note) or several (a choice) do.
    this.machineBtn.mesh.visible = gift && this.giftState.machines.length !== 1;
    const row = kind === 'pause' ? PAUSE_BUTTON_ROW_Y - shift / 2 : kind === 'restart' ? -0.06 : -0.122;
    this.btnL.mesh.position.set(-PANEL_BUTTON.x, row, 0.003);
    this.btnR.mesh.position.set(PANEL_BUTTON.x, row, 0.003);
    for (const hot of this.panelHots) this.setHot(hot, (hot.entity.object3D as Object3D).visible);
    // Master stays on the card but is not an answer until its spacing test has passed.
    if (kind === 'difficulty') this.setHot(this.choiceHots[DIFFICULTY_ORDER.indexOf('master')], this.masterOn);
  }

  private panelLeft(): void {
    this.cue('button');
    if (this.panelKind === 'pause') {
      if (this.session.resume()) this.sync();
    } else if (this.panelKind === 'restart') {
      if (this.session.cancelRestart()) this.sync();
    } else if (this.panelKind === 'gift') void this.makeLink();
  }

  private panelRight(): void {
    this.cue('button');
    if (this.panelKind === 'pause') {
      if (this.session.requestRestart()) this.sync();
    } else if (this.panelKind === 'restart') {
      if (this.session.confirmRestart()) {
        this.local.trunk = 'gone'; // `sync` resets the trunk because the mode is the introduction again
        this.local.result = null;
        this.blueprint = null;
        this.assembly = null;
        this.helperState = NO_HELPER;
        this.stepReveal = 0;
        this.filled = new Set();
        this.opt.onEvent?.({ type: 'restarted' });
        this.sync();
      }
    } else if (this.panelKind === 'gift') {
      this.closeLinkBox?.();
      this.closeLinkBox = null;
      if (this.session.closeGift()) this.sync();
    }
  }

  private toggle(i: number): void {
    const row = SETTING_ROWS[i];
    if (row.key === 'townLights') {
      const value = nextTownLights(this.session.save.settings.townLights);
      if (!this.session.setTownLights(value)) return;
      this.cue('button');
      this.opt.onEvent?.({ type: 'town-lights', value });
      this.sync();
      return;
    }
    const value = !this.session.save.settings[row.key];
    if (!this.session.setSetting(row.key, value)) return;
    this.cue('button');
    if (row.key === 'easySnap') this.applySnap();
    this.opt.onEvent?.({ type: 'setting', key: row.key, value });
    this.sync();
  }

  private applySnap(): void {
    const system = this.world.getSystem(SocketSnapSystem);
    if (system) system.config.easySnap.value = this.session.save.settings.easySnap;
  }

  private cycleMachine(): void {
    const g = this.giftState;
    if (g.machines.length < 2) return;
    this.cue('button');
    g.index = (g.index + 1) % g.machines.length;
    g.lines = [];
    this.paintGiftPanel();
  }

  private pickEngraving(id: EngravingId): void {
    this.cue('button');
    this.giftState.engraving = id;
    this.giftState.lines = [];
    this.paintGiftPanel();
  }

  private paintGiftPanel(): void {
    const g = this.giftState;
    if (this.panelKind === 'gift' && g.machines.length === 0) {
      g.machines = [...giftableMachines(this.session.save)];
      g.index = 0;
    }
    const machine = g.machines[g.index];
    const lines = g.lines.length ? g.lines : ['Pick words to engrave,', 'then make the link.'];
    this.panelGiftBase.paint(`gift|${lines.join('/')}`, (c, w, h) => paintPanel(c, w, h, 'Send a gift', lines, 0.14));
    this.machineBtn.set(machine ? `Machine: ${MACHINE_NAMES[machine]}` : 'No machine yet', g.machines.length > 1 ? 'idle' : 'disabled');
    ENGRAVINGS.forEach((e, i) => this.chips[i].set(e.text, e.id === g.engraving ? 'on' : 'idle'));
    this.btnL.set(g.busy ? 'Making link…' : 'Make link', machine && !g.busy ? 'idle' : 'disabled');
    this.btnR.set('Close');
  }

  private async makeLink(): Promise<void> {
    const g = this.giftState;
    const machine = g.machines[g.index];
    const host = this.opt.gift;
    if (!machine || !host || g.busy) return;
    g.busy = true;
    this.paintGiftPanel();
    const outcome = await createGiftLink(host, machine, g.engraving, this.opt.share);
    g.busy = false;
    if (outcome.ok) {
      this.closeLinkBox?.();
      this.closeLinkBox = outcome.delivered === 'shown' ? showLinkInPage(outcome.url) : null;
      g.lines = [
        outcome.delivered === 'copied' ? 'Link copied.' : outcome.delivered === 'shared' ? 'Link shared.' : 'Copy was blocked here. The link waits on the page.',
        shortLink(outcome.url, 40),
      ];
      this.opt.onEvent?.({ type: 'gift-link', machineId: machine, url: outcome.url, delivered: outcome.delivered });
    } else {
      g.lines = [giftMakeErrorText(outcome.error)];
    }
    this.paintGiftPanel();
  }

  // ---- Intricate assembly: difficulty, the Helper, the step sheet's "?" (ADR-050) -------------------------------------------

  private assemblyOn(): boolean {
    return this.opt.assembly?.enabled === true;
  }

  /** Pause shows the Difficulty row once there is a level to show; before the first build the card asks instead. */
  private difficultyRowOn(): boolean {
    return this.assemblyOn() && this.session.save.settings.difficulty !== null;
  }

  private paintDifficultyCard(): void {
    this.panelDifficultyBase.paint('difficulty', (c, w, h) => paintPanel(c, w, h, DIFFICULTY_CARD.title, [], 0, [{ y: -0.13, text: DIFFICULTY_CARD.note }]));
    DIFFICULTY_ORDER.forEach((d, i) => {
      const unavailable = d === 'master' && !this.masterOn;
      const state = unavailable ? 'disabled' : d === RECOMMENDED_DIFFICULTY ? 'on' : 'idle';
      const face = { copy: DIFFICULTY_COPY[d], recommended: d === RECOMMENDED_DIFFICULTY, note: unavailable ? DIFFICULTY_CARD.masterUnavailable : null };
      this.choices[i].paint(`${d}|${state}`, (c, w, h) => paintChoice(c, w, h, face, state));
    });
  }

  /** An answer on the first-build card: it is saved, the director hears of it, and the card goes. */
  private chooseDifficulty(value: Difficulty): void {
    if (this.view?.panel !== 'difficulty' || (value === 'master' && !this.masterOn)) return;
    if (!this.session.setDifficulty(value)) return;
    this.cue('button');
    this.opt.onEvent?.({ type: 'difficulty', value, first: true });
    this.sync();
  }

  /** The Pause row: relaxed, standard, master, round again (Master skipped while it is not available). Saved at once; the director hears it as Pause closes. */
  private cycleDifficulty(): void {
    const current = this.session.save.settings.difficulty;
    if (current === null || this.panelKind !== 'pause') return;
    const value = nextDifficulty(current, this.masterOn);
    if (!this.session.setDifficulty(value)) return;
    this.levelBeforeCycle ??= current;
    this.cue('button');
    this.sync();
  }

  /** Pause has closed after the row was pressed: the level the player left it at goes to the director, once, unless it is the one the build already had. */
  private settleDifficulty(): void {
    const before = this.levelBeforeCycle;
    this.levelBeforeCycle = null; // first: the director's answer may sync the UI again
    const value = this.session.save.settings.difficulty;
    if (value !== null && value !== before) this.opt.onEvent?.({ type: 'difficulty', value, first: false });
  }

  private paintHelper(): void {
    const hover = this.helperHover;
    this.helperMed.paint(`helper|${hover}`, (c, w) => paintMedallion(c, w, 'helper', HELPER_COPY.label, hover));
  }

  /** The medallion, its press and its slip follow the view and the director's `HelperView`. */
  private showHelper(view: View | null): void {
    const shown = view?.helperButton === true;
    const free = view?.panel === 'none';
    const drawn = shown && !this.signHidden; // the page's own Helper medallion carries it while the stage is turned
    this.helperMed.mesh.visible = drawn && !this.pageMedallions;
    this.faceIfShown(this.helperMed.mesh, drawn && !this.pageMedallions);
    this.setHot(this.helperHot, shown && free && this.helperCooldown <= 0);
    if (!drawn) {
      this.helperHalo.visible = false;
      this.helperHold = -1;
    }
    const slip = drawn && free ? this.helperState.slip : null;
    this.helperHint.mesh.visible = slip !== null;
    if (slip !== null) {
      this.helperHint.paint(`slip|${slip}`, (c, w, h) => paintSlip(c, w, h, slip, '', 'good'));
      this.faceHead(this.helperHint.mesh);
    }
  }

  /** Per frame while the medallion shows: the press dip and cooldown, the hold, and the offer's halo. Allocates nothing. */
  private stepHelper(dt: number): void {
    const mesh = this.helperMed.mesh;
    if (this.helperCooldown > 0) {
      this.helperCooldown -= dt;
      if (this.helperCooldown <= 0) {
        this.helperCooldown = 0;
        this.showHelper(this.view); // live again
      }
    }
    mesh.scale.setScalar(this.helperCooldown > HELPER_COOLDOWN_S - 0.18 ? 0.88 : 1);
    (mesh.material as MeshBasicMaterial).opacity = this.helperCooldown > 0 ? 0.6 : 1;
    if (this.helperHold >= 0) {
      this.helperHold += dt;
      if (this.helperHold >= HELPER_HOLD_S) this.pressHelper(true);
    }
    const glow = this.helperState.offer && this.helperCooldown <= 0 && !this.signHidden;
    this.helperHalo.visible = glow;
    if (glow) {
      this.helperOfferAge += dt;
      (this.helperHalo.material as MeshBasicMaterial).opacity = offerGlow(this.helperOfferAge);
    }
  }

  /** A press of the medallion: the offer is answered, the medallion rests for `HELPER_COOLDOWN_S`, and the director's ladder takes it from here. */
  private pressHelper(long: boolean): void {
    if (this.helperCooldown > 0 || this.view?.helperButton !== true || this.view.panel !== 'none') return;
    this.helperCooldown = HELPER_COOLDOWN_S;
    this.helperHold = -1;
    this.helperState = { ...this.helperState, offer: false }; // before the event, so the director's own `setHelper` in answer wins
    this.setHot(this.helperHot, false);
    this.cue('button');
    this.opt.onEvent?.({ type: 'helper', long });
  }

  /** Master: the "?" corner is live only while the sheet shows stage names alone. */
  private showStepHelp(view: View | null): void {
    const live = view?.blueprint === true && view.panel === 'none' && this.assembly !== null && this.session.save.settings.difficulty === 'master' && this.stepReveal <= 0;
    this.stepHelp.mesh.visible = live;
    this.setHot(this.stepHelpHot, live);
  }

  /** The scroll answers a tap while it is on the bench in a race, drawn (not hidden for a phone held upright) and showing the steps. */
  private showChecklistHot(): void {
    const view = this.view;
    this.setHot(this.checklistHot, this.opt.race === true && this.checklist !== null && view?.blueprint === true && view.panel === 'none' && !this.signHidden);
  }

  private openChecklist(): void {
    this.cue('paper');
    this.opt.onEvent?.({ type: 'checklist' });
  }

  private showStepNow(): void {
    if (this.assembly === null || this.session.save.settings.difficulty !== 'master') return;
    this.cue('button');
    this.stepReveal = STEP_REVEAL_S;
    this.paintBlueprint();
    this.showStepHelp(this.view);
  }

  private stepRevealing(dt: number): void {
    this.stepReveal -= dt;
    if (this.stepReveal > 0) return;
    this.stepReveal = 0;
    this.paintBlueprint();
    this.showStepHelp(this.view);
  }

  // ---- Painting and facing ---------------------------------------------------------------------------------------------

  private paintLetter(letter: LetterDef): void {
    this.cardPaper.paint(letter.id, (c, w, h) => paintLetter(c, w, h, letter));
  }

  private paintSign(): void {
    const { units, max } = this.wind;
    const r = this.local.result;
    if (r) this.signSlip.paint(`r|${r.status}|${r.title}|${r.hint}`, (c, w, h) => resultSlip(c, w, h, r));
    else this.signSlip.paint(`w|${units}|${max}`, (c, w, h) => paintSlip(c, w, h, windLabel(units, max), units > 0 ? 'Press Run' : HINTS.wind, units > 0 ? 'good' : 'warn'));
    this.paintRun(false);
    const controls = this.view?.runControls === true && this.view.panel === 'none';
    this.runPlaque.mesh.visible = controls;
    this.adjustPlaque.mesh.visible = controls && r !== null && !r.canContinue;
    this.setHot(this.runHot, controls && units > 0);
    this.setHot(this.adjustHot, this.adjustPlaque.mesh.visible);
  }

  private paintRun(hover: boolean): void {
    const enabled = this.wind.units > 0;
    this.runPlaque.set(this.local.result ? 'Run again' : 'Run', !enabled ? 'disabled' : hover ? 'hover' : 'idle');
  }

  private paintBlueprint(): void {
    const b = this.blueprint;
    if (!b) return;
    const c = this.checklist;
    if (c) {
      this.sheet.overlay.paint(`c|${c.heading}|${c.cue}|${c.rows.map((r) => `${r.label}:${r.done ? 1 : 0}`).join(',')}`, (ctx, w, h) => paintChecklistScroll(ctx, w, h, c));
      return;
    }
    const a = this.assembly;
    if (a) {
      // A build with stages: Master shows stage names only until the "?" is poked (design §6.1, §7.4).
      const titlesOnly = this.session.save.settings.difficulty === 'master' && this.stepReveal <= 0;
      this.sheet.overlay.paint(`${b.title}|${assemblyKey(a, titlesOnly)}`, (c, w, h) => paintStepSheet(c, w, h, b.title, a, titlesOnly));
      return;
    }
    const key = `${b.title}|${b.slots.map((s) => s.id).join(',')}|${[...this.filled].sort().join(',')}`;
    this.sheet.overlay.paint(key, (c, w, h) => paintBlueprint(c, w, h, b.title, b.slots, this.filled));
  }

  private showHint(view: View): void {
    const mode = this.session.mode;
    let text = '';
    let at = { x: 0, y: 0, z: 0 };
    const s = this.scale();
    if (mode === 'intro' && this.local.trunk === 'closed') {
      text = HINTS.latch;
      const l = latchSpot(s);
      at = { x: l.x, y: l.y + 0.07, z: l.z + 0.06 };
    } else if (view.envelope === 'sealed' && this.appear.value >= 1) {
      text = HINTS.envelope;
      at = { x: LETTER_SPOT.x, y: LETTER_SPOT.y + 0.075, z: LETTER_SPOT.z + 0.02 };
    } else if (view.parcel === 'closed') {
      text = HINTS.parcel;
      const p = benchPoint(s, BENCH.blueprint);
      at = { x: p.x, y: p.y + 0.1, z: p.z };
    } else if (view.placeHint) {
      text = HINTS.place;
      const p = benchPoint(s, BENCH.build);
      at = { x: p.x, y: p.y + 0.17, z: p.z };
    }
    if (view.panel !== 'none') text = '';
    this.hint.mesh.visible = text !== '';
    if (!text) return;
    this.hint.paint(text, (c, w, h) => paintSlip(c, w, h, text, '', 'good'));
    this.hint.mesh.position.set(at.x, at.y, at.z);
    this.faceHead(this.hint.mesh);
  }

  /** The wait cue over the town (`View.townCue`): "Waking Tockton…" while its models arrive, or why they did not and a plaque to try again. */
  private showTownCue(view: View): void {
    const cue = view.townCue;
    this.townSlip.mesh.visible = cue !== 'none';
    this.townRetry.mesh.visible = cue === 'failed';
    this.setHot(this.townRetryHot, cue === 'failed');
    if (cue === 'none') return;
    const text = TOWN_WAIT[cue];
    this.townSlip.paint(cue, (c, w, h) => paintSlip(c, w, h, text.title, text.hint, cue === 'failed' ? 'warn' : 'good'));
    this.faceHead(this.townSlip.mesh);
    if (cue === 'failed') this.faceHead(this.townRetry.mesh);
  }

  private retryTown(): void {
    this.cue('button');
    this.opt.onEvent?.({ type: 'town-retry' });
  }

  private faceIfShown(object: Object3D, shown: boolean): void {
    if (shown) this.faceHead(object);
  }

  /** Turns `object`'s +Z towards the player's head. `upright` turns it about the vertical axis only (the run sign's post must not lean). */
  private faceHead(object: Object3D, upright = false): void {
    const head = this.opt.head ? this.opt.head(this.head) : defaultHead(this.world, this.head);
    object.parent?.updateWorldMatrix(true, false);
    object.updateWorldMatrix(true, false);
    if (upright) head.y = object.getWorldPosition(_here).y;
    object.lookAt(head);
  }

  /** Every pointer target the UI owns, by its object's name, and whether it answers to rays and pokes right now. For tests and QA. */
  pressables(): Array<{ name: string; active: boolean; object: Object3D; entity: Entity }> {
    return this.hots.map((h) => ({ name: (h.entity.object3D as Object3D).name, active: h.active, object: h.entity.object3D as Object3D, entity: h.entity }));
  }

  /** Last-resort access for tests and QA. */
  get currentView(): View | null {
    return this.view;
  }
  get localFlow(): Readonly<LocalFlow> {
    return this.local;
  }
}

const _here = new Vector3();

const defaultLoad = async (path: string): Promise<Object3D> => {
  const gltf = await AssetManager.loadGLTF(`${import.meta.env.BASE_URL}assets/models/${path}`);
  return gltf.scene.clone(true);
};

const defaultHead = (world: World, out: Vector3): Vector3 => world.player.head.getWorldPosition(out);

