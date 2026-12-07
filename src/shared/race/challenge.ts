// The daily challenge: which machine, which fault, which tray, which letter. A pure function of the UTC day: same day, same challenge, on the
// server, on the client and in a test. Machines take turns in a seeded shuffle of every `n` days, so a season shows each of them in turn and
// never the same one two days running; a machine's faults take turns the same way.

import { getBlueprint } from '../content/blueprints';
import { getPart } from '../content/parts';
import { DEFAULT_TOWN } from '../content/towns';
import type { TownId } from '../content/towns';
import type { Challenge, DayKey } from '../api';
import { MACHINE_IDS } from '../game/content';
import type { MachineId } from '../game/content';
import { dayNumber } from '../game/date';
import { conditionFor, rulesOf } from './conditions';
import type { ConditionId } from './conditions';
import { allFaults, partPools, socketsOf } from './faults';
import type { Fault } from './faults';
import { toneOf } from './faults';
import { letterFor } from './letters';
import { fnv1a, mulberry32, shuffled } from './seed';

const DAY_MS = 86_400_000;
const WEEKDAY_DECOYS = 2;
const WEEKEND_DECOYS = 4;

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** The order the `n` machines take in one cycle. */
const orderOf = (cycle: number, n: number): number[] =>
  shuffled(Array.from({ length: n }, (_, i) => i), mulberry32(fnv1a(`gearfolk-order|${n}|${cycle}`)));

/**
 * `orderOf`, with the first slot moved off the machine that closed the cycle before (so no machine runs on two days running). Two machines (a town with a pair)
 * simply take turns: swapping the first two slots would move the last one too, so the guard below only holds from three machines up.
 */
function cycleOrder(cycle: number, n: number): number[] {
  if (n === 2) return [0, 1];
  const order = orderOf(cycle, n);
  if (n > 2 && order[0] === orderOf(cycle - 1, n)[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

/** Which town a machine belongs to: its blueprint's `town`, Tockton when it says nothing. */
export const townOfMachine = (m: MachineId): TownId => getBlueprint(m)?.town ?? DEFAULT_TOWN;

/** How a day picks its town: the hosting town (default Tockton), and where a machine's town is read (default: its blueprint; a test passes its own). */
export interface PoolOptions {
  readonly town?: TownId;
  readonly townOf?: (machine: MachineId) => TownId;
}

/**
 * The machines a hosting town's days are drawn from: those of that town. A town with no machine yet (Saltwind before its machines ship) falls back to
 * Tockton's, so a day always has a machine. Tockton's own pool never holds another town's machine, so adding a town does not move a Tockton day.
 */
export function townPool(machines: readonly MachineId[], { town = DEFAULT_TOWN, townOf = townOfMachine }: PoolOptions = {}): MachineId[] {
  const own = machines.filter((m) => townOf(m) === town);
  return own.length > 0 ? own : machines.filter((m) => townOf(m) === DEFAULT_TOWN);
}

/**
 * The challenge for `day`, drawn from `faults`. `challengeFor` passes the whole game; a test can pass a fixed list to pin a season.
 * `pool` says which town hosts the day (default Tockton). Throws a `RangeError` for a day or a season start that is not a real `YYYY-MM-DD`,
 * and an `Error` when `faults` is empty.
 */
export function challengeFrom(day: DayKey, seasonStart: DayKey, faults: readonly Fault[], pool: PoolOptions = {}): Challenge {
  const dn = dayNumber(day);
  dayNumber(seasonStart); // a season start that is not a real date throws here, as before
  const machines = townPool(MACHINE_IDS.filter((m) => faults.some((f) => f.machine === m)), pool);
  if (machines.length === 0) throw new Error('race core: no machine has a fault to repair');
  const cycle = Math.floor(dn / machines.length);
  const machine = machines[cycleOrder(cycle, machines.length)[dn - cycle * machines.length]];
  const mine = faults.filter((f) => f.machine === machine);
  return challengeOnFault(day, seasonStart, mine[mod(cycle + fnv1a(machine), mine.length)], mine);
}

/**
 * The challenge a given `fault` makes on `day`: its tray, its letter and its unlocked sockets (those of `machineFaults`, every fault of its machine).
 * `challengeFrom` picks the fault by the day; Saturday's Saboteur design picks it by hand (`saboteur`: only the workshop conditions that leave that design as proven). Same inputs, same challenge.
 */
export function challengeOnFault(day: DayKey, seasonStart: DayKey, fault: Fault, machineFaults: readonly Fault[], { saboteur = false }: { saboteur?: boolean } = {}): Challenge {
  const dn = dayNumber(day);
  const seasonDay = dn - dayNumber(seasonStart) + 1;
  const machine = fault.machine;
  const bp = getBlueprint(machine);
  if (!bp) throw new Error(`race core: no blueprint for ${machine}`);
  const unlocked = socketsOf(bp, machineFaults);

  // The tray: the fix, every honest alternative, and decoys. A weekend holds more decoys, and the ones that nearly fix it come first.
  const weekend = [0, 6].includes(new Date(dn * DAY_MS).getUTCDay());
  const rng = mulberry32(fnv1a(`gearfolk-tray|${day}|${machine}|${fault.socket}|${fault.faultyPartId}`));
  const pools = partPools(bp, fault, unlocked);
  const fitting = shuffled(pools.fitting, rng);
  if (weekend) fitting.sort((a, b) => (a.off === b.off ? 0 : a.off < b.off ? -1 : 1));
  const own = (fault.decoys ?? []).filter((d) => getPart(d)?.grab.enabled === true && d !== bp.intended[fault.socket] && d !== fault.faultyPartId && !pools.inBand.includes(d));
  const spare = [...new Set([...own, ...fitting.map((f) => f.partId), ...shuffled(pools.other, rng), ...shuffled(pools.spare, rng)])];
  const base = weekend ? WEEKEND_DECOYS : WEEKDAY_DECOYS;
  // The workshop condition (conditions.ts), a pure function of the day. A condition the day cannot honour is not picked: a machine with no key to wind has no stiff
  // key, and a tray with no spare part to add has no crowded tray. A crowded tray adds decoys from the same ordered list (never an in-band part: those are in already).
  const exclude: ConditionId[] = [...(bp.sockets.some((s) => s.family === 'winding_key') ? [] : ['stiff_key' as const]), ...(spare.length >= base + rulesOf('crowded_tray').extraDecoys ? [] : ['crowded_tray' as const])];
  const condition = conditionFor(day, { saboteur, exclude });
  const decoys = spare.slice(0, base + rulesOf(condition).extraDecoys);
  const tray = shuffled([bp.intended[fault.socket], ...pools.inBand, ...decoys], rng).map((partId) => ({ partId, quantity: 1 }));

  return {
    day,
    seasonDay,
    machine,
    letter: letterFor(machine, toneOf(fault.symptom), mulberry32(fnv1a(`gearfolk-letter|${day}`))),
    faultySocket: fault.socket,
    faultyPartId: fault.faultyPartId,
    unlocked,
    tray,
    symptom: { ...fault.symptom },
    ...(condition ? { condition } : {}),
  };
}

/** The challenge for a UTC day. `seasonStart` is the day the season began (it sets `seasonDay`); `town` is the hosting town (default Tockton). Same inputs, same challenge, always. */
export const challengeFor = (day: DayKey, seasonStart: DayKey, town: TownId = DEFAULT_TOWN): Challenge => challengeFrom(day, seasonStart, allFaults(), { town });

/** The machine as the player first sees it: the correct build with the faulty part in its socket. Every socket, hardware included. */
export function startAssembly(c: Challenge): Record<string, string> {
  const bp = getBlueprint(c.machine);
  if (!bp) throw new Error(`race core: no blueprint for ${c.machine}`);
  return { ...bp.intended, [c.faultySocket]: c.faultyPartId };
}
