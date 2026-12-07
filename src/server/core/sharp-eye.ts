// Sharp Eye (round 4): a signed-in player guesses which of four parts is at fault before opening the box. One guess a day. It is refused once the player has
// started the ranked run or opened the workshop page (its `/api/init` carries the faulty part, so nobody guesses after seeing inside), and the answer leaves the
// server only after that player's ranked finish or once the day has closed. A guess made before opening stays, and still earns the bonus.
// The guess is one hash field per player (`sharp:<day>`), the crowd's tally another hash (`sharpn:<day>`); both keep the 30-day expiry.

import { context, redis } from '@devvit/web/server';
import type { Challenge, DayKey, InitResponse, ScoreCard } from '../../shared/api';
import { sharpEyeOptions } from '../../shared/race/sharp-eye';
import { isToday } from '../../shared/race';
import { sharpEyeBonus } from '../../shared/sharp-eye';
import type { SharpEyeCrowd, SharpEyeResponse, SharpEyeResult } from '../../shared/sharp-eye';
import { ApiError } from './errors';
import { challengeOf } from './challenge';
import { k } from './keys';
import { needUser, resolvePost } from './post';
import { touch } from './store';
import { now, today } from './time';

const guessKey = (d: DayKey): string => `sharp:${d}`; // uid -> the option id the player picked
const tallyKey = (d: DayKey): string => `sharpn:${d}`; // `o:<option id>` -> picks, `n` -> everybody who guessed

/** Whether the player has seen inside: they started the ranked run, or the workshop page's full init was served to them that day. Either shuts the guess. */
async function seenInside(day: DayKey, uid: string): Promise<boolean> {
  return !!(await redis.hGet(k.run(day, uid), 'start')) || !!(await redis.hGet(k.opened(day), uid));
}

/** Called by `GET /api/init` (the workshop page, never the inline card) with the answer it is about to send: from then on today's Sharp Eye guess is shut for this viewer. A past or Gazette post, or a signed-out viewer, shuts nothing. */
export async function sealGuess(init: InitResponse): Promise<void> {
  const uid = context.userId;
  if (!uid || init.postKind !== 'race' || !isToday(init.postDay, now())) return;
  if (await redis.hSetNX(k.opened(init.postDay), uid, String(now()))) await touch(k.opened(init.postDay));
}

/** The init answer for the inline card: today's machine, letter and symptom, without the faulty part, the repair sockets or the tray, so the card never holds the answer. */
export const concealed = (init: InitResponse): InitResponse => ({ ...init, challenge: { ...init.challenge, faultySocket: '', faultyPartId: '', unlocked: [], tray: [] } });

async function crowdOf(day: DayKey, answer: string): Promise<SharpEyeCrowd | undefined> {
  const tally = await redis.hGetAll(tallyKey(day));
  const guesses = Number(tally.n ?? 0);
  return guesses > 0 ? { pct: Math.round((100 * Number(tally[`o:${answer}`] ?? 0)) / guesses), guesses } : undefined;
}

/** `GET /api/sharp-eye`: the viewer's Sharp Eye for the post's day. The faulty part is in the answer only when the viewer has finished a ranked run or the day has closed. */
export async function sharpEyeState(): Promise<SharpEyeResponse> {
  const post = await resolvePost();
  const day = post.day;
  const off: SharpEyeResponse = { day, status: 'off' };
  if (post.kind !== 'race') return off;
  const challenge = await challengeOf(day);
  const options = sharpEyeOptions(challenge);
  if (!options) return off;
  const uid = context.userId;
  const closed = day < today();
  if (!uid && !closed) return off; // a signed-out viewer cannot guess, and has no right to the answer while the day is open
  const [run, guess, opened] = await Promise.all([
    uid ? redis.hMGet(k.run(day, uid), ['start', 'finish', 'card']) : Promise.resolve([null, null, null]),
    uid ? redis.hGet(guessKey(day), uid) : Promise.resolve(undefined),
    uid ? redis.hGet(k.opened(day), uid) : Promise.resolve(undefined),
  ]);
  const [start, finish, card] = run;
  const mine = guess ? { guess } : {};
  if (!closed && !finish) return { day, status: start || opened || guess ? 'locked' : 'open', options, ...mine };
  const answer = challenge.faultySocket;
  const bonus = card ? ((JSON.parse(card) as ScoreCard).sharpEye?.bonus ?? 0) : 0;
  const crowd = closed ? await crowdOf(day, answer) : undefined;
  return { day, status: 'revealed', options, ...mine, reveal: { answer, called: guess === answer, bonus, ...(crowd ? { crowd } : {}) } };
}

/** `POST /api/sharp-eye {pick}`: records the viewer's one guess. 401 signed out, 400 for a pick that is not one of the four, 409 when the day is not open, the run has started, the workshop was opened or a guess was made. */
export async function sharpEyePick(body: unknown): Promise<SharpEyeResponse> {
  const uid = needUser();
  const pick = typeof body === 'object' && body !== null ? (body as { pick?: unknown }).pick : undefined;
  if (typeof pick !== 'string') throw new ApiError(400, 'pick must be one of the four parts');
  const post = await resolvePost();
  if (post.kind !== 'race' || !isToday(post.day, now())) throw new ApiError(409, 'the guessing is closed');
  const options = sharpEyeOptions(await challengeOf(post.day));
  if (!options) throw new ApiError(409, 'there is no Sharp Eye today');
  if (!options.some((o) => o.id === pick)) throw new ApiError(400, 'pick must be one of the four parts');
  if (await seenInside(post.day, uid)) throw new ApiError(409, 'the workshop is open, so the guess is shut');
  if (!(await redis.hSetNX(guessKey(post.day), uid, pick))) throw new ApiError(409, 'you have already made your guess');
  // The run may have started, or the workshop opened, between the check and the write: then that came first and the guess does not count.
  if (await seenInside(post.day, uid)) {
    await redis.hDel(guessKey(post.day), [uid]);
    throw new ApiError(409, 'the workshop is open, so the guess is shut');
  }
  await redis.hIncrBy(tallyKey(post.day), `o:${pick}`, 1);
  await redis.hIncrBy(tallyKey(post.day), 'n', 1);
  await touch(guessKey(post.day), tallyKey(post.day));
  return sharpEyeState();
}

/** What a ranked finish records for a player who guessed: whether they called it and the bonus (capped, once: the finish is claimed once). Nothing for a player who did not guess or a day with no Sharp Eye. */
export async function sharpEyeAtFinish(day: DayKey, uid: string, challenge: Challenge): Promise<SharpEyeResult | undefined> {
  if (!sharpEyeOptions(challenge)) return undefined;
  const guess = await redis.hGet(guessKey(day), uid);
  if (!guess) return undefined;
  const called = guess === challenge.faultySocket;
  return { called, bonus: sharpEyeBonus(called), answer: challenge.faultySocket };
}
