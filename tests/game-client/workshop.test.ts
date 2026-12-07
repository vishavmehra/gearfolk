import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RaceApi } from '../../src/client/game/api';
import { HELPER_OUT_NOTE, LAMP_SPENT_NOTE, Lamp, onConditionNote } from '../../src/client/game/conditions';
import { createRaceController } from '../../src/client/game/race';
import type { RaceBenchPort, RaceControllerHandle, RaceState, RaceVerdict } from '../../src/client/game/race';
import { isXRayLensOn, setXRayLens } from '../../src/client/world/interaction/xray-state';
import type { Command } from '../../src/shared/api';
import { REPAIRS } from '../../src/shared/game/content';
import type { ConditionId } from '../../src/shared/race';
import { challengeOf, initOf } from './fixture';

// The race's side of the workshop conditions: the lens's budget under Low lamp, the Helper that is out, and the fog that lifts at the first Run. The real
// score and the real X-ray state are used; the bench is a stub, as in controller.test.ts.

const base = challengeOf('worn_spring');
const fix = REPAIRS.worn_spring.correctPartId;

interface Rig {
  controller: RaceControllerHandle;
  bench: RaceBenchPort & { pressHelper: ReturnType<typeof vi.fn>; setXray: ReturnType<typeof vi.fn>; reset: ReturnType<typeof vi.fn> };
  emit(cmd: Command): void;
  startRun(): void;
  verdict(v: RaceVerdict): void;
  states: RaceState[];
  notes: string[];
}

function rig(condition?: ConditionId): Rig {
  const bus = new Set<(c: Command) => void>();
  const runStarts = new Set<() => void>();
  const verdicts = new Set<(v: RaceVerdict) => void>();
  const xrays = new Set<(on: boolean) => void>();
  let lens = false;
  const bench = {
    begin: vi.fn(() => Promise.resolve()),
    pressRun: vi.fn(() => true),
    pressHelper: vi.fn(() => true),
    // the real bench asks the one X-ray state, which a condition may refuse; the stub does the same so the gate is exercised end to end
    setXray: vi.fn((on: boolean) => {
      setXRayLens(on);
      if (isXRayLensOn() !== lens) {
        lens = isXRayLensOn();
        for (const cb of xrays) cb(lens);
      }
    }),
    xrayOn: () => lens,
    reset: vi.fn(() => {
      setXRayLens(false);
      lens = false;
      for (const cb of xrays) cb(false);
      return Promise.resolve();
    }),
    onRunStart: (cb: () => void) => (runStarts.add(cb), () => void runStarts.delete(cb)),
    onVerdict: (cb: (v: RaceVerdict) => void) => (verdicts.add(cb), () => void verdicts.delete(cb)),
    onXray: (cb: (on: boolean) => void) => (xrays.add(cb), () => void xrays.delete(cb)),
  };
  const challenge = { ...base, ...(condition ? { condition } : {}) };
  const controller = createRaceController({
    init: initOf(challenge),
    bench,
    bus: { subscribe: (cb) => (bus.add(cb), () => void bus.delete(cb)) },
    api: (() => Promise.resolve({ ranked: true })) as unknown as RaceApi,
    now: () => 0,
  });
  const states: RaceState[] = [];
  controller.onState((s) => states.push(s));
  const notes: string[] = [];
  onConditionNote((t) => notes.push(t));
  return {
    controller,
    bench,
    emit: (cmd) => {
      for (const cb of [...bus]) cb(cmd);
    },
    startRun: () => runStarts.forEach((cb) => cb()),
    verdict: (v) => verdicts.forEach((cb) => cb(v)),
    states,
    notes,
  };
}

async function go(r: Rig): Promise<void> {
  await r.controller.load();
  r.controller.begin();
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  setXRayLens(false);
});

describe('the Lamp (Low lamp\'s budget for the lens)', () => {
  it('lets the lens on any number of times when the day has no Low lamp, and never has a gate to install', () => {
    const lamp = new Lamp(undefined);
    expect(lamp.limited).toBe(false);
    for (let i = 0; i < 5; i++) {
      expect(lamp.permits(true, false)).toBe(true);
      lamp.lit();
    }
    expect(lamp.spent).toBe(false);
    expect(new Lamp('fog').limited).toBe(false);
  });

  it('lets the lens on once under Low lamp: the second switch-on is refused and says so, turning off and staying on are not', () => {
    const lamp = new Lamp('low_lamp');
    const said: string[] = [];
    const off = onConditionNote((t) => said.push(t));
    expect(lamp.limited).toBe(true);
    expect(lamp.permits(true, false)).toBe(true);
    expect(lamp.permits(true, false)).toBe(true); // a switch-on asked for twice before the bench drew a frame costs nothing: only a lit lens counts
    lamp.lit();
    expect(lamp.spent).toBe(true);
    expect(lamp.permits(true, true)).toBe(true); // still on: nothing new
    expect(lamp.permits(false, true)).toBe(true); // turning it off is always allowed
    expect(said).toEqual([]);
    expect(lamp.permits(true, false)).toBe(false);
    expect(said).toEqual([LAMP_SPENT_NOTE]);
    off();
    lamp.reset();
    expect(lamp.spent).toBe(false);
    expect(lamp.permits(true, false)).toBe(true);
  });
});

describe('Low lamp in the race', () => {
  it('lets the lens through once, then refuses a second look from the HUD, the lens button and a tap on the lens, and says the lamp is spent', async () => {
    const r = rig('low_lamp');
    await go(r);
    expect(r.controller.snapshot()).toMatchObject({ condition: 'low_lamp', lampSpent: false, xray: false });

    r.controller.toggleXray(); // the HUD's lens: the one look
    expect(r.controller.snapshot()).toMatchObject({ xray: true, lampSpent: true });
    r.controller.toggleXray(); // put it away
    expect(r.controller.snapshot()).toMatchObject({ xray: false, lampSpent: true });
    expect(r.notes).toEqual([]);

    r.controller.toggleXray(); // a second look: refused
    expect(r.controller.snapshot().xray).toBe(false);
    expect(r.bench.setXray).toHaveBeenCalledTimes(2);
    expect(r.notes).toEqual([LAMP_SPENT_NOTE]);

    setXRayLens(true); // every other input (the lens button on the bench, a tap on the lens) reaches the one X-ray state, and the gate is there
    expect(isXRayLensOn()).toBe(false);
    expect(r.notes).toEqual([LAMP_SPENT_NOTE, LAMP_SPENT_NOTE]);
  });

  it('fills the lamp again for another go, and takes the gate away when the controller is disposed', async () => {
    const r = rig('low_lamp');
    await go(r);
    r.controller.toggleXray();
    r.controller.toggleXray();
    expect(r.controller.snapshot().lampSpent).toBe(true);

    r.controller.practiceAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.controller.snapshot().lampSpent).toBe(false);
    r.controller.toggleXray();
    expect(r.controller.snapshot().xray).toBe(true);

    r.controller.dispose();
    r.controller.toggleXray(); // nothing listens to the bench any more; the gate is gone, so the one X-ray state is free again
    setXRayLens(false);
    setXRayLens(true);
    expect(isXRayLensOn()).toBe(true);
  });

  it('is no limit on a day with another condition or none: the lens goes on as often as the player likes, and the state carries no lamp', async () => {
    for (const condition of [undefined, 'fog', 'no_helper', 'stiff_key', 'crowded_tray'] as const) {
      const r = rig(condition);
      await go(r);
      for (let i = 0; i < 4; i++) {
        r.controller.toggleXray();
        expect(r.controller.snapshot().xray, `${condition} on ${i}`).toBe(true);
        r.controller.toggleXray();
        expect(r.controller.snapshot().xray, `${condition} off ${i}`).toBe(false);
      }
      expect(r.controller.snapshot().lampSpent, String(condition)).toBeUndefined();
      expect(r.notes, String(condition)).toEqual([]);
      r.controller.dispose();
    }
  });
});

describe('The helper is out', () => {
  it('does not press the Helper on the bench, says it is out, and counts nothing', async () => {
    const r = rig('no_helper');
    await go(r);
    r.controller.helper();
    expect(r.bench.pressHelper).not.toHaveBeenCalled();
    expect(r.notes).toEqual([HELPER_OUT_NOTE]);
  });

  it('ignores a Helper command that reached the bus: it is not a first move, not a count and not in the record', async () => {
    const r = rig('no_helper');
    await r.controller.load();
    expect(r.controller.snapshot().phase).toBe('letter');
    r.emit({ t: 0, kind: 'helper' });
    expect(r.controller.snapshot().phase).toBe('letter'); // the letter is still up: it was not a move
    expect(r.controller.actions().some((a) => a.kind === 'helper')).toBe(false);
  });

  it('is the Helper as usual on any other day', async () => {
    for (const condition of [undefined, 'low_lamp', 'fog'] as const) {
      const r = rig(condition);
      await go(r);
      r.controller.helper();
      expect(r.bench.pressHelper, String(condition)).toHaveBeenCalledTimes(1);
      r.emit({ t: 1, kind: 'helper' });
      expect(r.controller.actions().some((a) => a.kind === 'helper'), String(condition)).toBe(true);
      expect(r.notes, String(condition)).toEqual([]);
      r.controller.dispose();
    }
  });
});

describe('Fog on the glass', () => {
  it('carries the condition and no Run yet, then lifts at the first Run, and comes back for another go', async () => {
    const r = rig('fog');
    await go(r);
    expect(r.controller.snapshot()).toMatchObject({ condition: 'fog' });
    expect(r.controller.snapshot().ran).toBeFalsy();
    r.emit({ t: 1, kind: 'seat', partId: fix, socket: base.faultySocket });
    expect(r.controller.snapshot().ran).toBeFalsy(); // seating is not running
    r.startRun();
    expect(r.controller.snapshot().ran).toBe(true);
    r.verdict({ status: 'runs', build: { [base.faultySocket]: fix } });
    expect(r.controller.snapshot().ran).toBe(true);

    r.controller.practiceAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.controller.snapshot().ran).toBe(false);
  });

  it('puts the condition on the state of every day that has one, and none on a day without', async () => {
    const plain = rig();
    await plain.controller.load();
    expect(plain.controller.snapshot().condition).toBeUndefined();
    for (const id of ['stiff_key', 'fog', 'crowded_tray', 'low_lamp', 'no_helper'] as const) {
      const r = rig(id);
      expect(r.controller.snapshot().condition).toBe(id);
    }
  });
});

describe('the practice card of a day with a condition', () => {
  it('counts the workshop bonus in the local card, and shows it as its own number', async () => {
    const r = rig('low_lamp');
    await go(r);
    r.controller.practiceAgain(); // another go is scored here, with the real score
    await vi.advanceTimersByTimeAsync(0);
    r.emit({ t: 1, kind: 'seat', partId: fix, socket: base.faultySocket });
    r.startRun();
    r.verdict({ status: 'runs', build: { [base.faultySocket]: fix } });
    const card = await r.controller.finish();
    expect(card.workshop).toBe(25);
    expect(card.total).toBe(card.fix + card.speed + card.precision + card.thrift + 25 + (card.clean ?? 0)); // a clean practice also carries the Clean Repair bonus (medals.ts)
  });
});
