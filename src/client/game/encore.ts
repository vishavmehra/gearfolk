// Encore, the client's side: after the day's finish, three more repairs on the same machine, back to back on one clock (`shared/race/encore.ts` says which faults).
//
// `createEncore` runs the stages through the bench port the race controller uses (`reset(stageChallenge)` sets a stage out on the machine that is already loaded: no new
// page, no new world) and the same command bus, so a stage is played exactly like the day's repair: tap the faulty part, seat a tray part, wind, Run. A Run that comes out
// true mends the stage and the next fault is set in the machine at once; a Run that does not adds the usual penalty to the clock. A ranked attempt reports every stage to
// the server, which judges it with the same checker and times the whole attempt itself; a practice Encore (a past day, a player logged out) stays on this page.
//
// `withEncore` puts the Encore in front of the race controller for the panels: while an Encore is on, the HUD reads its clock, its phase and its stage plaque as if they were
// the race's; the finished card and the race controller itself are untouched underneath, and come back when the Encore is left.

import type { Challenge, InitResponse } from '../../shared/api';
import type { CabinetBadgeId } from '../../shared/badges';
import type { EncoreStageResponse } from '../../shared/encore-api';
import type { RepairSymptom } from '../../shared/game/content';
import { checkBuild } from '../../shared/race';
import { ENCORE_STAGES, encorePlan, encoreTimeMs } from '../../shared/race/encore';
import type { EncoreStage } from '../../shared/race/encore';
import type { SolveStatus } from '../../shared/sim';
import { commands } from '../touch/commands';
import type { Command } from '../touch/commands';
import { ApiError, callApi } from './api';
import type { RaceApi } from './api';
import type { GrandStageView } from './grand-plan';
import type { RaceBenchPort, RaceControllerHandle, RacePhase, RaceState, RaceVerdict } from './race';

/** What an Encore came to. */
export interface EncoreResult {
  /** The Encore time, milliseconds: the clock and its penalties (the server's own figure when the attempt was ranked). */
  ms: number;
  /** True when the server timed the attempt and it counts for the board. */
  ranked: boolean;
  wrongRuns: number;
  helpers: number;
  /** The best Encore time of the day for the player, and its place on the board (ranked attempts). */
  best?: number;
  rank?: number;
  /** True when this attempt is the player's new best of the day. */
  improved?: boolean;
  /** The cabinet badges this Encore earned (a ranked attempt that is the first Encore of the player's cabinet). */
  newBadges?: CabinetBadgeId[];
}

/** Where an Encore stands. `mode` is `idle` until one is started, `on` while it is played, `done` while its card is up. */
export interface EncoreState {
  mode: 'idle' | 'on' | 'done';
  /** True while the attempt counts for the board. A stage the server cannot take turns it false, and the attempt goes on as practice. */
  ranked: boolean;
  /** The stage in play, 1 to `total`; `total` once done. */
  stage: number;
  total: number;
  /** The phase the HUD shows: the race's own words for the same moments. `finished` once done. */
  phase: RacePhase;
  /** The last Run's verdict on this stage, or null before one. */
  status: SolveStatus | null;
  xray: boolean;
  /** The clock with the penalties in it, milliseconds. */
  elapsedMs: number;
  wrongRuns: number;
  helpers: number;
  /** A line for the player when something about the attempt changed (it is no longer ranked). */
  notice?: string;
  result?: EncoreResult;
}

/** The panels' handle on the Encore. */
export interface EncoreHandle {
  /** Calls `cb` on every change, and at once with the state now; returns the unsubscribe. */
  onState(cb: (s: EncoreState) => void): () => void;
  snapshot(): EncoreState;
  /** True when the day has an Encore at all (not a Grand Build Sunday, not a machine with fewer than three other faults). */
  available(): boolean;
  /** What the finished card may offer now, or null (no Encore today, a run still in play, or an Encore already on). `ranked` is whether it would count for the board. */
  offer(): { ranked: boolean } | null;
  /** Begins an Encore from the finished card (or from the card of an Encore just done). */
  start(): void;
  /** Leaves the Encore, done or not: the finished card's bench is put back. */
  close(): void;
  dispose(): void;
}

/** The race controller with an Encore in front of it. */
export type EncoreAware<T> = T & { encore?: EncoreHandle };

export interface EncoreOptions {
  init: InitResponse;
  race: Pick<RaceControllerHandle, 'snapshot' | 'onState' | 'restore' | 'stopReplay' | 'leaveTown' | 'endView'>;
  bench: RaceBenchPort;
  /** The command bus. Defaults to the touch layer's. */
  bus?: Pick<typeof commands, 'subscribe'>;
  api?: RaceApi;
  /** Milliseconds, monotonic. Defaults to `performance.now`. */
  now?: () => number;
  /** How often the clock publishes a state, milliseconds. */
  tickMs?: number;
  /** How long the mended machine turns before the next fault is set in it, milliseconds. */
  beatMs?: number;
  /** How long to wait before asking the server again for a stage it did not answer, milliseconds. */
  retryMs?: number;
  /** The flourish props of the day's own run: put out of sight while the Encore is on. */
  decor?: { show(decor: Readonly<Record<string, string>>): void; marks(on: boolean): void };
}

export const ENCORE_TICK_MS = 250;
export const ENCORE_BEAT_MS = 1_200;
export const ENCORE_RETRY_MS = 1_000;
const SEND_TRIES = 3;
/** Two Helper presses this close are one (a press can reach the bus from two places). */
const HELPER_DEDUPE_MS = 250;

const IDLE: EncoreState = { mode: 'idle', ranked: false, stage: 1, total: ENCORE_STAGES, phase: 'finished', status: null, xray: false, elapsedMs: 0, wrongRuns: 0, helpers: 0 };

/** The stage plaque the HUD paints for an Encore: "Encore 2 of 3", a pip for each stage, and the open stage's symptom for the hint line. */
export function encoreView(stage: number, total: number, done: boolean, symptom?: RepairSymptom, mended = false): GrandStageView {
  return {
    stage,
    total,
    id: `encore-${stage}`,
    title: '',
    label: 'Encore',
    ...(symptom ? { symptom } : {}),
    done: done ? 1 : 0,
    count: 1,
    pips: Array.from({ length: total }, (_, i) => (done || i < stage - 1 || (mended && i === stage - 1) ? 'done' : i === stage - 1 ? 'open' : 'todo')),
    complete: true, // there is nothing to place: the key is in the machine from the start
    armed: [],
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createEncore(opt: EncoreOptions): EncoreHandle {
  const { init, race, bench } = opt;
  const api: RaceApi = opt.api ?? callApi;
  const now = opt.now ?? ((): number => performance.now());
  const bus = opt.bus ?? commands;
  const tickMs = opt.tickMs ?? ENCORE_TICK_MS;
  const beatMs = opt.beatMs ?? ENCORE_BEAT_MS;
  const retryMs = opt.retryMs ?? ENCORE_RETRY_MS;
  const plan: EncoreStage[] | null = encorePlan(init.challenge);
  const listeners = new Set<(s: EncoreState) => void>();

  let state: EncoreState = IDLE;
  let attempt = 0; // the latest attempt: an older one that is still waiting on the bench or the server gives up
  let startedAt = 0;
  let clockOn = false;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let beat: ReturnType<typeof setTimeout> | null = null;
  let lastHelperAt = -Infinity;
  let warmed = false;

  const playing = (): boolean => state.mode === 'on' && (state.phase === 'diagnose' || state.phase === 'fixing' || state.phase === 'running');
  const penalty = (s: Pick<EncoreState, 'wrongRuns' | 'helpers'>): number => encoreTimeMs(0, s.wrongRuns, s.helpers);
  const clock = (s: Pick<EncoreState, 'wrongRuns' | 'helpers'> = state): number => (clockOn ? Math.max(0, Math.round(now() - startedAt)) : 0) + penalty(s);

  /** Replaces the state and tells every panel. */
  function replace(next: EncoreState): void {
    state = next;
    for (const cb of [...listeners]) {
      try {
        cb(state);
      } catch (e) {
        console.error('[gearfolk] encore state listener failed:', e); // one bad panel must not stop the others
      }
    }
  }

  function set(patch: Partial<EncoreState>): void {
    const next: EncoreState = { ...state, ...patch };
    if ((Object.keys(next) as Array<keyof EncoreState>).every((key) => next[key] === state[key])) return;
    replace(next);
  }

  function stopTimers(): void {
    if (ticker !== null) clearInterval(ticker);
    if (beat !== null) clearTimeout(beat);
    ticker = null;
    beat = null;
  }

  const stageOf = (n: number): EncoreStage => (plan as EncoreStage[])[n - 1];

  /** Sets stage `n` out on the bench; the clock keeps running through the change. Resolves false when a newer attempt (or a leave) took over. */
  async function setOut(n: number, id: number): Promise<boolean> {
    try {
      await bench.reset(stageOf(n).challenge);
    } catch (e) {
      console.error('[gearfolk] could not set the Encore stage out:', e);
      if (id === attempt) close();
      return false;
    }
    return id === attempt;
  }

  /** The player did something to the machine: a stage in play is being worked on. */
  function onCommand(cmd: Command): void {
    if (!playing()) return;
    if (cmd.kind === 'seat' || cmd.kind === 'pull' || cmd.kind === 'wind') {
      if (state.phase !== 'running') set({ phase: 'fixing', elapsedMs: clock() });
    } else if (cmd.kind === 'helper') {
      const t = now();
      if (t - lastHelperAt < HELPER_DEDUPE_MS) return;
      lastHelperAt = t;
      const helpers = state.helpers + 1;
      set({ helpers, elapsedMs: clock({ wrongRuns: state.wrongRuns, helpers }) });
    }
  }

  function onRunStart(): void {
    if (playing()) set({ phase: 'running', elapsedMs: clock() });
  }

  function onVerdict(verdict: RaceVerdict): void {
    if (!playing()) return;
    if (verdict.status === 'runs') {
      void mended(verdict.build, attempt);
      return;
    }
    // A Run that did not come out true costs time. A bench that could not judge the machine (null) costs nothing.
    const wrongRuns = verdict.status === null ? state.wrongRuns : state.wrongRuns + 1;
    set({ phase: 'fixing', status: verdict.status, wrongRuns, elapsedMs: clock({ wrongRuns, helpers: state.helpers }) });
  }

  /** Asks the server to take a stage, a few times when it does not answer; null when it refused or never did. */
  async function send(n: number, build: Record<string, string>, id: number): Promise<EncoreStageResponse | null> {
    for (let i = 0; i < SEND_TRIES; i++) {
      try {
        return await api('POST /api/encore/stage', { day: init.challenge.day, stage: n, build, wrongRuns: state.wrongRuns, helpers: state.helpers });
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) return null; // refused: asking again changes nothing
        if (i < SEND_TRIES - 1) await sleep(retryMs);
        if (id !== attempt) return null;
      }
    }
    return null;
  }

  /** The Run of the stage in play came out true: the server judges the build (a ranked attempt), then the next fault goes in, or the Encore is over. */
  async function mended(build: Record<string, string>, id: number): Promise<void> {
    const n = state.stage;
    const last = n === ENCORE_STAGES;
    set({ phase: 'runsTrue', status: 'runs', elapsedMs: clock() });
    let answer: EncoreStageResponse | null = null;
    if (state.ranked) {
      answer = await send(n, build, id);
      if (id !== attempt) return;
      if (!answer) set({ ranked: false, notice: 'The workshop would not take this stage, so this Encore is for practice.' });
    } else if (!checkBuild(stageOf(n).challenge, build).ok) {
      console.warn('[gearfolk] the bench said the Encore stage runs true, but the checker does not agree.'); // the same solver judges both; nothing to do but go on
    }
    if (last) return finish(answer);
    // The mended machine turns for a moment; then the next fault is set in it.
    await new Promise<void>((resolve) => {
      beat = setTimeout(resolve, beatMs);
    });
    beat = null;
    if (id !== attempt) return;
    if (!(await setOut(n + 1, id))) return;
    set({ stage: n + 1, phase: 'diagnose', status: null, elapsedMs: clock() });
  }

  function finish(answer: EncoreStageResponse | null): void {
    stopTimers();
    const ranked = state.ranked && answer !== null && answer.done && answer.ms !== undefined;
    const ms = ranked ? (answer as EncoreStageResponse & { ms: number }).ms : encoreTimeMs(clockOn ? now() - startedAt : 0, state.wrongRuns, state.helpers);
    clockOn = false;
    const result: EncoreResult = {
      ms,
      ranked,
      wrongRuns: state.wrongRuns,
      helpers: state.helpers,
      ...(ranked ? { best: answer?.best, rank: answer?.rank, improved: answer?.improved } : {}),
      ...(ranked && answer?.newBadges?.length ? { newBadges: answer.newBadges } : {}),
    };
    set({ mode: 'done', phase: 'finished', ranked, stage: ENCORE_STAGES, status: 'runs', elapsedMs: ms, result });
  }

  async function begin(id: number): Promise<void> {
    if (!(await setOut(1, id))) return;
    startedAt = now();
    clockOn = true;
    ticker = setInterval(() => {
      if (playing() || state.phase === 'runsTrue') set({ elapsedMs: clock() });
    }, tickMs);
    set({ phase: 'diagnose', xray: bench.xrayOn?.() ?? false });
    if (!state.ranked) return;
    try {
      await api('POST /api/encore/start');
    } catch (e) {
      if (id !== attempt) return;
      console.warn('[gearfolk] the Encore could not be started on the server; this attempt is practice:', e);
      set({ ranked: false, notice: e instanceof ApiError && e.status === 403 ? 'Finish the day\'s ranked repair first: this Encore is for practice.' : 'The workshop could not start this Encore, so it is for practice.' });
    }
  }

  function offer(): { ranked: boolean } | null {
    if (!plan || state.mode === 'on' || race.snapshot().phase !== 'finished') return null;
    const card = race.snapshot().card;
    const rankable = init.user !== null && init.postDay === init.today && (card?.ranked === true || init.user.rankedDone);
    return { ranked: rankable };
  }

  function start(): void {
    const o = offer();
    if (!o) return;
    const id = ++attempt;
    stopTimers();
    clockOn = false;
    lastHelperAt = -Infinity;
    race.stopReplay?.();
    race.leaveTown?.();
    race.endView?.();
    opt.decor?.marks(false);
    opt.decor?.show({});
    replace({ ...IDLE, mode: 'on', ranked: o.ranked, phase: 'loading', xray: bench.xrayOn?.() ?? false });
    void begin(id);
  }

  function close(): void {
    if (state.mode === 'idle') return;
    attempt++;
    stopTimers();
    clockOn = false;
    replace({ ...IDLE, xray: state.xray });
    race.restore();
  }

  const unsubscribers = [bus.subscribe(onCommand), bench.onRunStart(onRunStart), bench.onVerdict(onVerdict), bench.onXray((on) => set({ xray: on }))];
  // The later stages' parts are fetched as soon as the card is up, so a stage opens at once.
  unsubscribers.push(
    race.onState((s) => {
      if (s.phase !== 'finished' || warmed || !plan) return;
      warmed = true;
      for (const stage of plan) bench.warm?.(stage.challenge);
    }),
  );

  return {
    onState(cb) {
      listeners.add(cb);
      cb(state);
      return () => void listeners.delete(cb);
    },
    snapshot: () => state,
    available: () => plan !== null,
    offer,
    start,
    close,
    dispose() {
      attempt++;
      stopTimers();
      for (const off of unsubscribers.splice(0)) off();
      listeners.clear();
    },
  };
}

/** The state the panels read: the race's, with the Encore's clock, phase, verdict and stage plaque over it while an Encore is on or its card is up. */
export function mergeEncore(r: RaceState, e: EncoreState, challenge: Challenge[] | null): RaceState {
  if (e.mode === 'idle') return r;
  const symptom = e.mode === 'on' ? challenge?.[e.stage - 1]?.symptom : undefined;
  return {
    ...r,
    phase: e.phase,
    elapsedMs: e.elapsedMs,
    status: e.status,
    canFinish: false,
    xray: e.xray,
    ranked: e.ranked,
    stage: encoreView(e.stage, e.total, e.mode === 'done', symptom, e.mode === 'on' && e.phase === 'runsTrue'),
  };
}

/**
 * The race controller as the panels get it with an Encore in front: `onState` and `snapshot` carry the merged state, and `practiceAgain` leaves an Encore first.
 * The Encore itself is `encore` on the result.
 */
export function withEncore(race: RaceControllerHandle, encore: EncoreHandle, init: InitResponse): EncoreAware<RaceControllerHandle> {
  const stages = encorePlan(init.challenge)?.map((s) => s.challenge) ?? null;
  const merged = (): RaceState => mergeEncore(race.snapshot(), encore.snapshot(), stages);
  return {
    ...race,
    onState(cb) {
      const emit = (): void => cb(merged());
      const offRace = race.onState(emit); // tells `cb` at once
      let live = false;
      const offEncore = encore.onState(() => live && emit());
      live = true;
      return () => {
        offRace();
        offEncore();
      };
    },
    snapshot: merged,
    practiceAgain() {
      if (encore.snapshot().mode !== 'idle') encore.close();
      race.practiceAgain();
    },
    dispose() {
      encore.dispose();
      race.dispose();
    },
    encore,
  };
}
