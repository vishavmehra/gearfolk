// The season's calendar: a season is `SEASON_DAYS` consecutive UTC days counted from the day the app was installed (`cfg.seasonStart`).
// Pure date maths, no clock: the server decides what "today" is, and tests pass any day they like.

import { dayNumber } from './game/date';

/** How many days one season lasts (the season page's calendar shows the same 14). */
export const SEASON_DAYS = 14;

export interface SeasonDay {
  /** The season number, from 1. */
  season: number;
  /** The day of that season, from 1 to `SEASON_DAYS`. */
  dayOfSeason: number;
  /** True on the season's final day: opening night. */
  lastDay: boolean;
}

/** Where `day` falls in the season calendar that began on `start`. A day before the start counts as the first day of season 1. */
export function seasonDay(day: string, start: string): SeasonDay {
  const index = Math.max(0, dayNumber(day) - dayNumber(start));
  const dayOfSeason = (index % SEASON_DAYS) + 1;
  return { season: Math.floor(index / SEASON_DAYS) + 1, dayOfSeason, lastDay: dayOfSeason === SEASON_DAYS };
}

/** True when `day` is the last day of a season (opening night). */
export const isSeasonLastDay = (day: string, start: string): boolean => seasonDay(day, start).lastDay;
