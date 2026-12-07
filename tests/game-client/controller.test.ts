import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/client/game/api';
import type { RaceApi } from '../../src/client/game/api';
import { createRaceController, LETTER_MS } from '../../src/client/game/race';
import type { RaceBenchPort, RaceControllerHandle, RaceState, RaceVerdict } from '../../src/client/game/race';
import type { Command, FinishRequest, ScoreCard } from '../../src/shared/api';
import { REPAIRS } from '../../src/shared/game/content';
import { CLEAN_BONUS } from '../../src/shared/race/medals';
import { challengeOf, initOf } from './fixture';

// The controller's local practice card goes through `scoreRun`; it is replaced here by a fixed card, and the rest of the race core stays real.
const practiceCard: ScoreCard = { fix: 300, speed: 100, precision: 100, thrift: 50, total: 550, ms: 0, ranked: true, practice: false };
vi.mock('../../src/shared/race', async (original) => ({ ...(await original<typeof import('../../src/shared/race')>()), scoreRun: vi.fn(() => practiceCard) }));

const challenge = challengeOf('worn_spring');
const fix = REPAIRS.worn_spring.correctPartId;
const rankedCard: ScoreCard = { fix: 300, speed: 200, precision: 120, thrift: 100, total: 720, ms: 41_000, ranked: true, practice: false, rank: 3 };

interface Rig {
  controller: RaceControllerHandle;
  bench: RaceBenchPort & { begin: ReturnType<typeof vi.fn>; reset: ReturnType<typeof vi.fn>; pressRun: ReturnType<typeof vi.fn>; pressHelper: ReturnType<typeof vi.fn>; setXray: ReturnType<typeof vi.fn> };
  api: ReturnType<typeof vi.fn>;
  emit(cmd: Command): void;
  startRun(): void;
  verdict(v: RaceVerdict): void;
  advance(ms: number): void;
  states: RaceState[];
}

function rig(over: { init?: ReturnType<typeof initOf>; api?: RaceApi; visible?: () => Promise<void> } = {}): Rig {
  let clock = 0;
  const bus = new Set<(c: Command) => void>();
  const runStarts = new Set<() => void>();
  const verdicts = new Set<(v: RaceVerdict) => void>();
  const xrays = new Set<(on: boolean) => void>();
  let lens = false;
  const bench = {
    begin: vi.fn(() => Promise.resolve()),
    pressRun: vi.fn(() => true),
    pressHelper: vi.fn(() => true),
    setXray: vi.fn((on: boolean) => {
      lens = on;
      for (const cb of xrays) cb(on);
    }),
    xrayOn: () => lens,
    reset: vi.fn(() => Promise.resolve()),
    onRunStart: (cb: () => void) => (runStarts.add(cb), () => void runStarts.delete(cb)),
    onVerdict: (cb: (v: RaceVerdict) => void) => (verdicts.add(cb), () => void verdicts.delete(cb)),
    onXray: (cb: (on: boolean) => void) => (xrays.add(cb), () => void xrays.delete(cb)),
  };
  const api = vi.fn(over.api ?? ((key: string) => Promise.resolve(key === 'POST /api/race/start' ? { ranked: true } : { card: rankedCard, board: [], live: { racers: 1, bestMs: 41_000 } })));
  const controller = createRaceController({
    init: over.init ?? initOf(challenge),
    bench,
    bus: { subscribe: (cb) => (bus.add(cb), () => void bus.delete(cb)) },
    visible: over.visible,
    api: api as unknown as RaceApi,
    now: () => clock,
  });
  const states: RaceState[] = [];
  controller.onState((s) => states.push(s));
  return {
    controller,
    bench,
    api,
    emit: (cmd) => {
      for (const cb of [...bus]) cb(cmd);
    },
    startRun: () => runStarts.forEach((cb) => cb()),
    verdict: (v) => verdicts.forEach((cb) => cb(v)),
    advance: (ms) => {
      clock += ms;
      vi.advanceTimersByTime(ms);
    },
    states,
  };
}

const seatFix = (t = 0): Command => ({ t, kind: 'seat', partId: fix, socket: challenge.faultySocket });
const runs = (): RaceVerdict => ({ status: 'runs', build: { [challenge.faultySocket]: fix } });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Loads the bench and begins the race, as the panels do when the player taps "Begin the repair". */
async function go(r: Rig): Promise<void> {
  await r.controller.load();
  r.controller.begin();
  await vi.advanceTimersByTimeAsync(0);
}

describe('load', () => {
  it('is loading until the bench is built, then shows the letter with the clock stopped and no start stamp asked for', async () => {
    const r = rig();
    expect(r.controller.snapshot().phase).toBe('loading');
    await r.controller.load();
    expect(r.bench.begin).toHaveBeenCalledWith(challenge);
    r.advance(5_000);
    expect(r.controller.snapshot()).toMatchObject({ phase: 'letter', elapsedMs: 0 });
    expect(r.api).not.toHaveBeenCalled();
  });

  it('waits for the bench to be visible before it shows the letter', async () => {
    let show: () => void = () => undefined;
    const r = rig({ visible: () => new Promise<void>((resolve) => (show = resolve)) });
    const loading = r.controller.load();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.controller.snapshot().phase).toBe('loading');
    show();
    await loading;
    expect(r.controller.snapshot().phase).toBe('letter');
  });

  it('can be retried when the bench fails to build', async () => {
    const r = rig();
    r.bench.begin.mockRejectedValueOnce(new Error('no machine'));
    await expect(r.controller.load()).rejects.toThrow('no machine');
    expect(r.controller.snapshot().phase).toBe('loading');
    await r.controller.load();
    expect(r.controller.snapshot().phase).toBe('letter');
  });

  it('builds the bench once however many times it is called', async () => {
    const r = rig();
    await Promise.all([r.controller.load(), r.controller.load()]);
    await r.controller.load();
    expect(r.bench.begin).toHaveBeenCalledTimes(1);
  });
});

describe('begin', () => {
  it('leaves the letter, starts the clock and asks the server for its start stamp, once', async () => {
    const r = rig();
    await r.controller.load();
    r.advance(8_000); // reading the letter costs no time
    r.controller.begin();
    r.controller.begin();
    expect(r.controller.snapshot()).toMatchObject({ phase: 'diagnose', elapsedMs: 0 });
    expect(r.api.mock.calls.filter(([key]) => key === 'POST /api/race/start')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.controller.snapshot().ranked).toBe(true);
    r.advance(1_000);
    expect(r.controller.snapshot().elapsedMs).toBeGreaterThanOrEqual(750);
    expect(r.controller.snapshot().elapsedMs).toBeLessThanOrEqual(1_000);
  });

  it('does nothing while the bench is still loading', () => {
    const r = rig();
    r.controller.begin();
    expect(r.controller.snapshot().phase).toBe('loading');
    expect(r.api).not.toHaveBeenCalled();
  });

  it.each([
    ['logged out', initOf(challenge, { user: null })],
    ["another day's post", initOf(challenge, { postDay: '2026-12-07' })],
    ['a day already ranked', initOf(challenge, { user: { name: 't', rankedDone: true, streak: 1, best: 1, flairOn: false } })],
  ])('is practice and does not ask for a start stamp when %s', async (_name, init) => {
    const r = rig({ init });
    await go(r);
    expect(r.api).not.toHaveBeenCalled();
    expect(r.controller.snapshot()).toMatchObject({ phase: 'diagnose', ranked: false });
  });

  it('plays as practice when the start call fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = rig({ api: () => Promise.reject(new Error('offline')) });
    await go(r);
    expect(r.controller.snapshot().ranked).toBe(false);
    warn.mockRestore();
  });
});

describe('the phases', () => {
  it('moves out of the letter at the first move, on begin, or when the letter times out', async () => {
    const a = rig();
    await a.controller.load();
    a.emit(seatFix());
    expect(a.controller.snapshot().phase).toBe('fixing');
    expect(a.api).toHaveBeenCalledWith('POST /api/race/start'); // the first touch is the start
    expect(a.controller.actions()).toEqual([{ ...seatFix(), t: 0 }]);

    const b = rig();
    await b.controller.load();
    b.controller.begin();
    expect(b.controller.snapshot().phase).toBe('diagnose');

    const c = rig();
    await c.controller.load();
    c.advance(LETTER_MS + 1);
    expect(c.controller.snapshot().phase).toBe('diagnose');
    expect(c.api).toHaveBeenCalledWith('POST /api/race/start');
  });

  it('ignores the bus before the bench is built', () => {
    const r = rig();
    r.emit(seatFix());
    expect(r.controller.snapshot().phase).toBe('loading');
    expect(r.controller.actions()).toEqual([]);
  });

  it('follows a run: running, then runsTrue and a finish allowed when the machine runs', async () => {
    const r = rig();
    await go(r);
    r.emit(seatFix());
    r.startRun();
    expect(r.controller.snapshot()).toMatchObject({ phase: 'running', canFinish: false });
    r.verdict(runs());
    expect(r.controller.snapshot()).toMatchObject({ phase: 'runsTrue', canFinish: true, status: 'runs' });
  });

  it('goes back to fixing, and cannot finish, when the run did not run true', async () => {
    const r = rig();
    await go(r);
    r.startRun();
    r.verdict({ status: 'runs_wrong', build: {} });
    expect(r.controller.snapshot()).toMatchObject({ phase: 'fixing', canFinish: false, status: 'runs_wrong' });
  });

  it('takes the finish away as soon as the machine is changed after a true run', async () => {
    const r = rig();
    await go(r);
    r.verdict(runs());
    expect(r.controller.snapshot().canFinish).toBe(true);
    r.emit({ t: 0, kind: 'pull', partId: fix, socket: challenge.faultySocket });
    expect(r.controller.snapshot().canFinish).toBe(false);
    await expect(r.controller.finish()).rejects.toThrow(/not run true/);
  });
});

describe('commands', () => {
  it('records every command on the race clock', async () => {
    const r = rig();
    await go(r);
    r.advance(2_000);
    r.emit({ t: 999_999, kind: 'wind', units: 12 });
    expect(r.controller.actions()).toEqual([{ t: 2_000, kind: 'wind', units: 12 }]);
  });

  it('turns the lens on from the bus or from the bench, whichever happens', async () => {
    const r = rig();
    await go(r);
    r.controller.toggleXray();
    expect(r.bench.setXray).toHaveBeenCalledWith(true);
    expect(r.controller.snapshot().xray).toBe(true);
    r.controller.toggleXray();
    expect(r.controller.snapshot().xray).toBe(false);
  });

  it('hands run and helper to the bench plaques', async () => {
    const r = rig();
    await go(r);
    r.controller.run();
    r.controller.helper();
    expect(r.bench.pressRun).toHaveBeenCalledTimes(1);
    expect(r.bench.pressHelper).toHaveBeenCalledTimes(1);
  });

  it('stops listening after dispose', async () => {
    const r = rig();
    await go(r);
    r.controller.dispose();
    r.emit(seatFix());
    expect(r.controller.actions()).toEqual([]);
  });
});

describe('finish', () => {
  it('sends the counters, the verdict build and the recorded actions, and resolves with the server card', async () => {
    const r = rig();
    await go(r);
    r.advance(1_000);
    r.emit({ t: 0, kind: 'pull', partId: challenge.faultyPartId, socket: challenge.faultySocket });
    r.emit(seatFix());
    r.emit({ t: 0, kind: 'run' });
    r.emit({ t: 0, kind: 'helper' });
    r.startRun();
    r.verdict(runs());
    const card = await r.controller.finish();
    expect(card).toEqual(rankedCard);
    const call = r.api.mock.calls.find(([key]) => key === 'POST /api/race/finish');
    const req = call?.[1] as FinishRequest;
    expect(req).toMatchObject({ day: challenge.day, build: { [challenge.faultySocket]: fix }, swaps: 1, runs: 1, helper: true });
    expect(req.actions?.map((a) => a.kind)).toEqual(['pull', 'seat', 'run', 'helper']);
    expect(req.clientMs).toBe(1_000); // the race clock's own figure, for a practice or logged-out run
    expect(r.controller.snapshot()).toMatchObject({ phase: 'finished', card: rankedCard, canFinish: false });
  });

  it('counts a run reported twice in quick succession as one', async () => {
    const r = rig();
    await go(r);
    r.emit(seatFix());
    r.emit({ t: 0, kind: 'run' });
    r.advance(50);
    r.emit({ t: 0, kind: 'run' });
    r.verdict(runs());
    await r.controller.finish();
    expect((r.api.mock.calls.find(([key]) => key === 'POST /api/race/finish')?.[1] as FinishRequest).runs).toBe(1);
  });

  it('does not count the seating of a part the tray does not hold, or on a locked socket', async () => {
    const r = rig();
    await go(r);
    r.emit({ t: 0, kind: 'seat', partId: 'gear_spur_10_m1_brass', socket: challenge.faultySocket });
    r.emit({ t: 0, kind: 'seat', partId: fix, socket: 'some_locked_socket' });
    r.verdict(runs());
    await r.controller.finish();
    expect((r.api.mock.calls.find(([key]) => key === 'POST /api/race/finish')?.[1] as FinishRequest).swaps).toBe(0);
  });

  it('sends one request however many times it is asked', async () => {
    const r = rig();
    await go(r);
    r.verdict(runs());
    const [a, b] = await Promise.all([r.controller.finish(), r.controller.finish()]);
    expect(a).toBe(b);
    expect(r.api.mock.calls.filter(([key]) => key === 'POST /api/race/finish')).toHaveLength(1);
    expect(await r.controller.finish()).toBe(rankedCard);
  });

  it('waits for the start call before it sends the finish', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const api = ((key: string) => {
      order.push(key);
      return key === 'POST /api/race/start' ? new Promise((resolve) => (release = () => resolve({ ranked: true }))) : Promise.resolve({ card: rankedCard, board: [], live: { racers: 1, bestMs: 1 } });
    }) as unknown as RaceApi;
    const r = rig({ api });
    await go(r);
    r.verdict(runs());
    const finishing = r.controller.finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(order).toEqual(['POST /api/race/start']);
    release();
    await finishing;
    expect(order).toEqual(['POST /api/race/start', 'POST /api/race/finish']);
  });

  it('rejects when a ranked run could not be sent, so the player can retry', async () => {
    const api = ((key: string) => (key === 'POST /api/race/start' ? Promise.resolve({ ranked: true }) : Promise.reject(new ApiError(500, null)))) as unknown as RaceApi;
    const r = rig({ api });
    await go(r);
    r.verdict(runs());
    await expect(r.controller.finish()).rejects.toBeInstanceOf(ApiError);
    expect(r.controller.snapshot().phase).toBe('runsTrue');
  });

  it('rejects when the server refuses the build (422), even for practice', async () => {
    const api = (() => Promise.reject(new ApiError(422, { error: 'refused', reason: 'socket' }))) as unknown as RaceApi;
    const r = rig({ init: initOf(challenge, { user: null }), api });
    await go(r);
    r.verdict(runs());
    await expect(r.controller.finish()).rejects.toMatchObject({ status: 422 });
  });

  it('scores a practice run here, unranked, when the send fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const api = (() => Promise.reject(new Error('offline'))) as unknown as RaceApi;
    const r = rig({ init: initOf(challenge, { user: null }), api });
    await go(r);
    r.verdict(runs());
    const card = await r.controller.finish();
    // Nothing was looked through, asked or run wrong, so the local card carries the Clean Repair bonus the server would add: 550 + 50.
    expect(card).toMatchObject({ ranked: false, practice: true, total: practiceCard.total + CLEAN_BONUS, clean: CLEAN_BONUS, medal: 'gold' });
    warn.mockRestore();
  });

  it('sends the X-ray count, and a lens press costs the practice card its Clean Repair bonus', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const offline = (() => Promise.reject(new Error('offline'))) as unknown as RaceApi;
    const r = rig({ init: initOf(challenge, { user: null }), api: offline });
    await go(r);
    r.emit({ t: 0, kind: 'xray', on: true });
    r.emit({ t: 0, kind: 'xray', on: false });
    r.emit(seatFix());
    r.emit({ t: 0, kind: 'run' });
    r.verdict(runs());
    const card = await r.controller.finish();
    expect(card.clean).toBeUndefined();
    expect(card.total).toBe(practiceCard.total);
    expect(card.medal).toBe('gold'); // the medal needs no bonus
    warn.mockRestore();
  });

  it('puts xrays in the finish request: 0 for a run that never looked through the lens, 1 for one that did', async () => {
    const asked = async (lens: boolean): Promise<FinishRequest> => {
      const r = rig();
      await go(r);
      if (lens) r.emit({ t: 0, kind: 'xray', on: true });
      r.emit(seatFix());
      r.emit({ t: 0, kind: 'run' });
      r.verdict(runs());
      await r.controller.finish();
      return r.api.mock.calls.find(([key]) => key === 'POST /api/race/finish')?.[1] as FinishRequest;
    };
    expect((await asked(false)).xrays).toBe(0);
    expect((await asked(true)).xrays).toBe(1);
  });
});

describe('practiceAgain', () => {
  it('resets the bench, starts a fresh clock and counters, and scores here without sending', async () => {
    const r = rig();
    await go(r);
    r.emit(seatFix());
    r.verdict(runs());
    await r.controller.finish();
    r.api.mockClear();

    r.controller.practiceAgain();
    expect(r.controller.snapshot().phase).toBe('loading');
    await vi.advanceTimersByTimeAsync(0);
    expect(r.bench.reset).toHaveBeenCalledTimes(1);
    expect(r.controller.snapshot()).toMatchObject({ phase: 'diagnose', ranked: false, canFinish: false, status: null, elapsedMs: 0 });
    expect(r.controller.actions()).toEqual([]);

    r.emit(seatFix());
    r.verdict(runs());
    const card = await r.controller.finish();
    expect(r.api).not.toHaveBeenCalled();
    expect(card).toMatchObject({ ranked: false, practice: true });
  });

  it('does nothing while the bench is still loading', () => {
    const r = rig();
    r.controller.practiceAgain();
    expect(r.bench.reset).not.toHaveBeenCalled();
  });
});

describe('onState', () => {
  it('paints the current state at once, to a panel that mounts late, and stops after unsubscribe', async () => {
    const r = rig();
    await r.controller.load();
    const seen: RaceState[] = [];
    const off = r.controller.onState((s) => seen.push(s));
    expect(seen).toHaveLength(1);
    expect(seen[0].phase).toBe('letter');
    off();
    r.emit(seatFix());
    expect(seen).toHaveLength(1);
  });

  it('does not let one broken panel stop the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = rig();
    r.controller.onState(() => {
      if (r.controller.snapshot().phase === 'letter') throw new Error('panel broke');
    });
    const seen: RaceState[] = [];
    r.controller.onState((s) => seen.push(s));
    await r.controller.load();
    expect(seen.some((s) => s.phase === 'letter')).toBe(true);
    error.mockRestore();
  });
});
