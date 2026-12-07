import { scheduler, settings } from '@devvit/web/server';
import type { DayKey, ModSettings } from '../../shared/api';
import { DEFAULT_TOWN, parseTownSetting, resolveTown } from '../../shared/content/towns';
import type { TownId } from '../../shared/content/towns';
import { seasonDay } from '../../shared/season';
import { seasonStart } from './post';
import { now, today } from './time';

/** The mod setting key in `devvit.json` (subreddit scope). */
const POST_HOUR_KEY = 'postHourUtc';
const TOWN_KEY = 'town';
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

/**
 * The town this subreddit hosts on `day` (default today; P2): the `town` setting, with `rotate` read by the season `day` falls in (odd seasons Tockton, even Saltwind),
 * so a post of last season keeps its town. Tockton when unset or unreadable.
 */
export async function hostTown(day: DayKey = today()): Promise<TownId> {
  try {
    return resolveTown(parseTownSetting(await settings.get(TOWN_KEY)), seasonDay(day, await seasonStart()).season);
  } catch (e) {
    console.error('town setting read failed', e);
    return DEFAULT_TOWN;
  }
}

/** The `town` field of a payload: absent for Tockton (what an old payload means), so a Tockton subreddit's responses stay as they were. */
export async function townField(day?: DayKey): Promise<{ town?: TownId }> {
  const town = await hostTown(day);
  return town === DEFAULT_TOWN ? {} : { town };
}

/** The mod-set values the client may show. */
export async function modSettings(day?: DayKey): Promise<ModSettings> {
  return { postHourUtc: await postHourUtc(), ...(await townField(day)) };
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
