import { getBlueprint, solveAssembly } from '../../../src/shared/content/blueprints';
import type { Challenge } from '../../../src/shared/api';
import { challengeFor } from '../../../src/shared/race';

/** The first day of the test season. */
export const SEASON_START = '2026-12-01';

/** The UTC day `i` days after the season start. */
export const dayAt = (i: number): string => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);

/** The first challenge of the live season that breaks `socket` of `machine`: the real thing (all of the machine's repair sockets unlocked), found by day. */
export function pinned(machine: string, socket: string): Challenge {
  for (let i = 0; i < 400; i++) {
    const c = challengeFor(dayAt(i), SEASON_START);
    if (c.machine === machine && c.faultySocket === socket) return c;
  }
  throw new Error(`no day breaks ${machine}.${socket}`);
}

/** The blueprint of a challenge's machine. */
export function blueprintOf(c: Challenge) {
  const bp = getBlueprint(c.machine);
  if (!bp) throw new Error(`no blueprint for ${c.machine}`);
  return bp;
}

/** Raw solver verdict of a build laid over the start state, with no validation: for asserting what the generator promises. */
export function rawSolve(c: Challenge, build: Record<string, string>) {
  const outcome = solveAssembly(blueprintOf(c), { ...blueprintOf(c).intended, [c.faultySocket]: c.faultyPartId, ...build });
  if (!outcome.ok) throw new Error(`solver refused: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}
