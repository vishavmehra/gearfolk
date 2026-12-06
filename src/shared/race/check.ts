// Does a build count? The server runs this on every finish and the client on every test run, so both reach the same verdict.
//
// `build` names the sockets the player changed or kept among `challenge.unlocked`; a socket it leaves out stays as it was at the start
// (`startAssembly`). The parts on hand are the tray plus whatever sat in the unlocked sockets at the start, since a part pulled out may go back.

import { getBlueprint } from '../content/blueprints';
import { getPart } from '../content/parts';
import type { BuildRejection, Challenge } from '../api';
import { runsWell, trial } from './faults';
import { startAssembly } from './challenge';
import type { CheckResult } from './types';

const reject = (reason: BuildRejection): CheckResult => ({ ok: false, reason });

/** Validates a build against the challenge (unlocked sockets, tray parts and quantities, known ids) and runs the solver on it. */
export function checkBuild(c: Challenge, build: Record<string, string>): CheckResult {
  const bp = getBlueprint(c.machine);
  if (!bp || typeof build !== 'object' || build === null || Array.isArray(build)) return reject('socket');
  const unlocked = new Set(c.unlocked);
  const entries = Object.entries(build);
  if (entries.some(([socket]) => !unlocked.has(socket) || !bp.sockets.some((s) => s.id === socket))) return reject('socket');

  const start = startAssembly(c);
  const onHand = new Map<string, number>(c.tray.map((t) => [t.partId, t.quantity]));
  for (const s of c.unlocked) onHand.set(start[s], (onHand.get(start[s]) ?? 0) + 1);
  const accepted = (socket: string, partId: string): boolean => bp.sockets.find((s) => s.id === socket)?.acceptedPartIds?.includes(partId) ?? true;
  if (entries.some(([socket, partId]) => typeof partId !== 'string' || !getPart(partId) || !onHand.has(partId) || !accepted(socket, partId))) return reject('part');

  const assembly = { ...start, ...build };
  const used = new Map<string, number>();
  for (const s of c.unlocked) used.set(assembly[s], (used.get(assembly[s]) ?? 0) + 1);
  for (const [partId, n] of used) if (n > (onHand.get(partId) ?? 0)) return reject('quantity');

  const solve = trial(bp, assembly);
  return solve && runsWell(bp, solve) ? { ok: true, solve } : reject('not_running');
}
