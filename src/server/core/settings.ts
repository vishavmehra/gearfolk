import { scheduler, settings } from '@devvit/web/server';
import type { DayKey, ModSettings } from '../../shared/api';
import { now } from './time';

/** The mod setting key in `devvit.json` (subreddit scope). */
const POST_HOUR_KEY = 'postHourUtc';
const HOUR_MS = 3_600_000;

/** The Sunday Grand Build (P2): on a UTC Sunday the daily is the whole Music Box, built in stages (`shared/race/grand.ts`). Switch it off here and every day is a repair again. */
export const GRAND_BUILD_ON = true;

/** The UTC hour the mod chose for the daily race post: a whole number 0-23, and 0 (midnight, the Gazette's time) when unset, out of range or unreadable. */
export async function postHourUtc(): Promise<number> {
  try {
    const v = Number(await settings.get<number>(POST_HOUR_KEY));
    return Number.isInteger(v) && v >= 0 && v <= 23 ? v : 0;
  } catch (e) {
    console.error('settings read failed', e);
    return 0;
  }
}

/** The mod-set values the client may show. */
export async function modSettings(): Promise<ModSettings> {
  return { postHourUtc: await postHourUtc() };
}

/** The validation endpoint of the setting: a whole number of hours from 0 to 23. */
export const validPostHour = (value: unknown): { success: boolean; error?: string } =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23
    ? { success: true }
    : { success: false, error: 'Enter a whole hour from 0 to 23 (UTC).' };

/**
 * Asks the scheduler to post `day`'s race at the mod's hour. Returns false when it should be posted now instead: the hour is midnight, has already
 * passed, or the scheduler refused (then the fixed midnight cron acts as the fallback and the post goes up at once).
 */
export async function schedulePost(day: DayKey, hour: number): Promise<boolean> {
  const runAt = new Date(Date.parse(`${day}T00:00:00.000Z`) + hour * HOUR_MS);
  if (hour === 0 || runAt.getTime() <= now()) return false;
  try {
    await scheduler.runJob({ name: 'race-post', data: { day }, runAt });
    return true;
  } catch (e) {
    console.error('could not schedule the race post; posting now', e);
    return false;
  }
}
