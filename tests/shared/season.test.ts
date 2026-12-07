import { describe, expect, it } from 'vitest';
import { isSeasonLastDay, SEASON_DAYS, seasonDay } from '../../src/shared/season';

const START = '2026-12-06';
const plus = (n: number): string => new Date(Date.UTC(2026, 11, 6 + n)).toISOString().slice(0, 10);

describe('the season calendar', () => {
  it('runs 14 days: the first day is day 1 of season 1, the 14th is the last, the 15th opens season 2', () => {
    expect(SEASON_DAYS).toBe(14);
    expect(seasonDay(START, START)).toEqual({ season: 1, dayOfSeason: 1, lastDay: false });
    expect(seasonDay(plus(12), START)).toEqual({ season: 1, dayOfSeason: 13, lastDay: false });
    expect(seasonDay(plus(13), START)).toEqual({ season: 1, dayOfSeason: 14, lastDay: true });
    expect(seasonDay(plus(14), START)).toEqual({ season: 2, dayOfSeason: 1, lastDay: false });
    expect(seasonDay(plus(27), START)).toEqual({ season: 2, dayOfSeason: 14, lastDay: true });
  });

  it('finds exactly one last day in every 14, across a year end and a leap day', () => {
    let last = 0;
    for (let i = 0; i < 14 * 30; i++) if (isSeasonLastDay(plus(i), START)) last++;
    expect(last).toBe(30);
    expect(isSeasonLastDay('2028-03-01', '2028-02-17')).toBe(true); // 2028-02-17 + 13 days, over the 29th of February
  });

  it('treats a day before the start as the first day of the first season', () => {
    expect(seasonDay('2026-12-01', START)).toEqual({ season: 1, dayOfSeason: 1, lastDay: false });
  });

  it('refuses a date that is not a real day', () => {
    expect(() => seasonDay('2026-02-30', START)).toThrow(RangeError);
    expect(() => seasonDay(START, 'later')).toThrow(RangeError);
  });
});
