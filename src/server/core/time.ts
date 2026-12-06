import type { DayKey } from '../../shared/api';
import { dayNumber } from '../../shared/game/date';

/** The one clock the server reads, so a test can freeze it with fake timers. */
export const now = (): number => Date.now();

/** The UTC calendar day of an epoch-millisecond time. */
export const utcDay = (ms: number): DayKey => new Date(ms).toISOString().slice(0, 10);

/** The current UTC day: the challenge is the same for everyone on it. */
export const today = (): DayKey => utcDay(now());

/** `day` shifted by `n` whole days (negative goes back). */
export function addDays(day: DayKey, n: number): DayKey {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return utcDay(Date.UTC(y, m - 1, d) + n * 86_400_000);
}

const DAY_MS = 86_400_000;

/** The weekday of a UTC day: 0 is Sunday, 6 is Saturday. */
export const weekday = (day: DayKey): number => new Date(dayNumber(day) * DAY_MS).getUTCDay();

/** The ISO week a day belongs to, `YYYY-Www` (weeks run Monday to Sunday). */
export function isoWeek(day: DayKey): string {
  const dn = dayNumber(day);
  const thursday = dn - ((dn + 3) % 7) + 3; // 1970-01-01 was a Thursday, so (dn + 3) % 7 is 0 on a Monday
  const year = new Date(thursday * DAY_MS).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1) / DAY_MS) / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** The seven days of the ISO week of `day`, Monday first. */
export function weekDays(day: DayKey): DayKey[] {
  const monday = addDays(day, -((dayNumber(day) + 3) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The first Saturday on or after `day`. */
export const saturdayOnOrAfter = (day: DayKey): DayKey => addDays(day, (6 - weekday(day) + 7) % 7);
