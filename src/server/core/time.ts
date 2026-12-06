import type { DayKey } from '../../shared/api';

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
