import type { Challenge, DayKey } from '../../shared/api';
import { challengeFor } from '../../shared/race';
import { seasonStart } from './post';
import { saboteurPick } from './saboteur';

/** The challenge for a day, with the season's start clamped so an old post never sees a negative season day. A Saturday carries the community's chosen design (P2). */
export async function challengeOf(day: DayKey): Promise<Challenge> {
  const s = await seasonStart();
  const start = s <= day ? s : day;
  return (await saboteurPick(day, start))?.challenge ?? challengeFor(day, start);
}
