import { describe, expect, it } from 'vitest';
import { asGreatClock, clockFromMessage, DEFAULT_GOALS, dressingLine, gaugeFill, gaugeLine, gazetteLine, goalsFor, milestoneOf, nextGoal, woundLine } from '../../src/shared/great-clock';
import type { GreatClock } from '../../src/shared/great-clock';

const clock = (turns: number, goals: GreatClock['goals'] = [25, 75, 150]): GreatClock => ({ week: '2026-W50', turns, goals, milestone: milestoneOf(turns, goals) });

describe('the Great Clock: copy and arithmetic (lane GC)', () => {
  it('says the line the brief asks for, towards the next goal', () => {
    expect(gaugeLine(clock(61))).toBe('Great Clock: 61 of 75 turns this week');
    expect(woundLine(clock(62))).toBe('You wound the Great Clock: 62 of 75');
    expect(gaugeLine(clock(4))).toBe('Great Clock: 4 of 25 turns this week');
    expect(gaugeLine(clock(75))).toBe('Great Clock: 75 of 150 turns this week'); // reaching a goal moves the line on to the next one
  });

  it('says so, in one short line, once all three goals are reached', () => {
    expect(gaugeLine(clock(150))).toBe('Great Clock: 150 turns. The festival is lit.');
    expect(gaugeLine(clock(150)).length).toBeLessThanOrEqual(46); // one line of the inline card
    expect(woundLine(clock(151))).toBe('You wound the Great Clock: turn 151. The festival is on.');
    expect(nextGoal(clock(150))).toBeNull();
    expect(gazetteLine(clock(2))).toBe('The Great Clock stood at 2 of 25 turns this week. The town waits for its bunting.');
    expect(gazetteLine(clock(160))).toContain('Bunting, lanterns and fireworks dress the town.');
    expect(gaugeLine(clock(1, [5, 15, 30])).includes('1 of 5')).toBe(true);
  });

  it('fills the gauge by the turns towards the next goal, and never past full', () => {
    expect(gaugeFill(clock(0))).toBe(0);
    expect(gaugeFill(clock(61))).toBeCloseTo(61 / 75, 9);
    expect(gaugeFill(clock(150))).toBe(1);
    expect(gaugeFill(clock(900))).toBe(1);
  });

  it('counts the milestones at the goals, and describes what the town wears at each', () => {
    expect([24, 25, 74, 75, 149, 150].map((t) => milestoneOf(t, [25, 75, 150]))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([0, 1, 2, 3].map((m) => dressingLine(m as 0 | 1 | 2 | 3))).toEqual([
      'The town waits for its bunting.',
      'Bunting hangs across the square.',
      'Bunting hangs across the square and lanterns line the streets.',
      'Bunting, lanterns and fireworks dress the town.',
    ]);
  });

  it('scales the goals with last week and always leaves them ascending', () => {
    expect(goalsFor(0)).toBe(DEFAULT_GOALS);
    expect(goalsFor(Number.NaN)).toBe(DEFAULT_GOALS);
    expect(goalsFor(21)).toEqual([5, 20, 40]);
    for (const n of [1, 2, 3, 14, 15, 16, 100, 12_345]) {
      const g = goalsFor(n);
      expect(g[0]).toBeGreaterThanOrEqual(5);
      expect(g[0]).toBeLessThan(g[1]);
      expect(g[1]).toBeLessThan(g[2]);
    }
  });
});

describe('the Great Clock: untrusted JSON from a realtime message (lane GC)', () => {
  const good = { week: '2026-W50', turns: 75, goals: [25, 75, 150], milestone: 0 };

  it('takes a well-formed clock and recomputes the milestone instead of believing it', () => {
    expect(asGreatClock(good)).toEqual({ week: '2026-W50', turns: 75, goals: [25, 75, 150], milestone: 2 });
    expect(asGreatClock({ ...good, turns: 75.9 })?.turns).toBe(75);
    expect(clockFromMessage({ type: 'clock', clock: good })?.milestone).toBe(2);
  });

  it.each([
    ['not an object', 'x'],
    ['null', null],
    ['a bad week', { ...good, week: 'this week' }],
    ['negative turns', { ...good, turns: -1 }],
    ['infinite turns', { ...good, turns: Infinity }],
    ['text turns', { ...good, turns: '75' }],
    ['two goals', { ...good, goals: [25, 75] }],
    ['goals out of order', { ...good, goals: [75, 25, 150] }],
    ['a zero goal', { ...good, goals: [0, 75, 150] }],
    ['text goals', { ...good, goals: ['25', 75, 150] }],
  ])('refuses %s', (_label, value) => {
    expect(asGreatClock(value)).toBeNull();
  });

  it('ignores every message that is not a clock nudge', () => {
    expect(clockFromMessage({ type: 'finish', live: { racers: 1, bestMs: null } })).toBeNull();
    expect(clockFromMessage({ type: 'clock', clock: { turns: 3 } })).toBeNull();
    expect(clockFromMessage(null)).toBeNull();
    expect(clockFromMessage(undefined)).toBeNull();
  });
});
