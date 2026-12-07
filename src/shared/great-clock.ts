// The Great Clock (Round 4, lane GC): a weekly goal the whole subreddit winds together. Every ranked finish, once per player per day, is one turn.
// Three milestones a week dress the town for the rest of the week: bunting, lanterns, fireworks. Pure data and copy, shared by the server and the pages.

/** How many of the three goals have been reached. */
export type Milestone = 0 | 1 | 2 | 3;

/** The turns that reach each milestone, ascending. */
export type Goals = readonly [number, number, number];

/** What dresses the town at each milestone (the first is the one reached first). */
export const DRESSING_NAMES = ['bunting', 'lanterns', 'fireworks'] as const;

/**
 * The goals of a subreddit that has no history yet, and of one that wound 75 turns last week (about eleven finishers a day).
 * One turn is one player's ranked finish on one day, so a week of N daily players is at most 7N turns. 25 is a good Monday and Tuesday,
 * 75 needs the whole week going well, 150 is the stretch that takes twice that.
 */
export const DEFAULT_GOALS: Goals = [25, 75, 150];

const round5 = (n: number): number => Math.max(5, Math.round(n / 5) * 5);

/**
 * The goals of a week from the turns the town made last week (`stats:{day}.racers` summed over the week before). A 3-player town and a
 * 3000-player one then both have something to reach: the middle goal is what last week made (at least 15, so a quiet town still has a
 * finish line), the first a third of it and the third twice it. Last week 75 gives exactly `DEFAULT_GOALS`; no history gives them too.
 */
export function goalsFor(lastWeekTurns: number): Goals {
  if (!(lastWeekTurns > 0)) return DEFAULT_GOALS;
  const mid = Math.max(15, round5(lastWeekTurns));
  return [round5(mid / 3), mid, mid * 2];
}

/** The Great Clock as the server serves it (`InitResponse`, `TownResponse`, `ScoreCard`, `GazetteData` and the realtime nudge carry one). */
export interface GreatClock {
  /** The ISO week, `YYYY-Www`: the counter starts again at 0 each Monday. */
  week: string;
  /** Turns wound so far this week. */
  turns: number;
  /** The goals of this week. */
  goals: Goals;
  /** How many goals `turns` has reached: 0 to 3. */
  milestone: Milestone;
}

/** The realtime nudge: sent once as each milestone is reached, on the day's race channel. */
export interface ClockMessage {
  type: 'clock';
  clock: GreatClock;
}

export const milestoneOf = (turns: number, goals: Goals): Milestone => (turns >= goals[2] ? 3 : turns >= goals[1] ? 2 : turns >= goals[0] ? 1 : 0);

/** The goal the clock is winding towards, or null once all three are reached. */
export const nextGoal = (c: Pick<GreatClock, 'goals' | 'milestone'>): number | null => (c.goals as readonly number[])[c.milestone] ?? null;

/** A Great Clock from untrusted JSON (the realtime nudge), or null. The milestone is recomputed, never believed. */
export function asGreatClock(v: unknown): GreatClock | null {
  if (typeof v !== 'object' || v === null) return null;
  const c = v as Partial<GreatClock>;
  const g = c.goals;
  if (typeof c.week !== 'string' || !/^\d{4}-W\d{2}$/.test(c.week)) return null;
  if (typeof c.turns !== 'number' || !Number.isFinite(c.turns) || c.turns < 0) return null;
  if (!Array.isArray(g) || g.length !== 3 || !g.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return null;
  if (!(g[0] < g[1] && g[1] < g[2])) return null;
  const goals: Goals = [g[0], g[1], g[2]];
  const turns = Math.floor(c.turns);
  return { week: c.week, turns, goals, milestone: milestoneOf(turns, goals) };
}

/** The `ClockMessage` in a realtime message, or null for any other message. */
export function clockFromMessage(msg: unknown): GreatClock | null {
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Partial<ClockMessage>;
  return m.type === 'clock' ? asGreatClock(m.clock) : null;
}

// ---- Copy ----------------------------------------------------------------------------------------------------------------------

const turnsWord = (n: number): string => (n === 1 ? '1 turn' : `${n} turns`);

/** The splash gauge's line: "Great Clock: 61 of 75 turns this week". Once all three goals are reached it says so (short, so it fits one line of the inline card). */
export function gaugeLine(c: GreatClock): string {
  const next = nextGoal(c);
  return next === null ? `Great Clock: ${turnsWord(c.turns)}. The festival is lit.` : `Great Clock: ${c.turns} of ${next} turns this week`;
}

/** How full the gauge is, 0 to 1: the turns towards the next goal (the "61 of 75" of the line), full once every goal is reached. */
export function gaugeFill(c: GreatClock): number {
  const next = nextGoal(c);
  return next === null ? 1 : Math.min(1, Math.max(0, c.turns / next));
}

/** The score card's line after a ranked finish: "You wound the Great Clock: 62 of 75". */
export function woundLine(c: GreatClock): string {
  const next = nextGoal(c);
  return next === null ? `You wound the Great Clock: turn ${c.turns}. The festival is on.` : `You wound the Great Clock: ${c.turns} of ${next}`;
}

/** What the town wears at a milestone, in words: for the Gazette and the aria labels. */
export function dressingLine(milestone: Milestone): string {
  if (milestone === 0) return 'The town waits for its bunting.';
  if (milestone === 1) return 'Bunting hangs across the square.';
  if (milestone === 2) return 'Bunting hangs across the square and lanterns line the streets.';
  return 'Bunting, lanterns and fireworks dress the town.';
}

/** The Gazette's line about the Great Clock of the day's week. */
export function gazetteLine(c: GreatClock): string {
  const next = nextGoal(c);
  const stood = next === null ? `The Great Clock reached ${turnsWord(c.turns)} this week.` : `The Great Clock stood at ${c.turns} of ${next} turns this week.`;
  return `${stood} ${dressingLine(c.milestone)}`;
}
