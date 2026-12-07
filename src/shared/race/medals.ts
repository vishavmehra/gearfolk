// Medals, par times and the Clean Repair bonus (round 4, lane MD). Pure and deterministic like the rest of the race core: the server, the client, the
// panels and the tests all call these, and lane BG reads `medalFor` / `isCleanRepair` to award the `medal-gold` and `clean-repair` badges.
//
// PAR. Every day has one par time, a function of its challenge only (no clock, no randomness, no day of the week beyond what the tray already holds):
//
//   repair day   par = round5s( 35 s + 4 s per tray part beyond the fix + 3 s per repair socket beyond the faulty one + 0.25 s per visible part socket )
//   Grand Build  par = round5s( 8 s per stage + 10 s per big part + 15 s to wind, Run and finish )
//
// The terms are the work a quick, careful player does: the 35 s base is the hands (pull the part, pick a tray part, seat it, wind, Run, Finish: about 13 s) plus
// reading the letter and the machine; each other tray part is weighed against the symptom; each other repair socket is a place the fault might also be; a bigger
// machine shows more to look at. The weekend's two extra decoys therefore add 8 s, as they should. A repair par never falls below `FAST_MS` (45 s, the time the
// Speed row calls full marks) and the Grand par is above `GRAND_FAST_MS`, so Gold is never stricter than a perfect Speed row. Over 400 days the repair par runs
// 0:45 to 1:10 and the Grand Build's is 3:10. These are modelled times, not measured ones: a playtest should tune the constants below (the knob is here, nothing else changes).
//
// MEDALS. Gold at or under par, Silver within 1.5 times par, Bronze for any finish.
//
// CLEAN REPAIR. No X-ray, no Helper and no wrong Run earn `CLEAN_BONUS` points and a seal. The game has no "wrong Run" count of its own: a repair ends on the Run that
// came out true and the machine leaves the bench, so every Run but the last was wrong and the wrong Runs of a finish are its `runs` less one.

import { getBlueprint } from '../content/blueprints';
import type { Challenge, Command, Medal, ScoreCard } from '../api';
import { GRAND_FAST_MS } from './p1';
import { FAST_MS } from './score';

export type { Medal } from '../api';

// ---- Par -------------------------------------------------------------------------------------------------------------------

export const PAR_BASE_MS = 35_000;
export const PAR_PER_ALTERNATIVE_MS = 4_000;
export const PAR_PER_SOCKET_MS = 3_000;
export const PAR_PER_LOOK_MS = 250;
export const PAR_GRAND_STAGE_MS = 8_000;
export const PAR_GRAND_PART_MS = 10_000;
export const PAR_GRAND_END_MS = 15_000;
/** Pars are whole multiples of this, so "Par 1:05" reads like a number somebody chose. */
export const PAR_STEP_MS = 5_000;

const roundStep = (ms: number): number => Math.round(ms / PAR_STEP_MS) * PAR_STEP_MS;
const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** The par time of a challenge in milliseconds: see the formula at the top of this file. Same challenge, same par. */
export function parFor(c: Challenge): number {
  if (c.grand) return Math.max(GRAND_FAST_MS, roundStep(PAR_GRAND_STAGE_MS * whole(c.grand.stages) + PAR_GRAND_PART_MS * c.unlocked.length + PAR_GRAND_END_MS));
  const onHand = c.tray.reduce((n, t) => n + whole(t.quantity), 0);
  const alternatives = Math.max(0, onHand - 1);
  const rivals = Math.max(0, c.unlocked.length - 1);
  const looks = getBlueprint(c.machine)?.sockets.filter((s) => s.node !== undefined).length ?? 0;
  return Math.max(FAST_MS, roundStep(PAR_BASE_MS + PAR_PER_ALTERNATIVE_MS * alternatives + PAR_PER_SOCKET_MS * rivals + PAR_PER_LOOK_MS * looks));
}

// ---- Medals ----------------------------------------------------------------------------------------------------------------

/** Silver is within this many times par. */
export const SILVER_FACTOR = 1.5;

/** The slowest time that still earns Silver. */
export const silverLimit = (par: number): number => Math.round(par * SILVER_FACTOR);

/** The medal for finishing in `ms` against `par`: Gold at or under par, Silver within 1.5 times par, Bronze otherwise (and for a time or a par that is not a number). */
export function medalFor(ms: number, par: number): Medal {
  if (!Number.isFinite(ms) || !Number.isFinite(par)) return 'bronze';
  if (ms <= par) return 'gold';
  return ms <= silverLimit(par) ? 'silver' : 'bronze';
}

// ---- Clean Repair ----------------------------------------------------------------------------------------------------------

/** The bonus a Clean Repair earns, in points. The server computes it; a client never sends one, so this is also its cap. */
export const CLEAN_BONUS = 50;

/**
 * Two presses of Run this close are one (the touch layer and the flow UI can both report the same tap). The client's counter and the server's reading of the
 * recorded actions use the same figure, so they count the same Runs.
 */
export const RUN_DEDUPE_MS = 250;

/** What a Clean Repair is judged on. */
export interface CleanStats {
  /** Times the X-ray lens was switched on. */
  xrays: number;
  /** Runs that did not end the repair. */
  wrongRuns: number;
  /** True when the Helper was used. */
  helper: boolean;
}

/** The Runs of a finish that came out wrong: all but the last (the one that came out true). */
export const wrongRunsOf = (runs: number): number => Math.max(0, whole(runs) - 1);

/** True for a finish with no X-ray, no Helper and no wrong Run. Anything that is not a clean zero (a negative, a NaN, a missing figure) is not clean. */
export const isCleanRepair = (s: CleanStats): boolean => s.xrays === 0 && s.wrongRuns === 0 && s.helper === false;

/** What the recorded actions show: the lens switched on, the Helper asked, and the Runs pressed (Runs closer than `RUN_DEDUPE_MS` count once). A list cut short only ever shows less. */
export function evidenceOf(actions: readonly Command[] | undefined): { xrays: number; helper: boolean; runs: number } {
  let xrays = 0;
  let helper = false;
  let runs = 0;
  let lastRun = -Infinity;
  for (const a of actions ?? []) {
    if (a.kind === 'xray' && a.on) xrays++;
    else if (a.kind === 'helper') helper = true;
    else if (a.kind === 'run' && a.t - lastRun >= RUN_DEDUPE_MS) {
      runs++;
      lastRun = a.t;
    }
  }
  return { xrays, helper, runs };
}

/**
 * The Clean Repair facts of a finish: what the player reports, and the worse of that and what the recorded `actions` show (a player cannot report their way past
 * a lens or a Helper press that the record holds). Undefined when no X-ray count was reported at all: no report, no bonus.
 */
export function cleanStatsFrom(claim: { xrays?: number; runs: number; helper: boolean }, actions?: readonly Command[]): CleanStats | undefined {
  if (claim.xrays === undefined) return undefined;
  const seen = evidenceOf(actions);
  return { xrays: Math.max(whole(claim.xrays), seen.xrays), wrongRuns: wrongRunsOf(Math.max(whole(claim.runs), seen.runs)), helper: claim.helper || seen.helper };
}

// ---- The card ---------------------------------------------------------------------------------------------------------------

/**
 * Lays the medal, the par and (for a Clean Repair) the bonus over a score card: `par` and `medal` from the card's own `ms`, and `clean` with the bonus added to
 * `total`. `clean` is the facts of the run, or undefined when there are none to judge (the card then earns a medal and no bonus).
 */
export function withMedal(card: ScoreCard, challenge: Challenge, clean?: CleanStats): ScoreCard {
  const par = parFor(challenge);
  const bonus = clean !== undefined && isCleanRepair(clean) ? CLEAN_BONUS : 0;
  return { ...card, total: card.total + bonus, par, medal: medalFor(card.ms, par), ...(bonus > 0 ? { clean: bonus } : {}) };
}
