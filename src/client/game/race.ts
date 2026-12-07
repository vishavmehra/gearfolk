// The race controller's contract (C-CTRL): what the DOM panels read and call. Types only; the race-mode lane implements it.

import type { Challenge, FinishRequest, InitResponse, ScoreCard, TownResponse } from '../../shared/api';
import type { CabinetBadgeId } from '../../shared/badges';
import type { Milestone } from '../../shared/great-clock';
import { plotOfMachine } from '../../shared/content/towns';
import type { PlotId } from '../../shared/game/content';
import { isDecorId } from '../../shared/lists';
import { cleanStatsFrom, flourishAnchors, grandBuildScore, grandStagesDone, isValidDecor, rulesOf, scoreRun, stylePoints, withMedal } from '../../shared/race';
import type { ConditionId } from '../../shared/race';
import type { SolveStatus } from '../../shared/sim';
import { setXRayLensGate } from '../world/interaction/xray-state';
import { commands } from '../touch/commands';
import type { Command, Executor } from '../touch/commands';
import { ApiError, callApi } from './api';
import type { RaceApi } from './api';
import { HELPER_OUT_NOTE, Lamp, noteCondition } from './conditions';
import { compactActions, noCounts, reduceCounters } from './counters';
import type { GrandStageView } from './grand-plan';
import type { CounterRules, Counters } from './counters';
import { ReplayDriver } from './replay';

/** Where the race is: loading the bench, reading the letter, diagnosing, fixing, a test run in progress, a run that came out true, finished. */
export type RacePhase =
  | 'loading'
  | 'letter'
  | 'diagnose'
  | 'fixing'
  | 'running'
  | 'runsTrue'
  | 'finished';

/** Where the ghost replay is (P1.12). The panels show your time beside the top time from the `/api/replay` answer and the score card. */
export interface ReplayState {
  /** True while the recorded actions are being fed to the bench. */
  playing: boolean;
  /** True once the last action has been applied. */
  done: boolean;
  /** Milliseconds into the replay, on the recorded clock. */
  t: number;
  /** The time of the last recorded action, milliseconds. */
  durationMs: number;
}

/** Where the "See Tockton" view is (P1.8): shut, loading the town, showing it, or it could not be loaded (the card stays). */
export type TownPhase = 'closed' | 'loading' | 'open' | 'failed';

/** The state every panel renders from. */
export interface RaceState {
  /** The current phase. */
  phase: RacePhase;
  /** Milliseconds since the race began (the client clock, for the HUD only; the server times the ranked run). */
  elapsedMs: number;
  /** The solver's verdict for the bench as it stands, or null before the first run. */
  status: SolveStatus | null;
  /** True only when the last run's client solve is `runs`; the server checks again. */
  canFinish: boolean;
  /** True while the X-ray lens is on. */
  xray: boolean;
  /** True when this run can be ranked. */
  ranked: boolean;
  /** The day's workshop condition, when it has one (the HUD chip names it, and the Helper and lens controls follow it). */
  condition?: ConditionId;
  /** Low lamp: every use of the X-ray lens has been made, so its control is off while the lens is off. */
  lampSpent?: boolean;
  /** True once a Run has been pressed on this go: Fog on the glass lifts. */
  ran?: boolean;
  /** The score card, once the phase is `finished`. */
  card?: ScoreCard;
  /** The Tinkerer's cabinet badges the finish earned, for the card's "New badge" moment. */
  newBadges?: CabinetBadgeId[];
  /** The ghost replay, once one has been started (P1.12). */
  replayState?: ReplayState;
  /** The town view, once it has been asked for (P1.8). */
  townPhase?: TownPhase;
  /** The flourishes placed so far: anchor id to decor id (P1.2). The controller sends them as `FinishRequest.decor`. */
  decor?: Record<string, string>;
  /** The decor item armed for the next tap on an anchor, or null when none is (P1.2). */
  armedDecor?: string | null;
  /** True while another player's build is on the bench (P1.3). */
  viewing?: boolean;
  /** A Sunday Grand Build only: the open stage and how much of it is in (`game/grand-plan.ts`). Absent on a repair day. */
  stage?: GrandStageView;
}

/** The panels' handle on the race. `run` and `helper` reuse the Run plaque and Helper paths, emitting `click` and the `helper` event. */
export interface RaceController {
  /** Calls `cb` on every state change; returns the unsubscribe. */
  onState(cb: (s: RaceState) => void): () => void;
  /** Presses the Run plaque. */
  run(): void;
  /** Toggles the X-ray lens. */
  toggleXray(): void;
  /** Asks the Helper for a hint (costs thrift). */
  helper(): void;
  /** Sends the finish request and resolves with the score card. */
  finish(): Promise<ScoreCard>;
  /** Resets the bench for another, unranked go. */
  practiceAgain(): void;
  /** Replays recorded actions on the bench (P1.12). Progress is in `RaceState.replayState`. */
  replay?(actions: Command[]): void;
  /** Stops a replay and puts the finished bench back. */
  stopReplay?(): void;
  /** Loads the town after the finish and plays today's wake ripple ("See Tockton", P1.8); resolves once it is showing or has failed (`RaceState.townPhase`). */
  seeTown?(): Promise<void>;
  /** Leaves the town and returns to the score card. */
  leaveTown?(): void;
  /** Arms a decor item for the next tap on a flourish anchor, or puts it down when null (P1.2). */
  armDecor?(item: string | null): void;
  /** Puts a decor item on a flourish anchor, or clears the anchor when `item` is null; false when either id is not on the fixed lists. Updates `RaceState.decor`. */
  placeDecor?(anchor: string, item: string | null): boolean;
  /** Re-seats another player's finished build, and their flourishes, on the bench through the executor ("View", P1.3); false when it could not be shown. */
  viewBuild?(build: Record<string, string>, decor?: Record<string, string>): Promise<boolean>;
  /** Puts the viewer's own finished build back after `viewBuild`. */
  endView?(): void;
  /** The player tapped "Begin the repair" on the letter: the letter goes, the race clock starts and the server is asked for its start stamp. Does nothing outside the letter. */
  begin?(): void;
}

// ---- The implementation ---------------------------------------------------------------------------------------------------
// Everything above is the frozen contract. Below it: the controller the panels get, and the port it needs from the bench.


/** The verdict of one Run, as the bench reports it. `status` is null when the solver could not judge the machine (nothing to show). */
export interface RaceVerdict {
  status: SolveStatus | null;
  /** The finish request's `build` as the bench stood at the run: unlocked sockets whose part changed (see `finishBuild`). */
  build: Record<string, string>;
}

/** What the controller needs from the 3D bench (`Gameplay` implements it; tests fake it). */
export interface RaceBenchPort {
  /** Sets the machine on the bench from today's challenge; resolves once the bench is interactive (parts in the tray, sockets live). */
  begin(challenge: InitResponse['challenge']): Promise<void>;
  /** Presses the Run plaque. False when it is not live (the key is not wound, or the build is not complete). */
  pressRun(): boolean;
  /** Presses the Helper medallion. False when it is not live. */
  pressHelper(): boolean;
  /** Turns the X-ray lens on or off. */
  setXray(on: boolean): void;
  /** Whether the lens is on now. */
  xrayOn(): boolean;
  /** Takes the machine off and sets it out again, as at the start (another, unranked go). With `challenge` it sets that one out instead (an Encore stage; the controller always names today's own so a bench an Encore left is put right). */
  reset(challenge?: Challenge): Promise<void>;
  /** Starts fetching the parts of a challenge that will be set out soon (the Encore's later stages), so that its stage opens without waiting. */
  warm?(challenge: Challenge): void;
  /** Calls `cb` when a Run begins (the machine is complete and wound, and the solver is about to be asked). */
  onRunStart(cb: () => void): () => void;
  /** Calls `cb` with the verdict of every Run, after `onRunStart`. */
  onVerdict(cb: (verdict: RaceVerdict) => void): () => void;
  /** Calls `cb` whenever the lens flips, from any input. */
  onXray(cb: (on: boolean) => void): () => void;
  /** The part id seated in a socket of the machine on the bench now, or null when it is empty. A bench without it cannot take another player's build in place of the one it has. */
  occupantOf?(socket: string): string | null;
  /** Keeps the 2D page drawing for a moment (the render budget idles when nothing touched it); the replay and the view of a build act without a finger. */
  keepAwake?(): void;
  /** A Grand Build only: calls `cb` with where the build stands now and whenever the stage, or how much of it is in, changes. */
  onStage?(cb: (view: GrandStageView) => void): () => void;
}

/** What the controller needs from the flourish props on the bench (`world/decor.ts`; tests fake it). */
export interface DecorPort {
  /** Shows exactly these flourishes (anchor id to decor id) and takes any other away. */
  show(decor: Readonly<Record<string, string>>): void;
  /** Shows or hides the rings that mark where a flourish can go (while a decor item is armed). */
  marks(on: boolean): void;
}

/** What the controller needs from the town view (`game/town-view.ts`; tests fake it). */
export interface TownPort {
  /** Loads the town (Tockton, or Saltwind) the first time, takes the bench out of sight and shows it: the `awake` districts awake, the `ripple` district waking, the night look when `night`. Rejects when it cannot be loaded. */
  open(view: { awake: readonly PlotId[]; ripple: PlotId | null; night: boolean; greatClock?: Milestone }): Promise<void>;
  /** Puts the bench back. */
  close(): void;
}

/** The town is at night from this hour of the device's clock until `NIGHT_UNTIL_HOUR`, the next morning (P2). */
export const NIGHT_FROM_HOUR = 19;
export const NIGHT_UNTIL_HOUR = 6;
export const isNightHour = (hour: number): boolean => hour >= NIGHT_FROM_HOUR || hour < NIGHT_UNTIL_HOUR;

/** The controller as the integrator holds it: the panels' `RaceController` plus what only the boot code needs. */
export interface RaceControllerHandle extends RaceController {
  /** Builds the bench and shows the letter. Resolves when the bench is interactive and has been drawn once (the clock is not running yet); rejects if it cannot be built. Call once; a failed call may be retried. */
  load(): Promise<void>;
  /** Leaves the `letter` phase and starts the race clock and the server's start stamp. Also happens by itself at the first move, or after `LETTER_MS`. */
  begin(): void;
  /** The state as it is now. */
  snapshot(): RaceState;
  /** The commands recorded so far, on the race clock. */
  actions(): Command[];
  /** Puts the finished card's bench back (the machine as the player left it) after an Encore has used it. Does nothing outside `finished`. */
  restore(): void;
  /** Stops listening and ticking. */
  dispose(): void;
}

export interface RaceControllerOptions {
  /** The `/api/init` answer: today's challenge and who is playing. */
  init: InitResponse;
  bench: RaceBenchPort;
  /** The command bus. Defaults to the touch layer's. */
  bus?: Pick<typeof commands, 'subscribe'>;
  /**
   * Resolves when the bench can be seen (the shaders are built and the first picture is drawn). The race clock and the server's start stamp wait for it, so a
   * slow GPU never costs the player time. Defaults to nothing to wait for.
   */
  visible?: () => Promise<void>;
  /** The API calls. Defaults to the real fetch helper. */
  api?: RaceApi;
  /** Milliseconds, monotonic. Defaults to `performance.now`. */
  now?: () => number;
  /** How often the clock publishes a state, milliseconds. */
  tickMs?: number;
  /** How long the letter stays before the race moves on without a tap, milliseconds. */
  letterMs?: number;
  /** The command executor of the touch layer, asked for when it is needed (it is installed after the controller). The replay and the view of a build act through it. */
  executor?: () => Executor | undefined;
  /** The flourish props (P1.2). Without it the flourishes are only counted. */
  decor?: DecorPort;
  /** The town view (P1.8). Without it `seeTown` does nothing. */
  town?: TownPort;
  /** The device's hour, 0 to 23, for the town's night look. Defaults to the clock. */
  hour?: () => number;
  /** How long a build waits for the parts it took off to leave their sockets before it seats the others, milliseconds at most. */
  settleMs?: number;
}

/** The letter leaves by itself after this long if nothing was touched (a safety net: the panels call `begin` when the player taps "Begin the repair"). */
export const LETTER_MS = 60_000;
/** The clock publishes this often. */
export const TICK_MS = 250;

const racing = (phase: RacePhase): boolean => phase !== 'loading' && phase !== 'finished';

/** Creates the controller. It listens to the bus once `load` has made the bench, and ignores it until then. */
export function createRaceController(opt: RaceControllerOptions): RaceControllerHandle {
  const { init } = opt;
  const challenge = init.challenge;
  const workshop = rulesOf(challenge.condition);
  const lamp = new Lamp(challenge.condition);
  /** The bench, with the lamp filled again whenever it is set out afresh (another go, a replay). */
  const bench: RaceBenchPort = {
    ...opt.bench,
    reset: () => {
      lamp.reset();
      if (lamp.limited) set({ lampSpent: false });
      return opt.bench.reset();
    },
  };
  const bus = opt.bus ?? commands;
  const api: RaceApi = opt.api ?? callApi;
  const now = opt.now ?? ((): number => performance.now());
  const tickMs = opt.tickMs ?? TICK_MS;
  const letterMs = opt.letterMs ?? LETTER_MS;
  /** A logged-out player, a past day's post, or a day already ranked: practice only, and no start stamp is asked for. */
  const practiceOnly = init.user === null || init.postDay !== init.today || init.user.rankedDone;
  const rules: CounterRules = { unlocked: new Set(challenge.unlocked), trayParts: new Set(challenge.tray.map((t) => t.partId)) };

  let state: RaceState = { phase: 'loading', elapsedMs: 0, status: null, canFinish: false, xray: false, ranked: false, ...(challenge.condition ? { condition: challenge.condition } : {}), ...(lamp.limited ? { lampSpent: false } : {}) };
  let counters: Counters = noCounts();
  let recorded: Command[] = [];
  let lastBuild: Record<string, string> | null = null;
  let startedAt = 0;
  let clockOn = false;
  let finishedMs = 0;
  let loadStarted = false;
  let loading: Promise<void> = Promise.resolve();
  let loaded = false;
  let again = false; // a practice go after the first: scored here, never sent
  let serverStart: Promise<void> = Promise.resolve();
  let ticker: ReturnType<typeof setInterval> | null = null;
  let letterTimer: ReturnType<typeof setTimeout> | null = null;
  let finishing: Promise<ScoreCard> | null = null;
  let finishBadges: CabinetBadgeId[] = []; // what the server said the finish earned
  let finishedBuild: Record<string, string> | null = null; // the viewer's own finished build, to put back after a replay or another player's build
  let op = 0; // the latest replay or view: an older one that is still setting the bench out gives up
  const anchors = flourishAnchors(challenge.machine);
  const hour = opt.hour ?? ((): number => new Date().getHours());
  const settleMs = opt.settleMs ?? 800;
  const listeners = new Set<(s: RaceState) => void>();
  const unsubscribers: Array<() => void> = [];
  const replayer = new ReplayDriver({ apply: (cmd) => (opt.executor?.()?.apply(cmd) ?? false), onState: (replayState) => set({ replayState }) });

  const elapsed = (): number => (clockOn ? Math.max(0, Math.round(now() - startedAt)) : 0);

  function set(patch: Partial<RaceState>): void {
    const next: RaceState = { ...state, ...patch };
    const changed = (Object.keys(next) as Array<keyof RaceState>).some((key) => next[key] !== state[key]);
    if (!changed) return;
    state = next;
    for (const cb of [...listeners]) {
      try {
        cb(state);
      } catch (e) {
        console.error('[gearfolk] race state listener failed:', e); // one bad panel must not stop the others
      }
    }
  }

  function stopClock(): void {
    if (ticker !== null) clearInterval(ticker);
    if (letterTimer !== null) clearTimeout(letterTimer);
    ticker = null;
    letterTimer = null;
  }

  function startClock(): void {
    stopClock();
    startedAt = now();
    clockOn = true;
    ticker = setInterval(() => {
      if (racing(state.phase)) set({ elapsedMs: elapsed() });
    }, tickMs);
  }

  /** The race begins: the letter goes, the clock starts, and the server stamps its own start. */
  function begin(): void {
    if (!loaded || state.phase !== 'letter') return;
    stopClock(); // the letter's own timer
    set({ phase: 'diagnose', elapsedMs: 0 });
    startClock();
    serverStart = startOnServer(); // the server's clock starts when the player's does
  }

  /** A command from the bus, on the race clock. The phase follows what the machine does (`onRunStart`, `onVerdict`); a command only moves it out of the letter and into fixing. */
  function onCommand(raw: Command): void {
    if (!loaded || !racing(state.phase)) return;
    if (raw.kind === 'helper' && !workshop.helper) return; // the Helper is out: a press that reached the bus is neither a start, nor a count, nor in the record
    if (state.phase === 'letter') begin(); // the first touch is the start: the letter was not needed
    const cmd = { ...raw, t: elapsed() } as Command;
    recorded.push(cmd);
    counters = reduceCounters(counters, cmd, rules);
    const patch: Partial<RaceState> = { elapsedMs: cmd.t };
    switch (cmd.kind) {
      case 'seat':
      case 'pull':
      case 'wind':
        // Any change to the machine puts the last verdict out of date, and a flourish that was armed waits for the next run.
        lastBuild = null;
        patch.canFinish = false;
        if (state.armedDecor) {
          patch.armedDecor = null;
          opt.decor?.marks(false);
        }
        patch.phase = state.phase === 'running' ? state.phase : 'fixing';
        break;
      case 'xray':
        patch.xray = cmd.on;
        break;
      default:
        break;
    }
    set(patch);
  }

  function onRunStart(): void {
    if (!loaded || !racing(state.phase)) return;
    set({ phase: 'running', canFinish: false, elapsedMs: elapsed(), ran: true });
  }

  function onVerdict(verdict: RaceVerdict): void {
    if (!loaded || !racing(state.phase)) return;
    if (verdict.status === 'runs') {
      lastBuild = verdict.build;
      set({ status: verdict.status, canFinish: true, phase: 'runsTrue', elapsedMs: elapsed() });
    } else {
      lastBuild = null;
      set({ status: verdict.status, canFinish: false, phase: 'fixing', elapsedMs: elapsed() });
    }
  }

  async function startOnServer(): Promise<void> {
    if (practiceOnly) return;
    try {
      const res = await api('POST /api/race/start');
      set({ ranked: res.ranked });
    } catch (e) {
      console.warn('[gearfolk] the race could not be started on the server; this run is practice:', e);
      set({ ranked: false });
    }
  }

  /**
   * The swaps the finish request names. A repair's seat is a swap (the ideal fix is one); a Grand Build seats every big part once, so only the seats beyond the
   * socket count are extras (a part put back after a mistake), and the score's free swap covers the first.
   */
  const swapsSent = (): number => (challenge.grand ? Math.max(0, counters.swaps - challenge.unlocked.length) : counters.swaps);

  /** The card for a run that is not sent, or whose send failed: scored here, never ranked. */
  function localCard(build: Record<string, string>, ms: number): ScoreCard {
    const card = challenge.grand
      ? grandBuildScore({ machine: challenge.machine, stages: challenge.grand.stages, stagesDone: grandStagesDone(build, challenge.machine), ms, swaps: swapsSent(), helper: counters.helper })
      : scoreRun({ challenge, build, ms, swaps: counters.swaps, runs: counters.runs, helper: counters.helper });
    const flourish = stylePoints(state.decor, anchors);
    const scored = { ...card, ...(flourish > 0 ? { flourish, total: card.total + flourish } : {}), ranked: false, practice: true, rank: undefined };
    return withMedal(scored, challenge, cleanStatsFrom(counters, recorded)); // the medal and the Clean Repair bonus, as the server lays them over a practice card
  }

  /** The flourishes that go with the finish: none at all is left out of the request. */
  const decorOf = (): Record<string, string> | undefined => (state.decor && Object.keys(state.decor).length > 0 ? state.decor : undefined);

  const townNow = (): TownPhase | undefined => state.townPhase; // read through a call: `state` changes while `seeTown` waits
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  /** Waits until `done` holds, at most `settleMs`: the bench moves on frames, and a part pulled from a socket leaves it on the next one. */
  async function until(done: () => boolean): Promise<void> {
    for (let waited = 0; !done() && waited < settleMs; waited += 30) {
      bench.keepAwake?.();
      await sleep(30);
    }
  }

  /**
   * Puts `build` (socket id to part id, as in a finish request) on a bench that stands as at the start, through the executor: what is in each of its sockets
   * is pulled first (a swap needs the other part loose), then every part is seated. False when the bench cannot take it as asked.
   */
  async function seatBuild(build: Record<string, string>): Promise<boolean> {
    const executor = opt.executor?.();
    if (!executor) return false;
    const wanted = Object.entries(build);
    bench.keepAwake?.();
    for (const [socket, partId] of wanted) {
      const there = bench.occupantOf?.(socket);
      if (there && there !== partId) executor.apply({ kind: 'pull', t: 0, partId: there, socket });
    }
    await until(() => wanted.every(([socket, partId]) => {
      const there = bench.occupantOf?.(socket);
      return !there || there === partId;
    }));
    let all = true;
    for (const [socket, partId] of wanted) {
      if (bench.occupantOf?.(socket) === partId) continue;
      all = executor.apply({ kind: 'seat', t: 0, partId, socket }) && all;
    }
    bench.keepAwake?.();
    return all;
  }

  /** Sets the bench out again and puts the viewer's own finished build, and flourishes, back on it. */
  async function restoreOwn(): Promise<void> {
    const mine = ++op;
    await bench.reset(challenge);
    if (mine !== op) return;
    if (finishedBuild) await seatBuild(finishedBuild);
    if (mine === op) opt.decor?.show(state.decor ?? {});
  }

  /** Whatever the finished card has opened on the bench or in the town is put away (the bench is about to be reset, or the page is going). */
  function putAway(): void {
    op++;
    replayer.reset();
    if (state.townPhase && state.townPhase !== 'closed') opt.town?.close();
    opt.decor?.marks(false);
    opt.decor?.show({});
    set({ replayState: undefined, townPhase: undefined, decor: undefined, armedDecor: undefined, viewing: undefined });
  }

  async function sendFinish(build: Record<string, string>): Promise<ScoreCard> {
    await serverStart; // a start still in flight must land before the finish asks the server for its stamp
    const ms = finishedMs;
    if (again) return localCard(build, ms);
    const decor = decorOf();
    const req: FinishRequest = { day: challenge.day, build, swaps: swapsSent(), runs: counters.runs, helper: counters.helper, xrays: counters.xrays, actions: compactActions(recorded), clientMs: ms, ...(decor ? { decor } : {}) };
    try {
      const res = await api('POST /api/race/finish', req);
      finishBadges = res.newBadges ?? [];
      return res.card;
    } catch (e) {
      // A build the server will not accept, or a ranked run it could not take yet, is the player's to see and retry; a practice run is still theirs to keep.
      if (state.ranked || (e instanceof ApiError && e.status === 422)) throw e;
      console.warn('[gearfolk] the practice run could not be sent; it is scored here:', e);
      return localCard(build, ms);
    }
  }

  const controller: RaceControllerHandle = {
    onState(cb) {
      listeners.add(cb);
      cb(state); // a panel that mounts late paints what is on now
      return () => void listeners.delete(cb);
    },
    run() {
      bench.pressRun();
    },
    toggleXray() {
      const was = bench.xrayOn();
      if (lamp.permits(!was, was)) bench.setXray(!was); // Low lamp: the lens comes on once
    },
    helper() {
      if (workshop.helper) bench.pressHelper();
      else noteCondition(HELPER_OUT_NOTE);
    },
    finish() {
      if (state.phase === 'finished' && state.card) return Promise.resolve(state.card);
      if (finishing) return finishing;
      const build = lastBuild;
      if (!state.canFinish || !build) return Promise.reject(new Error('The machine has not run true yet.'));
      finishedMs = elapsed();
      finishing = sendFinish(build)
        .then((card) => {
          stopClock();
          finishedBuild = build;
          opt.decor?.marks(false);
          set({ phase: 'finished', card, elapsedMs: card.practice ? finishedMs : card.ms, canFinish: false, armedDecor: null, newBadges: finishBadges.length > 0 ? finishBadges : undefined });
          return card;
        })
        .finally(() => {
          finishing = null;
        });
      return finishing;
    },
    practiceAgain() {
      if (state.phase === 'loading') return;
      putAway();
      finishedBuild = null;
      again = true;
      counters = noCounts();
      recorded = [];
      lastBuild = null;
      stopClock();
      finishBadges = [];
      set({ phase: 'loading', status: null, canFinish: false, ranked: false, card: undefined, newBadges: undefined, elapsedMs: 0, ran: false });
      bench
        .reset(challenge)
        .then(() => {
          set({ phase: 'diagnose' });
          startClock();
          set({ elapsedMs: 0 });
        })
        .catch((e: unknown) => console.error('[gearfolk] could not reset the bench:', e));
    },
    load() {
      if (loadStarted) return loading;
      loadStarted = true;
      loading = (async () => {
        try {
          await bench.begin(challenge);
          await opt.visible?.();
        } catch (e) {
          loadStarted = false;
          throw e;
        }
        loaded = true;
        unsubscribers.push(
          bus.subscribe(onCommand),
          bench.onRunStart(onRunStart),
          bench.onVerdict(onVerdict),
          bench.onXray((on) => {
            if (on) lamp.lit();
            set({ xray: on, ...(lamp.limited ? { lampSpent: lamp.spent } : {}) });
          })
        );
        if (lamp.limited) setXRayLensGate((on, wasOn) => lamp.permits(on, wasOn)); // the lens button, a tap on the lens and a replay do not pass `toggleXray`
        if (bench.onStage) unsubscribers.push(bench.onStage((stage) => set({ stage })));
        set({ phase: 'letter' });
        letterTimer = setTimeout(begin, letterMs); // the safety net: the panels normally begin the race when the player taps
      })();
      return loading;
    },
    begin() {
      begin();
    },
    replay(actions) {
      if (state.phase !== 'finished' || !Array.isArray(actions) || state.townPhase === 'open') return;
      const mine = ++op;
      replayer.reset();
      set({ viewing: undefined, replayState: { playing: false, done: false, t: 0, durationMs: 0 } });
      opt.decor?.show({});
      bench
        .reset(challenge)
        .then(() => {
          if (mine !== op) return;
          bench.keepAwake?.();
          replayer.start(actions);
        })
        .catch((e: unknown) => console.error('[gearfolk] could not set the bench for the replay:', e));
    },
    stopReplay() {
      if (!state.replayState) return;
      op++; // a replay still waiting for the bench gives up
      replayer.reset();
      set({ replayState: undefined });
      restoreOwn().catch((e: unknown) => console.error('[gearfolk] could not put the finished bench back:', e));
    },
    async seeTown() {
      if (state.phase !== 'finished' || !opt.town || state.townPhase === 'loading' || state.townPhase === 'open') return;
      if (state.replayState) controller.stopReplay?.();
      set({ townPhase: 'loading' });
      try {
        let town: TownResponse | undefined = init.town;
        try {
          town = await api('GET /api/town');
        } catch (e) {
          console.warn('[gearfolk] the town could not be asked for; showing what the day knew:', e);
        }
        const awake = Object.keys(town?.awake ?? {}).flatMap((m) => plotOfMachine(m) ?? []); // a district of Saltwind has its own wake slot (towns.ts)
        const today = plotOfMachine(town?.todayMachine ?? challenge.machine) ?? plotOfMachine(challenge.machine) ?? null;
        await opt.town.open({ awake: awake.filter((plot) => plot !== today), ripple: today, night: isNightHour(hour()), greatClock: town?.greatClock?.milestone });
        if (townNow() !== 'loading') opt.town.close(); // the player left while it loaded
        else set({ townPhase: 'open' });
      } catch (e) {
        console.warn('[gearfolk] the town could not be shown:', e);
        if (townNow() === 'loading') set({ townPhase: 'failed' });
      }
    },
    leaveTown() {
      if (!state.townPhase || state.townPhase === 'closed') return;
      if (state.townPhase !== 'failed') opt.town?.close();
      set({ townPhase: 'closed' });
    },
    armDecor(item) {
      if (state.phase !== 'runsTrue') return;
      const armed = item !== null && isDecorId(item) ? item : null;
      opt.decor?.marks(armed !== null);
      set({ armedDecor: armed });
    },
    placeDecor(anchor, item) {
      if (state.phase !== 'runsTrue' || !anchors.includes(anchor) || (item !== null && !isDecorId(item))) return false;
      const next = { ...state.decor };
      if (item === null) delete next[anchor];
      else next[anchor] = item;
      opt.decor?.show(next);
      opt.decor?.marks(false);
      set({ decor: next, armedDecor: null });
      return true;
    },
    async viewBuild(build, decor) {
      if (state.phase !== 'finished' || typeof build !== 'object' || build === null || Array.isArray(build) || state.townPhase === 'open') return false;
      if (!Object.values(build).every((part) => typeof part === 'string')) return false;
      const mine = ++op;
      replayer.reset();
      set({ replayState: undefined, viewing: true });
      opt.decor?.show({});
      await bench.reset(challenge);
      if (mine !== op) return false;
      const seated = await seatBuild(build);
      if (mine !== op) return false;
      opt.decor?.show(isValidDecor(challenge.machine, decor) ? (decor ?? {}) : {});
      return seated;
    },
    endView() {
      if (!state.viewing) return;
      set({ viewing: undefined });
      restoreOwn().catch((e: unknown) => console.error('[gearfolk] could not put the finished bench back:', e));
    },
    restore() {
      if (state.phase === 'finished') restoreOwn().catch((e: unknown) => console.error('[gearfolk] could not put the finished bench back:', e));
    },
    snapshot: () => state,
    actions: () => [...recorded],
    dispose() {
      stopClock();
      replayer.reset();
      for (const off of unsubscribers.splice(0)) off();
      if (lamp.limited) setXRayLensGate(null);
      listeners.clear();
    },
  };
  // A Grand Build is one machine for everybody: another player's finished build and the top run's replay would show nothing new, and a replay of stage-by-stage taps
  // cannot be driven through the executor. Taking the methods away hides their buttons (the panels offer what the controller has).
  if (challenge.grand) {
    delete controller.replay;
    delete controller.stopReplay;
    delete controller.viewBuild;
    delete controller.endView;
  }
  return controller;
}
