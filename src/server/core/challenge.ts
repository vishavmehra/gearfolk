import type { Challenge, DayKey } from '../../shared/api';
import { challengeFor, grandChallenge, isGrandBuildDay } from '../../shared/race';
import { seasonStart } from './post';
import { saboteurPick } from './saboteur';
import { GRAND_BUILD_ON, hostTown } from './settings';

/** The challenge for a day, with the season's start clamped so an old post never sees a negative season day. The machine comes from the hosting town's pool (P2). A Saturday carries the community's chosen design and a Sunday is the Grand Build (P2: the Music Box, in every town). */
export async function challengeOf(day: DayKey): Promise<Challenge> {
  const s = await seasonStart();
  const start = s <= day ? s : day;
  if (GRAND_BUILD_ON && isGrandBuildDay(day)) return grandChallenge(day, start);
  return (await saboteurPick(day, start))?.challenge ?? challengeFor(day, start, await hostTown(day));
}
