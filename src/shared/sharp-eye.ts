// Sharp Eye (round 4): before opening the box a signed-in player may guess which of four parts of today's machine is at fault. One guess a day, made by tap.
// Types and constants only (the splash imports this file, so it pulls in no content): the options are picked by `shared/race/sharp-eye.ts`.

import type { DayKey } from './api';
import type { PartFamily } from './content/parts/types';

/** What a correct call adds to the total at the ranked finish. */
export const SHARP_EYE_BONUS = 40;
/** The most the line can ever add: the card shows "of 50" and nothing above it is ever written. */
export const SHARP_EYE_CAP = 50;
/** The parts on offer: the faulty one and three decoys. */
export const SHARP_EYE_OPTIONS = 4;

/** Bonus points for a call: nothing for a miss, never above the cap. */
export const sharpEyeBonus = (called: boolean): number => (called ? Math.min(SHARP_EYE_BONUS, SHARP_EYE_CAP) : 0);

/** One of the four chips. `id` is the socket the part sits in; the faulty one is not marked. `family` picks the glyph. */
export interface SharpEyeOption {
  id: string;
  family: PartFamily | 'part';
}

/**
 * `off`: no Sharp Eye for this viewer or day (signed out on a live day, a Grand Build Sunday, a Gazette post).
 * `open`: the viewer may guess. `locked`: they have guessed or started the ranked run. `revealed`: they have finished, or the day has closed.
 */
export type SharpEyeStatus = 'off' | 'open' | 'locked' | 'revealed';

/** After the day closes: how many of the day's guessers picked the faulty part. */
export interface SharpEyeCrowd {
  /** 0 to 100. */
  pct: number;
  /** Everybody who guessed that day. */
  guesses: number;
}

/** The answer, sent only once the viewer's ranked run is finished or the day has closed. */
export interface SharpEyeReveal {
  /** The faulty part's socket. */
  answer: string;
  /** True when the viewer guessed it. */
  called: boolean;
  /** Points the call earned in the viewer's ranked run (0 on a miss, without a guess or without a ranked run). */
  bonus: number;
  /** After the day closes only. */
  crowd?: SharpEyeCrowd;
}

/** GET /api/sharp-eye, and the answer to a pick. The faulty part is in `reveal` and nowhere else. */
export interface SharpEyeResponse {
  day: DayKey;
  status: SharpEyeStatus;
  /** The four chips, in the day's fixed order; absent when `off`. */
  options?: SharpEyeOption[];
  /** The viewer's guess (an option id), once made. */
  guess?: string;
  reveal?: SharpEyeReveal;
}

/** POST /api/sharp-eye: the option id the viewer taps. */
export interface SharpEyeRequest {
  pick: string;
}

/** What a ranked finish records on the score card for a player who guessed. */
export interface SharpEyeResult {
  called: boolean;
  /** Points added to the card's total. */
  bonus: number;
  /** The faulty part's socket. */
  answer: string;
}
