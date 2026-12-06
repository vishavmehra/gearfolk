// The race core (contract C-RACE): the pure functions the server and the client share. Everything here is deterministic and
// has no DOM, no clock and no randomness other than the seeded generator. The race-core lane replaces the stubs.

import type { Challenge, DayKey, ScoreCard } from '../api';
import type { CheckResult, ScoreInput } from './types';

export type { CheckResult, ScoreInput } from './types';

const NOT_IMPLEMENTED = 'race core: not implemented';

/** The challenge for a UTC day. `seasonStart` is the day the season began (it sets `seasonDay`). Same inputs, same challenge, always. */
export function challengeFor(_day: DayKey, _seasonStart: DayKey): Challenge {
  throw new Error(NOT_IMPLEMENTED);
}

/** Validates a build against the challenge (unlocked sockets, tray parts and quantities, known ids) and runs the solver on it. */
export function checkBuild(
  _c: Challenge,
  _build: Record<string, string>
): CheckResult {
  throw new Error(NOT_IMPLEMENTED);
}

/** Scores a run: fix, speed, precision, thrift and their total. `ranked` and `practice` are left for the caller to set. */
export function scoreRun(_i: ScoreInput): ScoreCard {
  throw new Error(NOT_IMPLEMENTED);
}

const pairs = (m: Record<string, string>): string =>
  Object.keys(m)
    .sort()
    .map((k) => `${k}=${m[k]}`)
    .join(';');

/** A stable string for a build, sorted by socket so the order of keys never matters: `"socket=part;..."`, plus `|` and the decor pairs when given. */
export function fingerprint(
  build: Record<string, string>,
  decor?: Record<string, string>
): string {
  return decor && Object.keys(decor).length > 0
    ? `${pairs(build)}|${pairs(decor)}`
    : pairs(build);
}

/** True when `nowMs` falls on the UTC day `day`. */
export function isToday(day: DayKey, nowMs: number): boolean {
  return (
    Number.isFinite(nowMs) && new Date(nowMs).toISOString().slice(0, 10) === day
  );
}
