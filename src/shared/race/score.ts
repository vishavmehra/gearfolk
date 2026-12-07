// The score of a run (P0): fix 300, speed 250, precision 150, thrift 100, at most 800, plus the day's workshop bonus (conditions.ts). All whole numbers, so the rows add up to the total.

import { getBlueprint } from '../content/blueprints';
import type { ScoreCard } from '../api';
import { checkBuild } from './check';
import { conditionBonus } from './conditions';
import { trial } from './faults';
import type { ScoreInput } from './types';

export const FIX_POINTS = 300;
export const SPEED_POINTS = 250;
export const PRECISION_POINTS = 150;
export const THRIFT_POINTS = 100;
/** Full speed points at or under this time, none at `SLOW_MS`; linear between. */
export const FAST_MS = 45_000;
export const SLOW_MS = 600_000;
/** The swap that fixes the machine and the test runs a careful player makes are free; each one more costs. */
export const FREE_SWAPS = 1;
export const FREE_RUNS = 2;
export const SWAP_COST = 15;
export const RUN_COST = 10;
export const HELPER_COST = 40;

/** How near a speed is to its target: 1 on the target, 0 at (or past) the edge of the tolerance band (`tolerance` is a fraction of the target). */
export function closeness(omega: number, target: number, tolerance: number): number {
  const band = tolerance * Math.abs(target);
  const off = Math.abs(Math.abs(omega) - Math.abs(target));
  return band > 0 ? Math.min(1, Math.max(0, 1 - off / band)) : off === 0 ? 1 : 0;
}

const count = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** Scores a run: fix, speed, precision, thrift and their total. `ranked` and `practice` are left for the caller to set (here: a practice card). */
export function scoreRun(i: ScoreInput): ScoreCard {
  const ms = Number.isFinite(i.ms) ? Math.max(0, Math.round(i.ms)) : SLOW_MS;
  const checked = checkBuild(i.challenge, i.build);
  const fix = checked.ok ? FIX_POINTS : 0;
  const speed = Math.round(SPEED_POINTS * Math.min(1, Math.max(0, (SLOW_MS - ms) / (SLOW_MS - FAST_MS))));

  // Precision: how close each speed target is, 1 on the speed the intended build gives (the target itself, but for a machine whose intended build sits a
  // little off it, so the right fix always earns full marks) and 0 at the edge of the tolerance band; a machine with no speed target gives full marks.
  let precision = 0;
  const bp = getBlueprint(i.challenge.machine);
  if (checked.ok && bp) {
    const targets = Object.entries(bp.targets.angularVelocity ?? {});
    const intended = trial(bp, bp.intended)?.angularVelocity ?? {};
    const close = targets.map(([node, target]) => closeness(checked.solve.angularVelocity[node] ?? 0, intended[node] ?? target, bp.targets.tolerance?.[node] ?? 0));
    precision = Math.round(PRECISION_POINTS * (close.length === 0 ? 1 : close.reduce((a, b) => a + b, 0) / close.length));
  }

  const thrift = Math.max(
    0,
    THRIFT_POINTS - SWAP_COST * Math.max(0, count(i.swaps) - FREE_SWAPS) - RUN_COST * Math.max(0, count(i.runs) - FREE_RUNS) - (i.helper ? HELPER_COST : 0)
  );
  const workshop = conditionBonus(i.challenge.condition); // the day's workshop condition pays a small fixed bonus, on a practice of that day too
  return { fix, speed, precision, thrift, total: fix + speed + precision + thrift + workshop, ms, ranked: false, practice: true, ...(workshop > 0 ? { workshop } : {}) };
}
