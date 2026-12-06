// The pure formatters behind the P1 and P2 panes: score-card rows with provisional bonuses, guild tables, duel bars, the calendar, the replay
// comparison, ribbon and Saboteur sentences. No DOM here.
import { describe, expect, it } from 'vitest';
import type { GuildDuel, GuildStanding, ScoreCard, StatsResponse } from '../../src/shared/api';
import {
  buildLines,
  calendarCells,
  calendarLine,
  cupRows,
  daysBefore,
  designLine,
  duelView,
  fixClassLine,
  guildName,
  guildRows,
  isFriday,
  leaderLine,
  originalityNote,
  partLabel,
  pointsRows,
  rejectionLine,
  replayCompare,
  replayProgress,
  ribbonsLeftLine,
  socketLabel,
  statTiles,
  styleHint,
  weekLabel,
  weekdayOf,
} from '../../src/client/ui/format';
import { CARD, PRACTICE_CARD } from './fixtures';
import { CLOSED_CARD, GUILD_STATE, RICH_CARD, STATS } from './p1-fixtures';

const sum = (rows: { points: number }[]): number => rows.reduce((n, r) => n + r.points, 0);

describe('pointsRows with the P1 bonuses', () => {
  it('keeps a provisional originality out of the table: the total does not hold it yet', () => {
    const { rows, pending, total } = pointsRows(RICH_CARD);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift', 'flourish']);
    expect(rows.find((r) => r.id === 'flourish')).toMatchObject({ label: 'Style', points: 30, max: 50 });
    expect(pending).toEqual([{ id: 'originality', label: 'Originality', points: 62, max: 100 }]);
    expect(sum(rows)).toBe(total);
    expect(total).toBe(772);
  });
  it('moves originality and ribbons into the table once the day has closed, and the table still adds up', () => {
    const { rows, pending, total } = pointsRows(CLOSED_CARD);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift', 'flourish', 'originality', 'ribbons']);
    expect(pending).toEqual([]);
    expect(sum(rows)).toBe(total);
    expect(total).toBe(844);
  });
  it('shows no bonus rows on a P0 card, and no pending box', () => {
    const { rows, pending } = pointsRows(CARD);
    expect(rows).toHaveLength(4);
    expect(pending).toEqual([]);
  });
  it('holds a ribbon score back like originality while the total lacks it', () => {
    const card: ScoreCard = { ...CARD, ribbons: 10 };
    const { rows, pending } = pointsRows(card);
    expect(rows.some((r) => r.id === 'ribbons')).toBe(false);
    expect(pending.map((r) => r.id)).toEqual(['ribbons']);
  });
});

describe('score-card sentences', () => {
  it('says whether the fix was the intended part or a near fix, and nothing without a class', () => {
    expect(fixClassLine({ ...CARD, fixClass: 'exact' })).toBe('The intended part.');
    expect(fixClassLine({ ...CARD, fixClass: 'near' })).toMatch(/near fix/i);
    expect(fixClassLine(CARD)).toBeNull();
  });
  it('hints at flourishes only for a ranked run that scored no style', () => {
    expect(styleHint({ ...CARD, flourish: 0 })).toMatch(/3 flourishes.*50 style points/);
    expect(styleHint({ ...CARD, flourish: 20 })).toBeNull();
    expect(styleHint({ ...PRACTICE_CARD, flourish: 0 })).toBeNull();
    expect(styleHint(CARD)).toBeNull();
  });
  it('describes the originality of a build', () => {
    expect(originalityNote({ ...CARD, rareBuild: true })).toMatch(/Rare Build/);
    expect(originalityNote({ ...CARD, originality: 60 })).toBe('An uncommon build.');
    expect(originalityNote({ ...CARD, originality: 10 })).toBe('A build many players found.');
  });
});

describe('labels for parts and sockets', () => {
  it('reads a part id as a plain phrase', () => {
    expect(partLabel('gear_spur_36_m1_brass')).toBe('36-tooth gear');
    expect(partLabel('spring_worn_brass')).toBe('Worn mainspring');
    expect(partLabel('spring_standard_brass')).toBe('Standard mainspring');
  });
  it('reads a socket id as a place', () => {
    expect(socketLabel('SOCKET_DriveGear')).toBe('Drive gear');
    expect(socketLabel('SOCKET_spring')).toBe('Spring');
  });
  it('never returns an empty label', () => {
    expect(partLabel('???').length).toBeGreaterThan(0);
    expect(socketLabel('').length).toBeGreaterThan(0);
  });
});

describe('guild tables', () => {
  const standings: GuildStanding[] = GUILD_STATE.standings;
  it('lists all four guilds: scored ones by rank, the rest after', () => {
    const rows = guildRows(standings, 'teal');
    expect(rows.map((r) => r.guild)).toEqual(['teal', 'brass', 'walnut', 'lamplight']);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, null]);
    expect(rows.find((r) => r.guild === 'lamplight')).toMatchObject({ score: null, members: null });
    expect(rows.filter((r) => r.mine).map((r) => r.guild)).toEqual(['teal']);
  });
  it('lists the palette order when nobody has scored', () => {
    expect(guildRows(undefined, null).map((r) => r.guild)).toEqual(['brass', 'walnut', 'teal', 'lamplight']);
    expect(guildRows(undefined, null).every((r) => r.score === null && !r.mine)).toBe(true);
  });
  it('names the leader, or nobody before the first score', () => {
    expect(leaderLine(guildRows(standings, null))).toBe('Teal leads today');
    expect(leaderLine(guildRows(standings, null), false)).toBe('Teal leads');
    expect(leaderLine(guildRows(undefined, null))).toBeNull();
    expect(leaderLine(guildRows([{ guild: 'teal', score: 0, members: 1, rank: 1 }], null))).toBeNull();
  });
  it('names a guild the way a screen reader says it', () => {
    expect(guildName('lamplight')).toBe('Lamplight guild');
  });
  it('sorts the weekly Cup best first and marks last week’s winner', () => {
    const rows = cupRows({ week: '2026-W50', standings: [{ guild: 'walnut', total: 10 }, { guild: 'teal', total: 30 }, { guild: 'brass', total: 20 }], crowned: 'brass' });
    expect(rows.map((r) => r.guild)).toEqual(['teal', 'brass', 'walnut']);
    expect(rows.filter((r) => r.crowned).map((r) => r.guild)).toEqual(['brass']);
    expect(cupRows(undefined)).toEqual([]);
  });
  it('reads a week key', () => {
    expect(weekLabel('2026-W50')).toBe('Week 50');
    expect(weekLabel('2026-W05')).toBe('Week 5');
    expect(weekLabel('soon')).toBe('soon');
  });
});

describe('the weekend duel', () => {
  const duel = (over: Partial<GuildDuel> = {}): GuildDuel => ({ weekend: '2026-12-12', a: 'teal', b: 'brass', scoreA: 1640, scoreB: 1588, ...over });
  it('shares the width in proportion to the scores', () => {
    const v = duelView(duel());
    expect(v.a.share + v.b.share).toBeCloseTo(1);
    expect(v.a.share).toBeCloseTo(1640 / 3228);
    expect(v.line).toBe('Teal leads by 52.');
    expect(v.closed).toBe(false);
  });
  it('splits evenly at nothing to nothing, and says it is level', () => {
    const v = duelView(duel({ scoreA: 0, scoreB: 0 }));
    expect(v.a.share).toBe(0.5);
    expect(v.line).toBe('Dead level so far.');
  });
  it('names the leader on either side and the winner once it closes', () => {
    expect(duelView(duel({ scoreA: 10, scoreB: 30 })).line).toBe('Brass leads by 20.');
    const done = duelView(duel({ winner: 'brass' }));
    expect(done.line).toBe('Brass won the weekend.');
    expect(done.closed).toBe(true);
  });
});

describe('days and the calendar', () => {
  it('knows the weekday of a UTC day', () => {
    expect(weekdayOf('2026-12-07')).toBe(1);
    expect(weekdayOf('2026-12-11')).toBe(5);
    expect(weekdayOf('2026-12-12')).toBe(6);
    expect(weekdayOf('not a day')).toBe(-1);
  });
  it('finds Fridays only', () => {
    expect(isFriday('2026-12-11')).toBe(true);
    expect(isFriday('2026-12-10')).toBe(false);
    expect(isFriday('2026-12-12')).toBe(false);
    expect(isFriday('')).toBe(false);
  });
  it('counts back across month and year ends', () => {
    expect(daysBefore('2026-12-07', 7)).toBe('2026-11-30');
    expect(daysBefore('2027-01-02', 3)).toBe('2026-12-30');
    expect(daysBefore('2026-12-07', 0)).toBe('2026-12-07');
  });
  it('builds 14 cells, oldest first, ending on today', () => {
    const flags = Array.from({ length: 14 }, (_, i) => i % 2 === 0);
    const cells = calendarCells(flags, '2026-12-07');
    expect(cells).toHaveLength(14);
    expect(cells[0]?.day).toBe('2026-11-24');
    expect(cells.at(-1)).toMatchObject({ day: '2026-12-07', today: true, initial: 'M', label: 'Mon 7 Dec', date: 7 });
    expect(cells.filter((c) => c.today)).toHaveLength(1);
    expect(cells.map((c) => c.raced)).toEqual(flags);
  });
  it('pads a short list with days that were not raced, at the old end', () => {
    const cells = calendarCells([true, true], '2026-12-07');
    expect(cells).toHaveLength(14);
    expect(cells.slice(0, 12).some((c) => c.raced)).toBe(false);
    expect(cells.slice(12).every((c) => c.raced)).toBe(true);
  });
  it('gives nothing for a date it cannot read', () => {
    expect(calendarCells([true], 'nope')).toEqual([]);
  });
  it('sums the raced days in a line', () => {
    expect(calendarLine(calendarCells(STATS.last14, '2026-12-07'))).toBe(`Raced ${STATS.last14.filter(Boolean).length} of the last 14 days.`);
    expect(calendarLine(calendarCells([], '2026-12-07'))).toBe('No races in the last 14 days.');
  });
});

describe('season tiles', () => {
  it('shows four plates', () => {
    const tiles = statTiles(STATS);
    expect(tiles.map((t) => t.id)).toEqual(['days', 'streak', 'best', 'average']);
    expect(tiles.find((t) => t.id === 'best')?.value).toBe(String(STATS.best));
  });
  it('reads a missing figure as a dash', () => {
    const none: StatsResponse = { ...STATS, daysRaced: 0, best: 0, average: undefined, longestStreak: 0 };
    const tiles = statTiles(none);
    expect(tiles.find((t) => t.id === 'best')?.value).toBe('-');
    expect(tiles.find((t) => t.id === 'average')?.value).toBe('-');
    expect(tiles.find((t) => t.id === 'days')?.value).toBe('0');
  });
});

describe('the ghost run comparison', () => {
  it('says how far behind you were', () => {
    const c = replayCompare(31_400, 41_230);
    expect(c).toMatchObject({ top: '0:31', yours: '0:41', gapSeconds: 10 });
    expect(c.verdict).toBe('You were 10 s slower than the top run.');
  });
  it('says when you won, and when it was level', () => {
    expect(replayCompare(41_000, 31_000).verdict).toBe('You beat the top run by 10 s.');
    expect(replayCompare(31_000, 31_200).verdict).toBe('Level with the top run.');
  });
  it('has no verdict without both times', () => {
    expect(replayCompare(31_400, undefined)).toEqual({ top: '0:31', yours: null, gapSeconds: null, verdict: '' });
    expect(replayCompare(undefined, 41_000)).toMatchObject({ top: '-', yours: '0:41', verdict: '' });
  });
  it('keeps progress between 0 and 1, and 0 when there is no length', () => {
    expect(replayProgress(5000, 10_000)).toBe(0.5);
    expect(replayProgress(20_000, 10_000)).toBe(1);
    expect(replayProgress(-5, 10_000)).toBe(0);
    expect(replayProgress(5, 0)).toBe(0);
    expect(replayProgress(Number.NaN, 10)).toBe(0);
  });
});

describe('ribbon and Saboteur sentences', () => {
  it('counts the ribbons left, within the daily allowance', () => {
    expect(ribbonsLeftLine(2, 3)).toBe('2 of 3 ribbons left');
    expect(ribbonsLeftLine(9, 3)).toBe('3 of 3 ribbons left');
    expect(ribbonsLeftLine(-1, 3)).toBe('0 of 3 ribbons left');
    expect(ribbonsLeftLine(1, 1)).toBe('1 of 1 ribbon left');
  });
  it('lists a build as short lines in a steady order', () => {
    expect(buildLines({ SOCKET_Pinion: 'gear_spur_10_m1_brass', SOCKET_DriveGear: 'gear_spur_22_m1_brass' })).toEqual([
      'Drive gear: 22-tooth gear',
      'Pinion: 10-tooth gear',
    ]);
    expect(buildLines({})).toEqual([]);
  });
  it('writes a design as one sentence', () => {
    expect(designLine({ machine: 'windmill', socket: 'SOCKET_DriveGear', partId: 'gear_spur_36_m1_brass' })).toBe('The Windmill: a 36-tooth gear in the drive gear socket.');
  });
  it('explains every refusal in the workshop’s words, and has a fallback', () => {
    for (const reason of ['unknown', 'unreachable', 'runs_fine', 'no_fix'] as const) expect(rejectionLine(reason).length).toBeGreaterThan(10);
    expect(new Set(['unknown', 'unreachable', 'runs_fine', 'no_fix'].map((r) => rejectionLine(r as 'unknown'))).size).toBe(4);
    expect(rejectionLine(undefined)).toMatch(/not accepted/);
  });
});

describe('copy hygiene', () => {
  it('uses no http links and no em dashes in the authored sentences', () => {
    const lines = [
      rejectionLine('unknown'),
      rejectionLine('no_fix'),
      rejectionLine(undefined),
      fixClassLine({ ...CARD, fixClass: 'near' }) ?? '',
      styleHint({ ...CARD, flourish: 0 }) ?? '',
      originalityNote({ ...CARD, rareBuild: true }),
    ];
    for (const l of lines) {
      expect(l).not.toMatch(/https?:/);
      expect(l).not.toContain('—');
    }
  });
});
