// Shared fixtures for the race-client tests: a Challenge for each repair, and an InitResponse around it.
import type { Challenge, InitResponse } from '../../src/shared/api';
import { repairStart } from '../../src/shared/content/blueprints';
import { REPAIR_IDS, REPAIRS } from '../../src/shared/game/content';
import type { RepairId } from '../../src/shared/game/content';

export const TODAY = '2026-12-08';

/** The challenge the generator would make for `id`: the faulty part in its socket, the fix and the faulty part itself (a decoy) in the tray. */
export function challengeOf(id: RepairId): Challenge {
  const repair = REPAIRS[id];
  const start = repairStart(repair);
  if (!start) throw new Error(`no start for ${id}`);
  return {
    day: TODAY,
    seasonDay: 1,
    machine: repair.blueprintId,
    letter: { sender: 'Mr Alder', message: 'It will not run.' },
    faultySocket: start.faultySocket,
    faultyPartId: repair.faultyPartId,
    unlocked: [...start.unlocked],
    tray: [
      { partId: repair.correctPartId, quantity: 1 },
      { partId: repair.faultyPartId, quantity: 1 },
    ],
    symptom: repair.symptom,
  };
}

export const ALL_REPAIRS: readonly RepairId[] = REPAIR_IDS;

export function initOf(challenge: Challenge, over: Partial<InitResponse> = {}): InitResponse {
  return {
    today: challenge.day,
    postDay: challenge.day,
    postKind: 'race',
    challenge,
    user: { name: 'tester', rankedDone: false, streak: 0, best: 0, flairOn: false },
    live: { racers: 0, bestMs: null },
    board: [],
    ...over,
  };
}
