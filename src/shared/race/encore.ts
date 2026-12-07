// Encore: after the day's ranked repair, three more faults on the same machine, back to back on one clock. Pure and deterministic like the rest of the race
// core: the same day gives the same three faults to every player, on the server, on the client and in a test. Each stage is an ordinary `Challenge` (the machine
// with one other wrong part in it, and a tray that holds the fix), so the same `checkBuild` that judges the day's repair judges a stage.

import type { Challenge } from '../api';
import { challengeOnFault } from './challenge';
import { allFaults } from './faults';
import type { Fault } from './faults';
import { fnv1a, mulberry32, shuffled } from './seed';

/** How many repairs an Encore runs. */
export const ENCORE_STAGES = 3;
/** Each Run that did not run true adds this much to the Encore time, milliseconds. */
export const ENCORE_WRONG_RUN_MS = 10_000;
/** Each call on the Helper adds this much: it points at the fix, so an Encore time that used it is dearer. */
export const ENCORE_HELPER_MS = 30_000;
/** The most wrong Runs and Helper calls a request may name (the server clamps to these). */
export const ENCORE_MAX_WRONG = 60;
export const ENCORE_MAX_HELPERS = 20;

/** One stage of an Encore: the fault it puts in the machine and the challenge that fault makes (tray and symptom included). */
export interface EncoreStage {
  readonly fault: Fault;
  readonly challenge: Challenge;
}

const sameFault = (f: Fault, socket: string, partId: string): boolean => f.socket === socket && f.faultyPartId === partId;

/**
 * The three faults of the Encore that follows the day's challenge `base`, in the order they are played, or null when the day has none: a Sunday Grand Build,
 * or a machine with fewer than three other faults. They differ from the day's own fault and from each other, and they sit in three different sockets
 * when the machine has that many (and none in the day's own socket when it can be helped).
 */
export function encoreFaults(base: Challenge): Fault[] | null {
  if (base.grand !== undefined) return null;
  const rest = allFaults().filter((f) => f.machine === base.machine && !sameFault(f, base.faultySocket, base.faultyPartId));
  if (rest.length < ENCORE_STAGES) return null;
  const order = shuffled(rest, mulberry32(fnv1a(`gearfolk-encore|${base.day}|${base.machine}`)));
  const picked: Fault[] = [];
  const sockets = new Set([base.faultySocket]);
  for (const f of order) {
    if (picked.length < ENCORE_STAGES && !sockets.has(f.socket)) {
      picked.push(f);
      sockets.add(f.socket);
    }
  }
  for (const f of order) if (picked.length < ENCORE_STAGES && !picked.includes(f)) picked.push(f);
  return picked;
}

/** The stages of the Encore that follows `base`, or null when the day has none. The stage challenges keep the day, the machine and the season day of `base`. */
export function encorePlan(base: Challenge): EncoreStage[] | null {
  const faults = encoreFaults(base);
  if (!faults) return null;
  const machineFaults = allFaults().filter((f) => f.machine === base.machine);
  return faults.map((fault) => ({ fault, challenge: { ...challengeOnFault(base.day, base.day, fault, machineFaults), seasonDay: base.seasonDay } }));
}

/** The time an Encore is scored at: the elapsed milliseconds plus the penalty for each wrong Run and each Helper call. */
export const encoreTimeMs = (elapsedMs: number, wrongRuns: number, helpers: number): number =>
  Math.max(0, Math.round(elapsedMs)) + Math.max(0, Math.floor(wrongRuns)) * ENCORE_WRONG_RUN_MS + Math.max(0, Math.floor(helpers)) * ENCORE_HELPER_MS;
