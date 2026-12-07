// The Sunday Grand Build (P2): on a UTC Sunday the daily is not one wrong part but the whole Music Box, put together stage by stage from the seven stages of
// its blueprint (`planStages` at Relaxed: the player places the twelve big parts, the game seats the hardware as it does on a repair day). Pure and
// deterministic, like the rest of the race core: the server, the client and the tests all call these.

import { getBlueprint, planStages } from '../content/blueprints';
import type { MachineBlueprint, StagesPlan } from '../content/blueprints';
import { getPart } from '../content/parts';
import type { Challenge, DayKey, TrayEntry } from '../api';
import type { MachineId } from '../game/content';
import { dayNumber, isDateKey } from '../game/date';
import { runsWell, trial } from './faults';
import type { CheckResult } from './types';

/** The machine every Grand Build is. */
export const GRAND_MACHINE: MachineId = 'music_box';

/** Fixed copy of the Sunday letter, in the town's voice (authored text only, no names of real people, no links). */
export const GRAND_LETTER = {
  sender: 'Mira',
  message:
    "It is Grand Build Sunday, and half of Tockton has come to watch. Grandmother's music box lies in pieces on the bench, every part cleaned and laid out in its place. Build it from the frame to the winding key, one stage at a time, and let us hear it sing.",
} as const;

/** The line the splash and the letter give under the letter: what Sunday asks, in place of a symptom. */
export const GRAND_TASK = 'Build it in seven stages: tap a part, then its glowing socket. Then wind the key and press Run.';

/** What each stage is called on the stage plaque ("Stage 3 of 7: the melody cylinder"), by the blueprint's stage id. */
const STAGE_TITLES: Readonly<Record<string, string>> = {
  frame: 'the frame',
  governor_end: 'the governor end',
  cylinder: 'the melody cylinder',
  drive_end: 'the drive end',
  comb: 'the comb',
  governor: 'the governor',
  power: 'the power unit',
};

/** The name of a stage for the plaque: the table above, or the blueprint's own name in lower case. */
export const stageTitle = (id: string, fallback: string): string => STAGE_TITLES[id] ?? fallback.toLowerCase();

/** True when `day` (a `YYYY-MM-DD` UTC day) is a Sunday: the day the daily is the Grand Build. */
export const isGrandBuildDay = (day: DayKey): boolean => isDateKey(day) && new Date(`${day}T00:00:00.000Z`).getUTCDay() === 0;

const blueprintOf = (machine: MachineId = GRAND_MACHINE): MachineBlueprint => {
  const bp = getBlueprint(machine);
  if (!bp) throw new Error(`race core: no blueprint for ${machine}`);
  return bp;
};

/**
 * The stages of a Grand Build at Relaxed: hardware is the game's (seated with its carrier, so `fixed` from the first frame as on a repair day), and each stage's
 * `byHand` sockets are the big parts the player places. Units are not built on a stand: every stage is built in the case.
 */
export const grandStages = (machine: MachineId = GRAND_MACHINE): StagesPlan => planStages(blueprintOf(machine), 'relaxed', { intricate: true, stand: false });

/** The big sockets of a Grand Build in stage order: what the finish names. */
export const grandSockets = (machine: MachineId = GRAND_MACHINE): string[] => grandStages(machine).stages.flatMap((st) => st.byHand);

/** The machine as a Grand Build starts it: its hardware seated, every big socket empty. */
export function grandStart(machine: MachineId = GRAND_MACHINE): Record<string, string> {
  const bp = blueprintOf(machine);
  return Object.fromEntries(bp.sockets.filter((s) => s.family === 'fastener').map((s) => [s.id, bp.intended[s.id]] as const));
}

/**
 * The Grand Build of `day`: the same for every player. `unlocked` is every big socket and `tray` every big part, in stage order; there is no decoy and no fault.
 * `faultySocket` and `faultyPartId` name the first socket and its own part, only so the fields are filled: nothing reads them on a Grand Build.
 */
export function grandChallenge(day: DayKey, seasonStart: DayKey): Challenge {
  const bp = blueprintOf();
  const unlocked = grandSockets();
  const counts = new Map<string, number>();
  for (const id of unlocked) counts.set(bp.intended[id], (counts.get(bp.intended[id]) ?? 0) + 1);
  const tray: TrayEntry[] = [...counts].map(([partId, quantity]) => ({ partId, quantity }));
  return {
    day,
    seasonDay: dayNumber(day) - dayNumber(seasonStart) + 1,
    machine: GRAND_MACHINE,
    letter: { ...GRAND_LETTER },
    faultySocket: unlocked[0],
    faultyPartId: bp.intended[unlocked[0]],
    unlocked,
    tray,
    symptom: { kind: 'speed_ratio', ratio: 1 },
    grand: { stages: grandStages().stages.length },
  };
}

/** How many stages a finished build completed: a stage is done when each of its big sockets holds the part the blueprint intends there. */
export function grandStagesDone(build: Record<string, string>, machine: MachineId = GRAND_MACHINE): number {
  const bp = blueprintOf(machine);
  return grandStages(machine).stages.filter((st) => st.byHand.every((id) => build[id] === bp.intended[id])).length;
}

/**
 * Does a Grand Build count? The build names exactly the day's big sockets (a stage left out is a machine that is not whole), every part is one the
 * tray holds and the socket takes, and the solver runs the machine well. The server runs it on every Sunday finish.
 */
export function checkGrandBuild(c: Challenge, build: Record<string, string>): CheckResult {
  const bp = getBlueprint(c.machine);
  if (!bp || c.grand === undefined || typeof build !== 'object' || build === null || Array.isArray(build)) return { ok: false, reason: 'socket' };
  const unlocked = new Set(c.unlocked);
  const entries = Object.entries(build);
  if (entries.some(([socket]) => !unlocked.has(socket) || !bp.sockets.some((s) => s.id === socket))) return { ok: false, reason: 'socket' };
  const onHand = new Map<string, number>(c.tray.map((t) => [t.partId, t.quantity]));
  const accepted = (socket: string, partId: string): boolean => bp.sockets.find((s) => s.id === socket)?.acceptedPartIds?.includes(partId) ?? true;
  if (entries.some(([socket, partId]) => typeof partId !== 'string' || !getPart(partId) || !onHand.has(partId) || !accepted(socket, partId))) return { ok: false, reason: 'part' };
  const used = new Map<string, number>();
  for (const [, partId] of entries) used.set(partId, (used.get(partId) ?? 0) + 1);
  for (const [partId, n] of used) if (n > (onHand.get(partId) ?? 0)) return { ok: false, reason: 'quantity' };
  if (c.unlocked.some((id) => build[id] === undefined)) return { ok: false, reason: 'not_running' };
  const solve = trial(bp, { ...grandStart(c.machine), ...build });
  return solve && runsWell(bp, solve) ? { ok: true, solve } : { ok: false, reason: 'not_running' };
}
