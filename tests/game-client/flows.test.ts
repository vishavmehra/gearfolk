import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RaceApi } from '../../src/client/game/api';
import { cleanActions, REPLAY_GAP_MS, REPLAY_MAX_ACTIONS, ReplayDriver, schedule } from '../../src/client/game/replay';
import { createRaceController, isNightHour } from '../../src/client/game/race';
import type { DecorPort, RaceBenchPort, RaceControllerHandle, RaceVerdict, TownPort } from '../../src/client/game/race';
import type { Command, Executor } from '../../src/client/touch/commands';
import type { FinishRequest, ScoreCard } from '../../src/shared/api';
import { flourishAnchors } from '../../src/shared/race';
import { REPAIRS } from '../../src/shared/game/content';
import { challengeOf, initOf } from './fixture';

const challenge = challengeOf('worn_spring');
const fix = REPAIRS.worn_spring.correctPartId;
const bad = REPAIRS.worn_spring.faultyPartId;
const socket = challenge.faultySocket;
const [a1, a2, a3] = flourishAnchors(challenge.machine);
const card: ScoreCard = { fix: 300, speed: 200, precision: 120, thrift: 100, total: 720, ms: 41_000, ranked: true, practice: false, rank: 3 };

const seat = (t: number): Command => ({ t, kind: 'seat', partId: fix, socket });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ReplayDriver', () => {
  it('cuts a long pause and keeps the short ones', () => {
    expect(schedule([seat(500), seat(800), seat(60_000)])).toEqual([500, 800, 800 + REPLAY_GAP_MS]);
  });

  it('drops what is not well formed and orders the rest by time, at most REPLAY_MAX_ACTIONS', () => {
    const bent = [seat(900), seat(100), { kind: 'run' } as Command, seat(-5), seat(Number.NaN)];
    expect(cleanActions(bent).map((c) => c.t)).toEqual([100, 900]);
    expect(cleanActions(Array.from({ length: REPLAY_MAX_ACTIONS + 20 }, (_, i) => seat(i)))).toHaveLength(REPLAY_MAX_ACTIONS);
  });

  it('plays the seats, pulls, winds and runs at their moments, skips the helper and the lens, and ends done on the recorded time', () => {
    let clock = 0;
    const played: Array<[number, string]> = [];
    const states: Array<{ playing: boolean; done: boolean; t: number }> = [];
    const driver = new ReplayDriver({
      apply: (cmd) => (played.push([clock, cmd.kind]), true),
      onState: (s) => states.push(s),
      now: () => clock,
      stepMs: 100,
    });
    driver.start([{ t: 300, kind: 'pull', partId: bad, socket }, { t: 400, kind: 'helper' }, { t: 900, kind: 'seat', partId: fix, socket }, { t: 1_000, kind: 'xray', on: true }, { t: 1_200, kind: 'run' }]);
    expect(driver.state).toMatchObject({ playing: true, done: false, t: 0, durationMs: 1_200 });
    for (let i = 0; i < 20; i++) {
      clock += 100;
      vi.advanceTimersByTime(100);
    }
    expect(played).toEqual([[300, 'pull'], [900, 'seat'], [1_200, 'run']]);
    expect(driver.state).toEqual({ playing: false, done: true, t: 1_200, durationMs: 1_200 });
    expect(states.every((s, i) => i === 0 || s.t >= states[i - 1].t)).toBe(true); // the clock never runs back
  });

  it('shows recorded time while a long pause is cut: the clock runs through it, not past it', () => {
    let clock = 0;
    const driver = new ReplayDriver({ apply: () => true, onState: () => undefined, now: () => clock, stepMs: 100 });
    driver.start([seat(1_000), seat(31_000)]); // a 30 s pause, shown in REPLAY_GAP_MS
    clock = 1_000 + REPLAY_GAP_MS / 2;
    vi.advanceTimersByTime(100);
    expect(driver.state.t).toBeGreaterThan(1_000);
    expect(driver.state.t).toBeLessThan(31_000);
    expect(driver.state.t).toBeCloseTo(16_000, -3); // half-way through the cut pause is half-way through the recorded one
  });

  it('stop leaves it not playing; an empty list is done at once', () => {
    const clock = 0;
    const driver = new ReplayDriver({ apply: () => true, onState: () => undefined, now: () => clock });
    driver.start([seat(5_000)]);
    driver.stop();
    expect(driver.state.playing).toBe(false);
    driver.start([]);
    expect(driver.state).toMatchObject({ playing: false, done: true });
  });

  it('a throwing action does not end the replay', () => {
    let clock = 0;
    let n = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const driver = new ReplayDriver({
      apply: () => {
        if (++n === 1) throw new Error('boom');
        return true;
      },
      onState: () => undefined,
      now: () => clock,
      stepMs: 50,
    });
    driver.start([seat(0), seat(100)]);
    clock = 400;
    vi.advanceTimersByTime(400);
    expect(n).toBe(2);
    expect(driver.state.done).toBe(true);
    warn.mockRestore();
  });
});

interface Rig {
  controller: RaceControllerHandle;
  seats: Map<string, string>;
  applied: Command[];
  decor: { shown: Array<Record<string, string>>; marks: boolean[] };
  town: { opened: Array<{ awake: string[]; ripple: string | null; night: boolean }>; closed: number };
  api: ReturnType<typeof vi.fn>;
  verdict(v: RaceVerdict): void;
  reset: ReturnType<typeof vi.fn>;
}

function rig(over: { town?: boolean; townAnswer?: () => Promise<unknown>; hour?: number; loggedOut?: boolean; openFails?: boolean } = {}): Rig {
  const clock = 0;
  const bus = new Set<(c: Command) => void>();
  const verdicts = new Set<(v: RaceVerdict) => void>();
  const seats = new Map<string, string>([[socket, bad]]);
  const applied: Command[] = [];
  const decor = { shown: [] as Array<Record<string, string>>, marks: [] as boolean[] };
  const town = { opened: [] as Array<{ awake: string[]; ripple: string | null; night: boolean }>, closed: 0 };
  const reset = vi.fn(() => {
    seats.clear();
    seats.set(socket, bad);
    return Promise.resolve();
  });
  const bench: RaceBenchPort = {
    begin: () => Promise.resolve(),
    pressRun: () => true,
    pressHelper: () => true,
    setXray: () => undefined,
    xrayOn: () => false,
    reset,
    onRunStart: () => () => undefined,
    onVerdict: (cb) => (verdicts.add(cb), () => void verdicts.delete(cb)),
    onXray: () => () => undefined,
    occupantOf: (s) => seats.get(s) ?? null,
    keepAwake: () => undefined,
  };
  const executor: Executor = {
    apply(cmd) {
      applied.push(cmd);
      if (cmd.kind === 'pull') return cmd.socket === 'other' ? false : seats.delete(cmd.socket); // the 'other' socket holds a part the machine owns
      if (cmd.kind === 'seat') return !seats.has(cmd.socket) && (seats.set(cmd.socket, cmd.partId), true);
      return true;
    },
  };
  const decorPort: DecorPort = { show: (d) => decor.shown.push({ ...d }), marks: (on) => decor.marks.push(on) };
  const townPort: TownPort = {
    open: (view) => {
      town.opened.push({ awake: [...view.awake], ripple: view.ripple, night: view.night });
      return over.openFails ? Promise.reject(new Error('no town')) : Promise.resolve();
    },
    close: () => void town.closed++,
  };
  const api = vi.fn((key: string) => {
    if (key === 'POST /api/race/start') return Promise.resolve({ ranked: true });
    if (key === 'GET /api/town') return over.townAnswer ? over.townAnswer() : Promise.resolve({ day: challenge.day, awake: { music_box: '2026-12-01', windmill: '2026-12-03' }, todayMachine: 'windmill' });
    return Promise.resolve({ card, board: [], live: { racers: 1, bestMs: 41_000 } });
  });
  const controller = createRaceController({
    init: initOf(challenge, over.loggedOut ? { user: null } : {}),
    bench,
    bus: { subscribe: (cb) => (bus.add(cb), () => void bus.delete(cb)) },
    api: api as unknown as RaceApi,
    now: () => clock,
    executor: () => executor,
    decor: decorPort,
    town: over.town === false ? undefined : townPort,
    hour: () => over.hour ?? 12,
    settleMs: 0,
  });
  return { controller, seats, applied, decor, town, api, verdict: (v) => verdicts.forEach((cb) => cb(v)), reset };
}

/** Plays the repair through to the verdict, as the bench and the touch layer would. */
async function toRunsTrue(r: Rig): Promise<void> {
  await r.controller.load();
  r.controller.begin();
  r.verdict({ status: 'runs', build: { [socket]: fix } });
  await vi.advanceTimersByTimeAsync(0);
  expect(r.controller.snapshot().phase).toBe('runsTrue');
}
async function toFinished(r: Rig): Promise<void> {
  await toRunsTrue(r);
  await r.controller.finish();
}

describe('flourishes (P1.2)', () => {
  it('arms an item, places it on an anchor, and sends it with the finish', async () => {
    const r = rig();
    await toRunsTrue(r);
    r.controller.armDecor?.('lamp');
    expect(r.controller.snapshot().armedDecor).toBe('lamp');
    expect(r.decor.marks.at(-1)).toBe(true);
    expect(r.controller.placeDecor?.(a1, 'lamp')).toBe(true);
    expect(r.controller.snapshot()).toMatchObject({ decor: { [a1]: 'lamp' }, armedDecor: null });
    expect(r.decor.marks.at(-1)).toBe(false);
    expect(r.decor.shown.at(-1)).toEqual({ [a1]: 'lamp' });
    await r.controller.finish();
    const req = r.api.mock.calls.find((c) => c[0] === 'POST /api/race/finish')?.[1] as FinishRequest;
    expect(req.decor).toEqual({ [a1]: 'lamp' });
  });

  it('refuses ids that are not on the fixed lists, and clears an anchor with null', async () => {
    const r = rig();
    await toRunsTrue(r);
    expect(r.controller.placeDecor?.('music_box_flourish_9', 'lamp')).toBe(false);
    expect(r.controller.placeDecor?.(a1, 'a free text word')).toBe(false);
    r.controller.armDecor?.('a free text word');
    expect(r.controller.snapshot().armedDecor).toBeNull();
    r.controller.placeDecor?.(a1, 'bell');
    r.controller.placeDecor?.(a2, 'bow');
    r.controller.placeDecor?.(a1, null);
    expect(r.controller.snapshot().decor).toEqual({ [a2]: 'bow' });
    expect(a3).toBeDefined();
  });

  it('sends no decor when none was placed, and only places between the run and the finish', async () => {
    const r = rig();
    await r.controller.load();
    r.controller.begin();
    expect(r.controller.placeDecor?.(a1, 'bell')).toBe(false); // the machine has not run true yet
    r.verdict({ status: 'runs', build: { [socket]: fix } });
    await r.controller.finish();
    const req = r.api.mock.calls.find((c) => c[0] === 'POST /api/race/finish')?.[1] as FinishRequest;
    expect('decor' in req).toBe(false);
    expect(r.controller.placeDecor?.(a1, 'bell')).toBe(false); // the card is out
  });

  it('a practice card counts the flourishes it was given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = rig({ loggedOut: true });
    await toRunsTrue(r);
    r.api.mockImplementation((key: string) => (key === 'POST /api/race/finish' ? Promise.reject(new Error('offline')) : Promise.resolve({ ranked: false })));
    r.controller.placeDecor?.(a1, 'bell');
    r.controller.placeDecor?.(a2, 'bow');
    r.controller.placeDecor?.(a3, 'lamp');
    const done = await r.controller.finish();
    expect(done.practice).toBe(true);
    expect(done.flourish).toBe(50);
    expect(done.total).toBeGreaterThanOrEqual(50);
    warn.mockRestore();
  });
});

describe('replay (P1.12)', () => {
  it('needs the finished card; then sets the bench out again and feeds it the actions', async () => {
    const r = rig();
    await toRunsTrue(r);
    r.controller.replay?.([seat(100)]);
    expect(r.reset).not.toHaveBeenCalled();
    await r.controller.finish();
    r.controller.replay?.([{ t: 200, kind: 'pull', partId: bad, socket }, seat(900)]);
    expect(r.controller.snapshot().replayState).toMatchObject({ playing: false, done: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(r.reset).toHaveBeenCalledTimes(1);
    expect(r.controller.snapshot().replayState?.durationMs).toBe(900);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(r.applied.map((c) => c.kind)).toEqual(['pull', 'seat']);
    expect(r.controller.snapshot().replayState).toMatchObject({ playing: false, done: true, t: 900 });
    expect(r.seats.get(socket)).toBe(fix);
  });

  it('stopping puts the finished build back, and the replay stops feeding', async () => {
    const r = rig();
    await toFinished(r);
    r.controller.replay?.([{ t: 200, kind: 'pull', partId: bad, socket }, { t: 5_000, kind: 'wind', units: 3 }]);
    await vi.advanceTimersByTimeAsync(400);
    expect(r.seats.has(socket)).toBe(false); // their pull has played
    r.applied.length = 0;
    r.controller.stopReplay?.();
    expect(r.controller.snapshot().replayState).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.applied.some((c) => c.kind === 'wind')).toBe(false); // the stopped replay feeds nothing more
    expect(r.applied.map((c) => c.kind)).toEqual(['pull', 'seat']); // the bench was reset to the fault, then the viewer's fix put in
    expect(r.seats.get(socket)).toBe(fix);
  });

  it('is not started over a town view, and Practice again puts it away', async () => {
    const r = rig();
    await toFinished(r);
    await r.controller.seeTown?.();
    r.controller.replay?.([seat(100)]);
    expect(r.controller.snapshot().replayState).toBeUndefined();
    r.controller.leaveTown?.();
    r.controller.replay?.([seat(100)]);
    await vi.advanceTimersByTimeAsync(0);
    r.controller.practiceAgain();
    expect(r.controller.snapshot().replayState).toBeUndefined();
  });
});

describe('view a build (P1.3)', () => {
  it('re-seats another build through the executor and shows their flourishes; endView puts mine back', async () => {
    const r = rig();
    await toFinished(r);
    const other = 'worn_spring_wrong_part';
    r.applied.length = 0;
    const shown = await r.controller.viewBuild?.({ [socket]: other }, { [a1]: 'bell' });
    expect(shown).toBe(true);
    expect(r.controller.snapshot().viewing).toBe(true);
    expect(r.seats.get(socket)).toBe(other);
    expect(r.applied.map((c) => c.kind)).toEqual(['pull', 'seat']);
    expect(r.decor.shown.at(-1)).toEqual({ [a1]: 'bell' });
    r.controller.endView?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.controller.snapshot().viewing).toBeUndefined();
    expect(r.seats.get(socket)).toBe(fix);
    expect(r.decor.shown.at(-1)).toEqual({});
  });

  it('refuses before the finish, a build that is not ids, and drops flourishes that are not on the lists', async () => {
    const r = rig();
    await toRunsTrue(r);
    expect(await r.controller.viewBuild?.({ [socket]: bad })).toBe(false);
    await r.controller.finish();
    expect(await r.controller.viewBuild?.({ [socket]: 7 as unknown as string })).toBe(false);
    expect(await r.controller.viewBuild?.([] as unknown as Record<string, string>)).toBe(false);
    await r.controller.viewBuild?.({ [socket]: fix }, { not_an_anchor: 'bell' });
    expect(r.decor.shown.at(-1)).toEqual({});
  });

  it('reports false when a part cannot be seated', async () => {
    const r = rig();
    await toFinished(r);
    r.reset.mockImplementation(() => (r.seats.set('other', 'locked'), Promise.resolve())); // the executor will not pull it, so it will not take a seat there
    expect(await r.controller.viewBuild?.({ other: fix })).toBe(false);
  });
});

describe('See Tockton (P1.8)', () => {
  it('asks the server, wakes the districts it names and ripples today\'s, by day when the clock says day', async () => {
    const r = rig({ hour: 14 });
    await toFinished(r);
    const states: Array<string | undefined> = [];
    r.controller.onState((s) => states.push(s.townPhase));
    await r.controller.seeTown?.();
    expect(r.api).toHaveBeenCalledWith('GET /api/town');
    expect(r.town.opened).toEqual([{ awake: ['plot_music_box'], ripple: 'plot_windmill', night: false }]);
    expect(states).toContain('loading');
    expect(r.controller.snapshot().townPhase).toBe('open');
    r.controller.leaveTown?.();
    expect(r.controller.snapshot().townPhase).toBe('closed');
    expect(r.town.closed).toBe(1);
  });

  it('is night by the device hour', () => {
    expect([0, 5, 19, 23].every(isNightHour)).toBe(true);
    expect([6, 12, 18].some(isNightHour)).toBe(false);
  });

  it('shows the night look at night', async () => {
    const r = rig({ hour: 22 });
    await toFinished(r);
    await r.controller.seeTown?.();
    expect(r.town.opened[0].night).toBe(true);
  });

  it('uses the day\'s own answer when the server cannot be asked, and fails softly when the town will not load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = rig({ townAnswer: () => Promise.reject(new Error('offline')), openFails: true });
    await toFinished(r);
    await r.controller.seeTown?.();
    expect(r.controller.snapshot().townPhase).toBe('failed');
    expect(r.controller.snapshot().card).toBeDefined(); // the card stays
    expect(r.town.opened[0].ripple).toBe('plot_music_box'); // today's machine is the challenge's
    r.controller.leaveTown?.();
    expect(r.controller.snapshot().townPhase).toBe('closed');
    expect(r.town.closed).toBe(0); // there was nothing open to close
    warn.mockRestore();
  });

  it('does nothing before the finish, or without a town port', async () => {
    const early = rig();
    await toRunsTrue(early);
    await early.controller.seeTown?.();
    expect(early.controller.snapshot().townPhase).toBeUndefined();
    const none = rig({ town: false });
    await toFinished(none);
    await none.controller.seeTown?.();
    expect(none.controller.snapshot().townPhase).toBeUndefined();
  });

  it('closes a town that finished loading after the player left', async () => {
    let release: (v: unknown) => void = () => undefined;
    const r = rig();
    await toFinished(r);
    const gate = new Promise<unknown>((resolve) => (release = resolve));
    r.api.mockImplementation((key: string) => (key === 'GET /api/town' ? gate : Promise.resolve({})));
    const pending = r.controller.seeTown?.();
    r.controller.leaveTown?.();
    release({ day: challenge.day, awake: {}, todayMachine: 'music_box' });
    await pending;
    expect(r.controller.snapshot().townPhase).toBe('closed');
    expect(r.town.closed).toBeGreaterThanOrEqual(1);
  });
});
