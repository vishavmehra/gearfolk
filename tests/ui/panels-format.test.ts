import { describe, expect, it } from 'vitest';
import type { ScoreCard } from '../../src/shared/api';
import {
  boardView,
  clockRunning,
  controlStates,
  displayMs,
  formatTime,
  liveLine,
  phaseHint,
  pointsRows,
  standingLine,
  symptomLine,
} from '../../src/client/ui/format';
import { BOARD, CARD, PRACTICE_CARD, state } from './fixtures';

const sum = (rows: { points: number }[]): number => rows.reduce((n, r) => n + r.points, 0);

describe('formatTime', () => {
  it('reads m:ss, flooring the seconds', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(41_230)).toBe('0:41');
    expect(formatTime(41_999)).toBe('0:41');
    expect(formatTime(60_000)).toBe('1:00');
    expect(formatTime(725_000)).toBe('12:05');
  });
  it('never shows a negative or broken time', () => {
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('pointsRows', () => {
  it('lists fix, speed, precision and thrift and adds up to the total', () => {
    const { rows, total } = pointsRows(CARD);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift']);
    expect(rows.map((r) => r.max)).toEqual([300, 250, 150, 100]);
    expect(total).toBe(742);
    expect(sum(rows)).toBe(total);
  });
  it('adds the bonus lines only when they scored, and still adds up', () => {
    const card: ScoreCard = { ...CARD, flourish: 20, ribbons: 5, total: 767 };
    const { rows, total } = pointsRows(card);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift', 'flourish', 'ribbons']);
    expect(sum(rows)).toBe(total);
    expect(pointsRows({ ...CARD, flourish: 0 }).rows.some((r) => r.id === 'flourish')).toBe(false);
  });
  it('shows an Other line when the total holds more or less than the lines, so the table never lies', () => {
    const more = pointsRows({ ...CARD, total: 750 });
    expect(more.rows.at(-1)).toMatchObject({ id: 'other', points: 8 });
    expect(sum(more.rows)).toBe(750);
    const less = pointsRows({ ...CARD, total: 740 });
    expect(less.rows.at(-1)).toMatchObject({ id: 'other', points: -2 });
    expect(sum(less.rows)).toBe(740);
  });
  it('rounds, and treats missing or negative figures as zero', () => {
    const { rows, total } = pointsRows({ ...CARD, fix: 300.4, speed: 211.6, precision: -3, thrift: Number.NaN, total: 512 });
    expect(rows.map((r) => r.points).slice(0, 4)).toEqual([300, 212, 0, 0]);
    expect(sum(rows)).toBe(total);
  });
  it('holds for the extremes of the P0 scale', () => {
    const top: ScoreCard = { ...CARD, fix: 300, speed: 250, precision: 150, thrift: 100, total: 800 };
    expect(pointsRows(top).rows).toHaveLength(4);
    const none: ScoreCard = { ...CARD, fix: 0, speed: 0, precision: 0, thrift: 0, total: 0 };
    expect(sum(pointsRows(none).rows)).toBe(0);
  });
});

describe('copy', () => {
  it('says where the run counts', () => {
    expect(standingLine(CARD)).toContain('number 4');
    expect(standingLine({ ...CARD, rank: undefined })).toMatch(/^Ranked/);
    expect(standingLine(PRACTICE_CARD)).toMatch(/Practice run/);
  });
  it('describes both symptom kinds in a sentence', () => {
    expect(symptomLine({ kind: 'short_runtime', seconds: 6 })).toBe('It runs for only 6 seconds, then stops.');
    expect(symptomLine({ kind: 'short_runtime', seconds: 1 })).toBe('It runs for only 1 second, then stops.');
    expect(symptomLine({ kind: 'speed_ratio', ratio: 1.6 })).toMatch(/160%.*too fast/);
    expect(symptomLine({ kind: 'speed_ratio', ratio: 0.5 })).toMatch(/50%.*too slow/);
  });
  it('gives each phase and each solver verdict a line, and none says "undefined"', () => {
    for (const phase of ['loading', 'letter', 'diagnose', 'fixing', 'running', 'runsTrue', 'finished'] as const) {
      expect(phaseHint(state({ phase })).text).toMatch(/\w/);
    }
    for (const status of ['runs', 'runs_wrong', 'jams', 'incomplete'] as const) {
      const hint = phaseHint(state({ status }));
      expect(hint.text).not.toMatch(/undefined/);
    }
    expect(phaseHint(state({ status: 'jams' })).tone).toBe('warn');
    expect(phaseHint(state({ phase: 'runsTrue', status: 'runs' })).tone).toBe('good');
  });
  it('moves on from the diagnosis once the player has pulled, seated or wound: the lens line does not outstay its use', () => {
    expect(phaseHint(state({ phase: 'diagnose', xray: true })).text).toMatch(/lens shows what turns inside/);
    const fixing = phaseHint(state({ phase: 'fixing', xray: true })).text;
    expect(fixing).not.toMatch(/lens|Look for/);
    expect(fixing).toMatch(/Tap a tray part, then its socket/); // the key has its own words: the dial, or the bench's run sign
    expect(phaseHint(state({ phase: 'fixing', status: 'jams' })).tone).toBe('warn'); // a verdict still wins
  });
  it('says tap for every touch: no drag, pinch or grab in a hint', () => {
    for (const phase of ['diagnose', 'fixing'] as const) for (const xray of [true, false]) expect(phaseHint(state({ phase, xray })).text).not.toMatch(/drag|pinch|grab|hand/i);
  });
  it('writes the live line', () => {
    expect(liveLine({ racers: 0, bestMs: null })).toMatch(/first/);
    expect(liveLine({ racers: 1, bestMs: 31_000 })).toBe('1 racer, fastest 0:31');
    expect(liveLine({ racers: 37, bestMs: 31_400 })).toBe('37 racers, fastest 0:31');
  });
});

describe('boardView', () => {
  it('shows the top rows and marks the player when among them', () => {
    const v = boardView(BOARD, { name: 'Tick_And_Tock' });
    expect(v.rows).toHaveLength(6);
    expect(v.youIndex).toBe(1);
    expect(v.extra).toBeNull();
  });
  it('appends the player below the top rows, never twice', () => {
    const row = { rank: 9, name: 'gearhand', total: 600, ms: 99_000 };
    const v = boardView(BOARD, { name: 'gearhand', row });
    expect(v.youIndex).toBe(-1);
    expect(v.extra).toBe(row);
    expect(boardView(BOARD, { name: 'cogwright_mira', row }).extra).toBeNull();
  });
  it('has no extra row for a logged-out viewer or a player with no run', () => {
    expect(boardView(BOARD, null).extra).toBeNull();
    expect(boardView(BOARD, { name: 'gearhand' }).extra).toBeNull();
  });
});

describe('clock and controls', () => {
  it('runs the clock only while the player is working', () => {
    expect(clockRunning('fixing')).toBe(true);
    expect(clockRunning('running')).toBe(true);
    expect(clockRunning('letter')).toBe(false);
    expect(clockRunning('finished')).toBe(false);
  });
  it('interpolates between controller states while the clock runs', () => {
    expect(displayMs(state({ elapsedMs: 10_000 }), 1_000, 1_750)).toBe(10_750);
    expect(displayMs(state({ phase: 'finished', elapsedMs: 10_000 }), 1_000, 5_000)).toBe(10_000);
    expect(displayMs(state({ elapsedMs: 10_000 }), 2_000, 1_000)).toBe(10_000);
  });
  it('enables the medallions by phase', () => {
    expect(controlStates(state({ phase: 'loading' }), false)).toEqual({ run: false, xray: false, helper: false, finish: false });
    expect(controlStates(state({ phase: 'fixing' }), false)).toEqual({ run: true, xray: true, helper: true, finish: false });
    expect(controlStates(state({ phase: 'running' }), false)).toEqual({ run: false, xray: true, helper: false, finish: false });
    expect(controlStates(state({ phase: 'runsTrue', canFinish: true }), false).finish).toBe(true);
    expect(controlStates(state({ phase: 'runsTrue', canFinish: true }), true).finish).toBe(false);
    expect(controlStates(state({ phase: 'finished', canFinish: true }), false).finish).toBe(false);
  });
  it('lets Finish through only when the controller says the build runs', () => {
    expect(controlStates(state({ phase: 'fixing', canFinish: false }), false).finish).toBe(false);
    expect(controlStates(state({ phase: 'fixing', canFinish: true }), false).finish).toBe(true);
  });
});
