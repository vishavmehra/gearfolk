import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/client/game/api';
import type { RaceApi } from '../../src/client/game/api';
import { createEncore, ENCORE_BEAT_MS, mergeEncore, withEncore } from '../../src/client/game/encore';
import type { EncoreHandle } from '../../src/client/game/encore';
import type { RaceBenchPort, RaceControllerHandle, RaceState, RaceVerdict } from '../../src/client/game/race';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { challengeFor, grandChallenge } from '../../src/shared/race';
import { ENCORE_HELPER_MS, ENCORE_STAGES, ENCORE_WRONG_RUN_MS, encorePlan } from '../../src/shared/race/encore';
import type { Challenge, Command, ScoreCard } from '../../src/shared/api';
import { dayAt, SEASON_START } from '../shared/race/helpers';
import { initOf } from './fixture';

// The Encore controller: the stages in order on one clock, the penalties, the server's answers, a practice attempt, leaving, and what the panels read while it is on.

const base: Challenge = (() => {
  for (let i = 0; i < 60; i++) {
    const c = challengeFor(dayAt(i), SEASON_START);
    if (encorePlan(c)) return c;
  }
  throw new Error('no day with an Encore in sixty days');
})();
const plan = encorePlan(base)!;
const rankedCard: ScoreCard = { fix: 300, speed: 200, precision: 120, thrift: 100, total: 720, ms: 41_000, ranked: true, practice: false, rank: 3 };
const finishedState: RaceState = { phase: 'finished', elapsedMs: 41_000, status: 'runs', canFinish: false, xray: false, ranked: true, card: rankedCard };

/** The build that mends stage `n` (1 to 3): the part the blueprint intends in the faulty socket. */
const fixOf = (n: number): Record<string, string> => {
  const { socket } = plan[n - 1].fault;
  return { [socket]: getBlueprint(base.machine)!.intended[socket] };
};
const runs = (n: number): RaceVerdict => ({ status: 'runs', build: fixOf(n) });
const wrong = (): RaceVerdict => ({ status: 'jams', build: {} });

interface Rig {
  encore: EncoreHandle;
  race: ReturnType<typeof fakeRace>;
  bench: ReturnType<typeof fakeBench>;
  api: ReturnType<typeof vi.fn>;
  clock: { now: number };
  emit(cmd: Command): void;
  verdict(v: RaceVerdict): void;
  advance(ms: number): Promise<void>;
  states: Array<ReturnType<EncoreHandle['snapshot']>>;
}

function fakeRace(state: RaceState) {
  return {
    snapshot: () => state,
    onState: (cb: (s: RaceState) => void) => (cb(state), () => undefined),
    restore: vi.fn(),
    stopReplay: vi.fn(),
    leaveTown: vi.fn(),
    endView: vi.fn(),
  };
}

function fakeBench() {
  const runStarts = new Set<() => void>();
  const verdicts = new Set<(v: RaceVerdict) => void>();
  const xrays = new Set<(on: boolean) => void>();
  return {
    runStarts,
    verdicts,
    port: {
      begin: vi.fn(() => Promise.resolve()),
      pressRun: vi.fn(() => true),
      pressHelper: vi.fn(() => true),
      setXray: vi.fn(),
      xrayOn: () => false,
      reset: vi.fn((_c?: Challenge) => Promise.resolve()),
      warm: vi.fn(),
      onRunStart: (cb: () => void) => (runStarts.add(cb), () => void runStarts.delete(cb)),
      onVerdict: (cb: (v: RaceVerdict) => void) => (verdicts.add(cb), () => void verdicts.delete(cb)),
      onXray: (cb: (on: boolean) => void) => (xrays.add(cb), () => void xrays.delete(cb)),
    },
  };
}

const stageAnswer = (stage: number): unknown => (stage < ENCORE_STAGES ? { stage, done: false } : { stage, done: true, ms: 123_456, best: 123_456, rank: 2, improved: true });
const okApi = (key: string, body?: { stage: number }): Promise<unknown> => Promise.resolve(key === 'POST /api/encore/start' ? { ranked: true, startedAt: 1 } : stageAnswer(body!.stage));

function rig(over: { init?: ReturnType<typeof initOf>; api?: (key: string, body?: { stage: number }) => Promise<unknown>; race?: RaceState } = {}): Rig {
  const clock = { now: 0 };
  const bus = new Set<(c: Command) => void>();
  const race = fakeRace(over.race ?? finishedState);
  const benchRig = fakeBench();
  const api = vi.fn(over.api ?? okApi);
  const encore = createEncore({
    init: over.init ?? initOf(base),
    race: race as unknown as RaceControllerHandle,
    bench: benchRig.port as unknown as RaceBenchPort,
    bus: { subscribe: (cb) => (bus.add(cb), () => void bus.delete(cb)) },
    api: api as unknown as RaceApi,
    now: () => clock.now,
  });
  const states: Rig['states'] = [];
  encore.onState((s) => states.push(s));
  return {
    encore,
    race,
    bench: benchRig,
    api,
    clock,
    emit: (cmd) => bus.forEach((cb) => cb(cmd)),
    verdict: (v) => benchRig.verdicts.forEach((cb) => cb(v)),
    advance: async (ms) => {
      clock.now += ms;
      await vi.advanceTimersByTimeAsync(ms);
    },
    states,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Starts an Encore and lets stage 1 be set out. */
async function started(r: Rig): Promise<void> {
  r.encore.start();
  await vi.advanceTimersByTimeAsync(0);
}

/** Mends the stage in play, and lets the next one be set out (or the Encore end). */
async function mend(r: Rig, n: number): Promise<void> {
  r.verdict(runs(n));
  await vi.advanceTimersByTimeAsync(0);
  if (n < ENCORE_STAGES) await r.advance(ENCORE_BEAT_MS);
}

describe('offer', () => {
  it('waits for the finished card, and is then ranked for a logged-in player on the day of the post', () => {
    const r = rig({ race: { ...finishedState, phase: 'running' } });
    expect(r.encore.available()).toBe(true);
    expect(r.encore.offer()).toBeNull();
    expect(rig().encore.offer()).toEqual({ ranked: true });
  });

  it('is practice on a past day and for a player who is logged out', () => {
    expect(rig({ init: initOf(base, { postDay: '2026-11-01' }) }).encore.offer()).toEqual({ ranked: false });
    expect(rig({ init: initOf(base, { user: null }) }).encore.offer()).toEqual({ ranked: false });
  });

  it('is not made on a Grand Build Sunday', () => {
    let sunday: Challenge | undefined;
    for (let i = 0; i < 14 && !sunday; i++) if (new Date(dayAt(i)).getUTCDay() === 0) sunday = grandChallenge(dayAt(i), SEASON_START);
    const r = rig({ init: initOf(sunday!) });
    expect(r.encore.available()).toBe(false);
    expect(r.encore.offer()).toBeNull();
  });
});

describe('an Encore', () => {
  it('sets the first stage out on the loaded machine, stamps the start on the server and leaves the day\'s card where it was', async () => {
    const r = rig();
    await started(r);
    expect(r.bench.port.reset).toHaveBeenCalledWith(plan[0].challenge);
    expect(r.api).toHaveBeenCalledWith('POST /api/encore/start');
    expect(r.encore.snapshot()).toMatchObject({ mode: 'on', ranked: true, stage: 1, phase: 'diagnose', wrongRuns: 0, helpers: 0 });
    expect(r.race.stopReplay).toHaveBeenCalled();
    expect(r.encore.offer()).toBeNull(); // no second Encore on top of this one
  });

  it('plays the three stages on one clock, reports each to the server, and ends with the server\'s time', async () => {
    const r = rig();
    await started(r);
    await r.advance(15_000);
    r.emit({ t: 0, kind: 'seat', partId: Object.values(fixOf(1))[0], socket: plan[0].fault.socket });
    expect(r.encore.snapshot().phase).toBe('fixing');
    r.bench.runStarts.forEach((cb) => cb());
    expect(r.encore.snapshot().phase).toBe('running');
    await mend(r, 1);
    expect(r.api).toHaveBeenCalledWith('POST /api/encore/stage', { day: base.day, stage: 1, build: fixOf(1), wrongRuns: 0, helpers: 0 });
    expect(r.bench.port.reset).toHaveBeenLastCalledWith(plan[1].challenge);
    expect(r.encore.snapshot()).toMatchObject({ stage: 2, phase: 'diagnose', status: null });
    expect(r.encore.snapshot().elapsedMs).toBeGreaterThanOrEqual(15_000 + ENCORE_BEAT_MS - 250); // one clock: it did not start again

    await mend(r, 2);
    expect(r.bench.port.reset).toHaveBeenLastCalledWith(plan[2].challenge);
    expect(r.encore.snapshot().stage).toBe(3);
    await mend(r, 3);
    const s = r.encore.snapshot();
    expect(s).toMatchObject({ mode: 'done', phase: 'finished', ranked: true, elapsedMs: 123_456 });
    expect(s.result).toEqual({ ms: 123_456, ranked: true, wrongRuns: 0, helpers: 0, best: 123_456, rank: 2, improved: true });
    expect(r.api.mock.calls.filter(([key]) => key === 'POST /api/encore/stage').map(([, b]) => (b as { stage: number }).stage)).toEqual([1, 2, 3]);
  });

  it('adds the penalty for a wrong Run and for a Helper call (a press that reaches the bus twice counts once), and names them to the server', async () => {
    const r = rig();
    await started(r);
    await r.advance(5_000);
    r.verdict(wrong());
    expect(r.encore.snapshot()).toMatchObject({ phase: 'fixing', wrongRuns: 1 });
    r.verdict({ status: null, build: {} } as unknown as RaceVerdict); // a bench that could not judge costs nothing
    expect(r.encore.snapshot().wrongRuns).toBe(1);
    r.emit({ t: 0, kind: 'helper' } as Command);
    r.emit({ t: 0, kind: 'helper' } as Command);
    expect(r.encore.snapshot().helpers).toBe(1);
    expect(r.encore.snapshot().elapsedMs).toBe(5_000 + ENCORE_WRONG_RUN_MS + ENCORE_HELPER_MS);
    await mend(r, 1);
    expect(r.api).toHaveBeenCalledWith('POST /api/encore/stage', expect.objectContaining({ stage: 1, wrongRuns: 1, helpers: 1 }));
  });

  it('is a practice Encore on a past day: no server call at all, the time is the clock and its penalties, and the board is not touched', async () => {
    const r = rig({ init: initOf(base, { postDay: '2026-11-01' }) });
    await started(r);
    expect(r.encore.snapshot().ranked).toBe(false);
    r.verdict(wrong());
    await r.advance(30_000);
    for (let n = 1; n <= ENCORE_STAGES; n++) await mend(r, n);
    expect(r.api).not.toHaveBeenCalled();
    const s = r.encore.snapshot();
    expect(s.mode).toBe('done');
    expect(s.result).toMatchObject({ ranked: false, wrongRuns: 1 });
    expect(s.result?.ms).toBe(30_000 + ENCORE_BEAT_MS * 2 + ENCORE_WRONG_RUN_MS);
  });

  it('goes on as practice, with a note, when the server will not take a stage', async () => {
    const r = rig({ api: (key, body) => (key === 'POST /api/encore/stage' ? Promise.reject(new ApiError(422, { error: 'that build does not run' })) : okApi(key, body)) });
    await started(r);
    await mend(r, 1);
    expect(r.encore.snapshot()).toMatchObject({ ranked: false, stage: 2 });
    expect(r.encore.snapshot().notice).toMatch(/practice/);
    await mend(r, 2);
    await mend(r, 3);
    expect(r.encore.snapshot().result?.ranked).toBe(false);
  });

  it('asks the server again when it does not answer, and takes the stage once it does', async () => {
    let calls = 0;
    const r = rig({ api: (key, body) => (key === 'POST /api/encore/stage' && ++calls === 1 ? Promise.reject(new ApiError(0, { error: 'no connection' })) : okApi(key, body)) });
    await started(r);
    r.verdict(runs(1));
    await vi.advanceTimersByTimeAsync(1_000 + ENCORE_BEAT_MS + 10);
    expect(calls).toBe(2);
    expect(r.encore.snapshot()).toMatchObject({ stage: 2, ranked: true });
  });

  it('becomes a practice Encore when the server refuses the start (the day\'s ranked finish is not on record)', async () => {
    const r = rig({ api: (key, body) => (key === 'POST /api/encore/start' ? Promise.reject(new ApiError(403, { error: "finish today's ranked repair first" })) : okApi(key, body)) });
    await started(r);
    expect(r.encore.snapshot()).toMatchObject({ mode: 'on', ranked: false });
    expect(r.encore.snapshot().notice).toMatch(/ranked repair/);
  });

  it('leaves at any time: the day\'s card and bench come back, and a late verdict is ignored', async () => {
    const r = rig();
    await started(r);
    r.encore.close();
    expect(r.encore.snapshot().mode).toBe('idle');
    expect(r.race.restore).toHaveBeenCalledTimes(1);
    r.verdict(runs(1));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.api.mock.calls.filter(([key]) => key === 'POST /api/encore/stage')).toHaveLength(0);
    expect(r.encore.offer()).toEqual({ ranked: true }); // and a new Encore can start
  });

  it('can start again from its own card', async () => {
    const r = rig();
    await started(r);
    for (let n = 1; n <= ENCORE_STAGES; n++) await mend(r, n);
    expect(r.encore.snapshot().mode).toBe('done');
    expect(r.encore.offer()).toEqual({ ranked: true });
    r.encore.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.encore.snapshot()).toMatchObject({ mode: 'on', stage: 1, wrongRuns: 0, helpers: 0, phase: 'diagnose' });
  });

  it('fetches the later stages\' parts once the day\'s card is up', () => {
    const r = rig();
    expect(r.bench.port.warm).toHaveBeenCalledTimes(ENCORE_STAGES);
  });
});

describe('what the panels read', () => {
  it('is the race\'s state with the Encore\'s clock, phase and stage plaque over it, and the race\'s own again when the Encore is left', async () => {
    const r = rig();
    const handle = withEncore({ ...r.race, onState: r.race.onState, snapshot: r.race.snapshot } as unknown as RaceControllerHandle, r.encore, initOf(base));
    expect(handle.snapshot()).toEqual(finishedState);
    await started(r);
    await r.advance(7_000);
    const s = handle.snapshot();
    expect(s).toMatchObject({ phase: 'diagnose', canFinish: false, ranked: true, card: rankedCard });
    expect(s.stage).toMatchObject({ label: 'Encore', stage: 1, total: 3, pips: ['open', 'todo', 'todo'] });
    expect(s.stage?.symptom).toEqual(plan[0].challenge.symptom);
    await mend(r, 1);
    expect(handle.snapshot().stage).toMatchObject({ stage: 2, pips: ['done', 'open', 'todo'] });
    await mend(r, 2);
    await mend(r, 3);
    expect(handle.snapshot()).toMatchObject({ phase: 'finished', elapsedMs: 123_456, stage: { pips: ['done', 'done', 'done'] } });
    r.encore.close();
    expect(handle.snapshot()).toEqual(finishedState);
  });

  it('shows a mended pip while the machine turns before the next fault', () => {
    const view = mergeEncore(finishedState, { mode: 'on', ranked: true, stage: 2, total: 3, phase: 'runsTrue', status: 'runs', xray: false, elapsedMs: 9, wrongRuns: 0, helpers: 0 }, null);
    expect(view.stage?.pips).toEqual(['done', 'done', 'todo']);
  });
});
