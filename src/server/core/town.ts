import { redis } from '@devvit/web/server';
import type { DayKey, TownResponse } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { MACHINE_IDS } from '../../shared/game/content';
import type { MachineId } from '../../shared/game/content';
import { challengeOf } from './challenge';
import { readGreatClock } from './clock';
import { k } from './keys';
import { today } from './time';
import type { GreatClock } from '../../shared/great-clock';

/** A district wakes the first time anyone finishes a ranked repair of its machine; the day it woke stays. The hash holds no user data, so it has no expiry. */
export const wakeDistrict = (machine: MachineId, day: DayKey): Promise<number> => redis.hSetNX(k.town, machine, day);

/** `GET /api/town`: which districts are awake, and which plot today's challenge wakes. */
export async function town(day: DayKey, clock?: GreatClock): Promise<TownResponse> {
  const [h, c, greatClock] = await Promise.all([redis.hGetAll(k.town), challengeOf(day), clock ?? readGreatClock(today())]);
  const awake: TownResponse['awake'] = {};
  for (const m of MACHINE_IDS) if (isDateKey(h[m])) awake[m] = h[m];
  return { day, awake, todayMachine: c.machine, greatClock }; // the week's clock is today's, even on a post pinned to an earlier day
}
