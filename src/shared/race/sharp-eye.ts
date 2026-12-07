// The four chips of Sharp Eye: the faulty part's socket and three decoys from the same machine, in an order fixed by the day. Pure, so the server, the
// e2e fixture and the tests all get the same four. The faulty one is not marked in the result; only the server knows which it is (`challenge.faultySocket`).

import { getBlueprint } from '../content/blueprints';
import type { PartFamily } from '../content/parts/types';
import type { Challenge } from '../api';
import { SHARP_EYE_OPTIONS } from '../sharp-eye';
import type { SharpEyeOption } from '../sharp-eye';
import { fnv1a, mulberry32, shuffled } from './seed';

/** The parts of the drive train: the ones a "too fast", "too slow" or "stops soon" fault could plausibly be blamed on. Housings, hardware and figures are not. */
const DRIVE_TRAIN: ReadonlySet<PartFamily> = new Set<PartFamily>([
  'spur_gear', 'bevel_gear', 'spring', 'shaft', 'governor', 'escapement', 'pendulum', 'cam', 'ratchet', 'pawl', 'flywheel', 'pulley', 'belt', 'crank',
]);

/**
 * The day's four options, or null when there is no Sharp Eye (a Sunday Grand Build has no one faulty part, and a machine too small to offer three decoys).
 * Decoys come first from the machine's other repair sockets (where a fault could have been), then from its other drive-train sockets, each group
 * shuffled by the day's seed; the four are then shuffled together, so the answer sits anywhere.
 */
export function sharpEyeOptions(c: Challenge): SharpEyeOption[] | null {
  if (c.grand) return null;
  const bp = getBlueprint(c.machine);
  const rng = mulberry32(fnv1a(`gearfolk-sharp-eye|${c.day}|${c.machine}|${c.faultySocket}`));
  const familyOf = (id: string): SharpEyeOption['family'] => bp?.sockets.find((s) => s.id === id)?.family ?? 'part';
  const repair = c.unlocked.filter((id) => id !== c.faultySocket);
  const drive = (bp?.sockets ?? []).filter((s) => DRIVE_TRAIN.has(s.family) && s.id !== c.faultySocket && !repair.includes(s.id)).map((s) => s.id);
  const decoys = [...shuffled(repair, rng), ...shuffled(drive, rng)].slice(0, SHARP_EYE_OPTIONS - 1);
  if (decoys.length < SHARP_EYE_OPTIONS - 1) return null;
  return shuffled([c.faultySocket, ...decoys], rng).map((id) => ({ id, family: familyOf(id) }));
}
