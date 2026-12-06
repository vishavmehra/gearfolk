// The race controller's contract (C-CTRL): what the DOM panels read and call. Types only; the race-mode lane implements it.

import type { FinishRequest, InitResponse, ScoreCard } from '../../shared/api';
import { scoreRun } from '../../shared/race';
import type { SolveStatus } from '../../shared/sim';
import { commands } from '../touch/commands';
import type { Command } from '../touch/commands';
import { ApiError, callApi } from './api';
import type { RaceApi } from './api';
import { compactActions, noCounts, reduceCounters } from './counters';
import type { CounterRules, Counters } from './counters';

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
  /** The score card, once the phase is `finished`. */
  card?: ScoreCard;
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
  /** Takes the machine off and sets it out again, as at the start (another, unranked go). */
  reset(): Promise<void>;
  /** Calls `cb` when a Run begins (the machine is complete and wound, and the solver is about to be asked). */
  onRunStart(cb: () => void): () => void;
  /** Calls `cb` with the verdict of every Run, after `onRunStart`. */
  onVerdict(cb: (verdict: RaceVerdict) => void): () => void;
  /** Calls `cb` whenever the lens flips, from any input. */
  onXray(cb: (on: boolean) => void): () => void;
}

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
}

/** The letter leaves by itself after this long if nothing was touched (a safety net: the panels call `begin` when the player taps "Begin the repair"). */
export const LETTER_MS = 60_000;
/** The clock publishes this often. */
export const TICK_MS = 250;

const racing = (phase: RacePhase): boolean => phase !== 'loading' && phase !== 'finished';

/** Creates the controller. It listens to the bus once `load` has made the bench, and ignores it until then. */
export function createRaceController(opt: RaceControllerOptions): RaceControllerHandle {
  const { init, bench } = opt;
  const challenge = init.challenge;
  const bus = opt.bus ?? commands;
  const api: RaceApi = opt.api ?? callApi;
  const now = opt.now ?? ((): number => performance.now());
  const tickMs = opt.tickMs ?? TICK_MS;
  const letterMs = opt.letterMs ?? LETTER_MS;
  /** A logged-out player, a past day's post, or a day already ranked: practice only, and no start stamp is asked for. */
  const practiceOnly = init.user === null || init.postDay !== init.today || init.user.rankedDone;
  const rules: CounterRules = { unlocked: new Set(challenge.unlocked), trayParts: new Set(challenge.tray.map((t) => t.partId)) };

  let state: RaceState = { phase: 'loading', elapsedMs: 0, status: null, canFinish: false, xray: false, ranked: false };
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
  const listeners = new Set<(s: RaceState) => void>();
  const unsubscribers: Array<() => void> = [];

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
    if (state.phase === 'letter') begin(); // the first touch is the start: the letter was not needed
    const cmd = { ...raw, t: elapsed() } as Command;
    recorded.push(cmd);
    counters = reduceCounters(counters, cmd, rules);
    const patch: Partial<RaceState> = { elapsedMs: cmd.t };
    switch (cmd.kind) {
      case 'seat':
      case 'pull':
      case 'wind':
        // Any change to the machine puts the last verdict out of date.
        lastBuild = null;
        patch.canFinish = false;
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
    set({ phase: 'running', canFinish: false, elapsedMs: elapsed() });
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

  /** The card for a run that is not sent, or whose send failed: scored here, never ranked. */
  function localCard(build: Record<string, string>, ms: number): ScoreCard {
    const card = scoreRun({ challenge, build, ms, swaps: counters.swaps, runs: counters.runs, helper: counters.helper });
    return { ...card, ranked: false, practice: true, rank: undefined };
  }

  async function sendFinish(build: Record<string, string>): Promise<ScoreCard> {
    await serverStart; // a start still in flight must land before the finish asks the server for its stamp
    const ms = finishedMs;
    if (again) return localCard(build, ms);
    const req: FinishRequest = { day: challenge.day, build, swaps: counters.swaps, runs: counters.runs, helper: counters.helper, actions: compactActions(recorded), clientMs: ms };
    try {
      return (await api('POST /api/race/finish', req)).card;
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
      bench.setXray(!bench.xrayOn());
    },
    helper() {
      bench.pressHelper();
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
          set({ phase: 'finished', card, elapsedMs: card.practice ? finishedMs : card.ms, canFinish: false });
          return card;
        })
        .finally(() => {
          finishing = null;
        });
      return finishing;
    },
    practiceAgain() {
      if (state.phase === 'loading') return;
      again = true;
      counters = noCounts();
      recorded = [];
      lastBuild = null;
      stopClock();
      set({ phase: 'loading', status: null, canFinish: false, ranked: false, card: undefined, elapsedMs: 0 });
      bench
        .reset()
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
        unsubscribers.push(bus.subscribe(onCommand), bench.onRunStart(onRunStart), bench.onVerdict(onVerdict), bench.onXray((on) => set({ xray: on })));
        set({ phase: 'letter' });
        letterTimer = setTimeout(begin, letterMs); // the safety net: the panels normally begin the race when the player taps
      })();
      return loading;
    },
    begin() {
      begin();
    },
    snapshot: () => state,
    actions: () => [...recorded],
    dispose() {
      stopClock();
      for (const off of unsubscribers.splice(0)) off();
      listeners.clear();
    },
  };
  return controller;
}
