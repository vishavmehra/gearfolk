import { context, reddit } from '@devvit/web/server';
import type { FlairResponse } from '../../shared/api';
import { flairText } from '../../shared/flair';
import { ApiError } from './errors';
import { today } from './time';
import { blankUser, loadUser, saveUser, shownStreak } from './user';
import { viewerName } from './post';

/** Writes the flair as the app account. Needs the app to be a moderator with flair rights (unverified until the playtest). */
export async function writeFlair(name: string, streak: number): Promise<void> {
  await reddit.setUserFlair({ subredditName: context.subredditName, username: name, text: flairText(streak) });
}

/** After a ranked finish: refresh the flair of a player who opted in. Best effort: a refused write never fails the finish. */
export async function refreshFlair(name: string, streak: number): Promise<void> {
  try {
    await writeFlair(name, streak);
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
  const preview = flairText(shownStreak(rec, today()));
  if (on) {
    try {
      await writeFlair(name, shownStreak(rec, today()));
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
