import { context, reddit } from '@devvit/web/server';
import type { DayKey, FlairResponse } from '../../shared/api';
import { flairText } from '../../shared/flair';
import type { FlairExtras } from '../../shared/flair';
import { ApiError } from './errors';
import { crownedGuild } from './guild';
import { viewerName } from './post';
import { today } from './time';
import { activeBadge, blankUser, loadUser, saveUser, shownStreak } from './user';
import type { UserRec } from './user';

/** What follows the streak in a player's flair on `day`: yesterday's category badge (P1.6) and the crown of last week's cup winner, when they are in that guild (P1.5). The crown is applied here, on the player's next flair write. */
export async function flairExtras(rec: UserRec | null, day: DayKey): Promise<FlairExtras> {
  const badge = activeBadge(rec, day);
  const crown = rec?.guild ? (await crownedGuild(day)) === rec.guild : false;
  return { ...(badge ? { badge } : {}), ...(crown ? { crown } : {}) };
}

/** Writes the flair as the app account. Needs the app to be a moderator with flair rights (unverified until the playtest). */
export async function writeFlair(name: string, streak: number, extras: FlairExtras = {}): Promise<void> {
  await reddit.setUserFlair({ subredditName: context.subredditName, username: name, text: flairText(streak, extras) });
}

/** After a ranked finish: refresh the flair of a player who opted in. Best effort: a refused write never fails the finish. */
export async function refreshFlair(name: string, streak: number, extras: FlairExtras = {}): Promise<void> {
  try {
    await writeFlair(name, streak, extras);
  } catch (e) {
    console.error('flair refresh failed', e);
  }
}

/** `POST /api/flair`: opt in (the flair replaces the player's own here) or out. Nothing is written to Reddit until the player opts in. */
export async function setFlair(on: boolean): Promise<FlairResponse> {
  const uid = context.userId;
  if (!uid) throw new ApiError(401, 'log in to use the flair');
  const name = await viewerName();
  const rec = (await loadUser(uid)) ?? blankUser(name);
  const streak = shownStreak(rec, today());
  const extras = await flairExtras(rec, today());
  const preview = flairText(streak, extras);
  if (on) {
    try {
      await writeFlair(name, streak, extras);
    } catch (e) {
      console.error('flair write failed', e);
      throw new ApiError(503, 'the flair could not be set here');
    }
  } else {
    try {
      await reddit.removeUserFlair(context.subredditName, name);
    } catch (e) {
      console.error('flair removal failed', e); // still record the opt-out: the player asked for it
    }
  }
  await saveUser(uid, { ...rec, name, flairOn: on });
  return { on, preview };
}
