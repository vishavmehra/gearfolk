// What can go wrong, read from the game's content so that a machine that gains a reachable gear or spring is picked up with no code change.
//
// A fault is a (machine, socket, wrong part) that the solver itself calls broken: `runs_wrong`, or a run shorter than the minimum. The
// repair sockets of a machine are the sockets its authored repairs (`faultPool` in pool.ts) put a faulty part in: someone checked a hand
// can fix them. A machine with no authored repair gets them from its blueprint: every gear or spring socket a hand can reach (it has a GLB
// empty, `node`) and can pull out clean (nothing else comes loose). The faults of a socket are every other part it accepts that breaks the machine.

import { filledDependents, getBlueprint, repairStart, solveAssembly } from '../content/blueprints';
import type { Assembly, MachineBlueprint } from '../content/blueprints';
import { getPart } from '../content/parts';
import { MACHINE_IDS } from '../game/content';
import type { MachineId, RepairSymptom } from '../game/content';
import type { SolveResult } from '../sim';
import { hasLetter } from './letters';
import type { Tone } from './letters';
import { faultPool } from './pool';
import type { PoolRepair } from './pool';

export type { Tone } from './letters';

/** One way a machine can be broken. The right part is always `blueprint.intended[socket]`. */
export interface Fault {
  readonly machine: MachineId;
  readonly socket: string;
  readonly faultyPartId: string;
  readonly symptom: RepairSymptom;
  /** Tray decoys the author of this exact fault picked; the tray holds them before any the generator finds. */
  readonly decoys?: readonly string[];
}

/** Decoys a tray must hold at least, whatever the day. */
export const MIN_DECOYS = 2;
/** The shortest run, in seconds, that counts as running when the blueprint sets no `minRunSeconds` of its own. */
export const FALLBACK_MIN_RUN_SECONDS = 5;

const round = (x: number, places: number): number => Math.round(x * 10 ** places) / 10 ** places;

/** Solves an assembly of the machine; undefined when the solver refuses it. */
export function trial(bp: MachineBlueprint, assembly: Assembly): SolveResult | undefined {
  const outcome = solveAssembly(bp, assembly);
  return outcome.ok ? outcome.result : undefined;
}

/** True when the machine really runs: the solver says `runs` and the stored energy lasts at least the minimum. */
export const runsWell = (bp: MachineBlueprint, r: SolveResult): boolean =>
  r.status === 'runs' && r.runSeconds >= (bp.targets.minRunSeconds ?? FALLBACK_MIN_RUN_SECONDS);

/** What a player would see of this broken solve, or undefined when it is not a plain "too fast / too slow / stops soon" fault. */
export function symptomOf(bp: MachineBlueprint, r: SolveResult): RepairSymptom | undefined {
  if (runsWell(bp, r) || r.status === 'jams' || r.status === 'incomplete') return undefined;
  const wrong = r.wrongTargets ?? [];
  if (r.status === 'runs' || wrong.includes('runSeconds')) return { kind: 'short_runtime', seconds: round(r.runSeconds, 1) };
  const speeds = bp.targets.angularVelocity ?? {};
  if (wrong.length === 0 || wrong.some((n) => !(n in speeds))) return undefined;
  return { kind: 'speed_ratio', ratio: round(Math.abs(r.angularVelocity[wrong[0]]) / speeds[wrong[0]], 4) };
}

export const toneOf = (s: RepairSymptom): Tone => (s.kind === 'short_runtime' ? 'short' : s.ratio > 1 ? 'fast' : 'slow');

/** Distance from "right" of a symptom, for sorting near-fixes: 0 is perfect. A short run has no such distance. */
export const offBy = (s: RepairSymptom): number => (s.kind === 'speed_ratio' ? Math.abs(s.ratio - 1) : 1e9);

/** The families of tray parts that make believable decoys for a fault whose socket has no look-alikes: the drive train's loose parts. */
const SPARE_FAMILIES: readonly string[] = ['spur_gear', 'bevel_gear', 'shaft', 'spring'];

/** The pinchable parts a socket accepts (hardware is never in a tray). */
export const handParts = (bp: MachineBlueprint, socketId: string): string[] =>
  (bp.sockets.find((s) => s.id === socketId)?.acceptedPartIds ?? []).filter((p) => getPart(p)?.grab.enabled === true && getPart(p)?.family !== 'fastener');

/** The gear and spring sockets of a machine with no authored repair that a hand can reach and empty without anything else coming loose. */
const reachableSockets = (bp: MachineBlueprint): string[] =>
  bp.sockets
    .filter((s) => s.node !== undefined && (s.family === 'spur_gear' || s.family === 'spring') && handParts(bp, s.id).includes(bp.intended[s.id]) && filledDependents(bp, bp.intended, s.id).length === 0)
    .map((s) => s.id);

/** The sockets of `faults`, in blueprint order. */
export const socketsOf = (bp: MachineBlueprint, faults: readonly Fault[]): string[] =>
  bp.sockets.filter((s) => faults.some((f) => f.socket === s.id)).map((s) => s.id);

/** The parts a tray can hold besides the fix, sorted by what they do when seated in the faulty socket. */
export interface PartPools {
  /** Also make the machine run: offered as honest alternatives. */
  inBand: string[];
  /** Fit the faulty socket but leave the machine wrong, with how far off (for the near-fixes of a hard day). */
  fitting: { partId: string; off: number }[];
  /** Do not fit the faulty socket at all (they belong to another unlocked socket). */
  other: string[];
  /** The rest of the machine's own tray: last-resort decoys for a fault (a spring) whose socket has no look-alikes. */
  spare: string[];
}

/** Sorts every hand part of the unlocked sockets (but the fix and the faulty part itself) into `PartPools` for this fault. */
export function partPools(bp: MachineBlueprint, fault: Fault, unlocked: readonly string[]): PartPools {
  const fix = bp.intended[fault.socket];
  const fits = new Set(handParts(bp, fault.socket));
  const pools: PartPools = { inBand: [], fitting: [], other: [], spare: [] };
  const seen = new Set<string>([fix, fault.faultyPartId]);
  const trayParts = bp.tray.map((t) => t.partId).filter((p) => { const d = getPart(p); return d?.grab.enabled === true && SPARE_FAMILIES.includes(d.family); });
  const onSockets = new Set(unlocked.flatMap((s) => handParts(bp, s)));
  for (const partId of [...onSockets, ...trayParts]) {
    if (seen.has(partId)) continue;
    seen.add(partId);
    if (!fits.has(partId)) {
      (onSockets.has(partId) ? pools.other : pools.spare).push(partId);
      continue;
    }
    const r = trial(bp, { ...bp.intended, [fault.socket]: partId });
    const symptom = r && symptomOf(bp, r);
    if (r && runsWell(bp, r)) pools.inBand.push(partId);
    else pools.fitting.push({ partId, off: symptom ? offBy(symptom) : 1e9 });
  }
  return pools;
}

/** The socket an authored repair puts its faulty part in: the one it names, else the one `repairStart` finds. */
const socketOfRepair = (r: PoolRepair): string | undefined => r.socketId ?? repairStart(r)?.faultySocket;

/** The faults of one machine, each with a letter and a tray with enough decoys. `repairs` are its authored repairs, if any. */
export function faultsFromBlueprint(bp: MachineBlueprint, repairs: readonly PoolRepair[]): Fault[] {
  const machine = bp.id as MachineId;
  const authoredDecoys = new Map(repairs.flatMap((r) => (r.decoys ? [[`${socketOfRepair(r)}|${r.faultyPartId}`, r.decoys] as const] : [])));
  const make = (sockets: readonly string[]): Fault[] =>
    bp.sockets
      .filter((s) => sockets.includes(s.id) && handParts(bp, s.id).includes(bp.intended[s.id]))
      .flatMap((s) => handParts(bp, s.id).filter((p) => p !== bp.intended[s.id]).map((faultyPartId): [string, string] => [s.id, faultyPartId]))
      .flatMap(([socket, faultyPartId]) => {
        const r = trial(bp, { ...bp.intended, [socket]: faultyPartId });
        const symptom = r && symptomOf(bp, r);
        const decoys = authoredDecoys.get(`${socket}|${faultyPartId}`);
        return symptom && hasLetter(machine, toneOf(symptom)) ? [{ machine, socket, faultyPartId, symptom, ...(decoys ? { decoys } : {}) }] : [];
      });
  let kept = make(repairs.flatMap((r) => socketOfRepair(r) ?? []));
  if (kept.length === 0) kept = make(reachableSockets(bp));
  for (;;) {
    const unlocked = socketsOf(bp, kept);
    const next = kept.filter((f) => { const p = partPools(bp, f, unlocked); return p.fitting.length + p.other.length + p.spare.length >= MIN_DECOYS; });
    if (next.length === kept.length) return kept;
    kept = next;
  }
}

let cache: readonly Fault[] | undefined;

/** Every fault of every machine in the game's content, machines in `MACHINE_IDS` order. Computed once. */
export function allFaults(): readonly Fault[] {
  cache ??= MACHINE_IDS.flatMap((m) => {
    const bp = getBlueprint(m);
    return bp ? faultsFromBlueprint(bp, faultPool().filter((r) => r.blueprintId === m)) : [];
  });
  return cache;
}

/** The town a machine belongs to: its blueprint's `town`, Tockton when it names none. */
export type Town = NonNullable<MachineBlueprint['town']>;
export const townOf = (machine: MachineId): Town => getBlueprint(machine)?.town ?? 'tockton';

/** The machines of `town` that can be the day's repair (Tockton's, unless asked for another town's). */
export const eligibleMachines = (town: Town = 'tockton'): MachineId[] => MACHINE_IDS.filter((m) => townOf(m) === town && allFaults().some((f) => f.machine === m));

/** The sockets a player may change on a machine: its reachable repair sockets, in blueprint order. */
export function repairSockets(machine: MachineId): string[] {
  const bp = getBlueprint(machine);
  return bp ? socketsOf(bp, allFaults().filter((f) => f.machine === machine)) : [];
}
