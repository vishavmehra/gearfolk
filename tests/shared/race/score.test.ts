import { describe, expect, it } from 'vitest';
import { challengeFor, conditionBonus, scoreRun } from '../../../src/shared/race';
import { closeness } from '../../../src/shared/race/score';
import { blueprintOf, dayAt, pinned, SEASON_START } from './helpers';

// The scorer's own marks: the day's workshop bonus is on top of them (conditions.test.ts), so the pinned day is taken without its condition (it falls on a Monday).
const { condition: _workshop, ...c } = pinned('music_box', 'cylinder_wheel');
const good = { cylinder_wheel: blueprintOf(c).intended.cylinder_wheel };
const run = (over: Partial<Parameters<typeof scoreRun>[0]> = {}) => scoreRun({ challenge: c, build: good, ms: 45_000, swaps: 1, runs: 1, helper: false, ...over });

describe('scoreRun', () => {
  it('a perfect run is 800: fix 300, speed 250, precision 150, thrift 100', () => {
    expect(run()).toEqual({ fix: 300, speed: 250, precision: 150, thrift: 100, total: 800, ms: 45_000, ranked: false, practice: true });
  });

  it('speed is 250 at 45 s, 125 at 322.5 s and 0 at 600 s, linear between and flat outside', () => {
    expect(run({ ms: 45_000 }).speed).toBe(250);
    expect(run({ ms: 322_500 }).speed).toBe(125);
    expect(run({ ms: 600_000 }).speed).toBe(0);
    expect(run({ ms: 0 }).speed).toBe(250);
    expect(run({ ms: 10_000 }).speed).toBe(250);
    expect(run({ ms: 900_000 }).speed).toBe(0);
    expect(run({ ms: 183_750 }).speed).toBe(188); // a quarter of the way down, rounded
    expect(run({ ms: Number.NaN }).speed).toBe(0);
  });

  it('precision is full on the target and falls to 0 at the edge of the band', () => {
    expect(run().precision).toBe(150);
    expect(closeness(0.4, 0.4, 0.1)).toBe(1);
    expect(closeness(-0.4, 0.4, 0.1)).toBe(1); // speed targets compare magnitudes
    expect(closeness(0.42, 0.4, 0.1)).toBeCloseTo(0.5, 12);
    expect(closeness(0.44, 0.4, 0.1)).toBeCloseTo(0, 9);
    expect(closeness(0.36, 0.4, 0.1)).toBeCloseTo(0, 9);
    expect(closeness(0.9, 0.4, 0.1)).toBe(0);
    expect(closeness(0.4, 0.4, 0)).toBe(1);
  });

  it('thrift loses 15 per swap beyond the first, 10 per test run beyond two, 40 for the Helper, and never goes below 0', () => {
    expect(run({ swaps: 0, runs: 0 }).thrift).toBe(100);
    expect(run({ swaps: 1, runs: 2 }).thrift).toBe(100);
    expect(run({ swaps: 3 }).thrift).toBe(70);
    expect(run({ runs: 5 }).thrift).toBe(70);
    expect(run({ helper: true }).thrift).toBe(60);
    expect(run({ swaps: 3, runs: 5, helper: true }).thrift).toBe(0);
    expect(run({ swaps: 99, runs: 99, helper: true }).thrift).toBe(0);
    expect(run({ swaps: -4, runs: Number.NaN }).thrift).toBe(100);
  });

  it('gives no fix unless the build runs, and nothing to measure for precision', () => {
    const none = run({ build: {} });
    expect(none.fix).toBe(0);
    expect(none.precision).toBe(0);
    expect(none.total).toBe(none.speed + none.thrift);
    expect(run({ build: { cylinder_wheel: c.faultyPartId } }).fix).toBe(0);
    expect(run({ build: { bracket_left: 'bracket_support_brass' } }).fix).toBe(0); // not an unlocked socket
  });

  it('leaves ranked and practice for the caller: a card starts as practice', () => {
    expect(run()).toMatchObject({ ranked: false, practice: true });
  });

  it('the rows are whole numbers that add up to the total, and the total never passes 800 plus the workshop bonus of the day, for every day', () => {
    for (let i = 0; i < 120; i++) {
      const day = challengeFor(dayAt(i), SEASON_START);
      const bp = blueprintOf(day);
      for (const ms of [0, 45_000, 100_001, 322_500, 599_999, 1e9]) {
        const card = scoreRun({ challenge: day, build: { [day.faultySocket]: bp.intended[day.faultySocket] }, ms, swaps: 1, runs: 2, helper: false });
        for (const v of [card.fix, card.speed, card.precision, card.thrift, card.total]) expect(Number.isInteger(v)).toBe(true);
        expect(card.total).toBe(card.fix + card.speed + card.precision + card.thrift + (card.workshop ?? 0));
        expect(card.total).toBeLessThanOrEqual(800 + conditionBonus(day.condition)); // the day's workshop bonus is on top of the 800
        expect(card.fix).toBe(300);
        expect(card.precision).toBe(150);
      }
    }
  });
});
