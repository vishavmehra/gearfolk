// The Town lights setting (Pause): the town's night look follows the device's clock ("auto"), or stays by day or by night whatever the hour.
import type { TownLights } from '../../shared/game/save';

/** An hour that is surely day, and one that is surely night, for `isNightHour` (race.ts: night from 19:00 to 06:00). */
export const DAY_HOUR = 12;
export const NIGHT_HOUR = 23;

/** The hour the town is dressed for: the real one when the setting is auto, a fixed one when the player chose day or night. */
export function townLightsHour(lights: TownLights, realHour: number): number {
  if (lights === 'day') return DAY_HOUR;
  if (lights === 'night') return NIGHT_HOUR;
  return realHour;
}
