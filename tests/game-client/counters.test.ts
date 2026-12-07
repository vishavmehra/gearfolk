import { describe, expect, it } from 'vitest';
import { compactActions, countAll, DEDUPE_MS, MAX_ACTIONS, MAX_ACTIONS_BYTES, noCounts, reduceCounters } from '../../src/client/game/counters';
import type { CounterRules } from '../../src/client/game/counters';
import type { Command } from '../../src/shared/api';

const rules: CounterRules = { unlocked: new Set(['spring']), trayParts: new Set(['spring_standard_brass', 'spring_worn_brass']) };

describe('reduceCounters', () => {
  it('counts a tray part seated on an unlocked socket as one swap', () => {
    const next = reduceCounters(noCounts(), { t: 10, kind: 'seat', partId: 'spring_standard_brass', socket: 'spring' }, rules);
    expect(next.swaps).toBe(1);
  });

  it('does not count a seating on a locked socket, or of a part the tray does not hold', () => {
    const locked = reduceCounters(noCounts(), { t: 1, kind: 'seat', partId: 'spring_standard_brass', socket: 'cylinder' }, rules);
    const foreign = reduceCounters(noCounts(), { t: 1, kind: 'seat', partId: 'gear_spur_10_m1_brass', socket: 'spring' }, rules);
    expect(locked.swaps).toBe(0);
    expect(foreign.swaps).toBe(0);
  });

  it('counts pulls and winding as nothing', () => {
    const cmds: Command[] = [
      { t: 1, kind: 'pull', partId: 'spring_worn_brass', socket: 'spring' },
      { t: 2, kind: 'wind', units: 40 },
    ];
    expect(countAll(cmds, rules)).toEqual(noCounts());
  });

  it('counts the lens switched on (a Clean Repair has none), and not the lens switched off', () => {
    expect(countAll([{ t: 3, kind: 'xray', on: false }], rules).xrays).toBe(0);
    const looked = countAll([{ t: 3, kind: 'xray', on: true }, { t: 9, kind: 'xray', on: false }], rules);
    expect(looked.xrays).toBe(1);
    expect({ swaps: looked.swaps, runs: looked.runs, helper: looked.helper }).toEqual({ swaps: 0, runs: 0, helper: false }); // the lens costs no thrift
  });

  it('counts a run press and the Helper once, and sets helper true', () => {
    const next = countAll([{ t: 100, kind: 'run' }, { t: 5000, kind: 'helper' }], rules);
    expect(next.runs).toBe(1);
    expect(next.helper).toBe(true);
  });

  it('merges a run reported twice within the dedupe window, and counts the same press apart', () => {
    const close = countAll([{ t: 1000, kind: 'run' }, { t: 1000 + DEDUPE_MS - 1, kind: 'run' }], rules);
    const apart = countAll([{ t: 1000, kind: 'run' }, { t: 1000 + DEDUPE_MS, kind: 'run' }], rules);
    expect(close.runs).toBe(1);
    expect(apart.runs).toBe(2);
  });

  it('merges a Helper pressed twice in the window into one', () => {
    expect(countAll([{ t: 0, kind: 'helper' }, { t: 100, kind: 'helper' }], rules).helper).toBe(true);
  });

  it('is pure: never changes the state it was given', () => {
    const state = noCounts();
    const frozen = JSON.stringify(state);
    reduceCounters(state, { t: 5, kind: 'run' }, rules);
    expect(JSON.stringify(state)).toBe(frozen);
  });

  it('counts a seat, three runs and the Helper as the score reads them', () => {
    const next = countAll(
      [
        { t: 1000, kind: 'pull', partId: 'spring_worn_brass', socket: 'spring' },
        { t: 2000, kind: 'seat', partId: 'spring_standard_brass', socket: 'spring' },
        { t: 3000, kind: 'run' },
        { t: 6000, kind: 'run' },
        { t: 9000, kind: 'run' },
        { t: 9500, kind: 'helper' },
      ],
      rules,
    );
    expect({ swaps: next.swaps, runs: next.runs, helper: next.helper }).toEqual({ swaps: 1, runs: 3, helper: true });
  });
});

describe('compactActions', () => {
  it('merges consecutive winding into one command', () => {
    const out = compactActions([
      { t: 1, kind: 'wind', units: 10 },
      { t: 2, kind: 'wind', units: 15 },
      { t: 3, kind: 'run' },
      { t: 4, kind: 'wind', units: 5 },
    ]);
    expect(out).toEqual([
      { t: 1, kind: 'wind', units: 25 },
      { t: 3, kind: 'run' },
      { t: 4, kind: 'wind', units: 5 },
    ]);
  });

  it('keeps the first commands and the last one when it has to cut, so the largest time survives', () => {
    const many: Command[] = Array.from({ length: MAX_ACTIONS + 50 }, (_, i) => ({ t: i, kind: 'run' }));
    const out = compactActions(many);
    expect(out).toHaveLength(MAX_ACTIONS);
    expect(out[0]).toEqual({ t: 0, kind: 'run' });
    expect(out[MAX_ACTIONS - 2]).toEqual({ t: MAX_ACTIONS - 2, kind: 'run' });
    expect(out[MAX_ACTIONS - 1]).toEqual({ t: MAX_ACTIONS + 49, kind: 'run' });
    expect(Math.max(...out.map((c) => c.t))).toBe(MAX_ACTIONS + 49);
  });

  it('changes nothing when the list fits', () => {
    const few: Command[] = [{ t: 1, kind: 'run' }, { t: 2, kind: 'helper' }];
    expect(compactActions(few)).toEqual(few);
    expect(compactActions([])).toEqual([]);
  });

  it('stays under the byte budget the finish body allows and still ends with the last command', () => {
    const long: Command[] = Array.from({ length: 100 }, (_, i) => ({ t: i, kind: 'seat', partId: 'gear_spur_24_m1_brass'.repeat(2), socket: 'socket_' + 'x'.repeat(20) + i }));
    const out = compactActions(long);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(MAX_ACTIONS_BYTES);
    expect(out.length).toBeLessThan(long.length);
    expect(out[out.length - 1]).toEqual(long[long.length - 1]);
  });
});
