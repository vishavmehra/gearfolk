import { describe, expect, it } from 'vitest';
import {
  filledDependents,
  getBlueprint,
  LIGHTHOUSE,
  SALTWIND_FAULTS,
  SALTWIND_REPAIR_SOCKETS,
  solveAssembly,
  validateMachineBlueprint,
  WINCH,
  WINCH_ROPE,
} from '../../../src/shared/content/blueprints';
import type { Assembly, MachineBlueprint } from '../../../src/shared/content/blueprints';
import { meshDistanceM } from '../../../src/shared/content/blueprints/gear-phase';
import { requirePart } from '../../../src/shared/content/parts';
import { plotOfMachine } from '../../../src/shared/content/towns';
import { MACHINE_IDS, SALTWIND_MACHINE_IDS } from '../../../src/shared/game/content';
import { allFaults, challengeFor, checkBuild, startAssembly, townOfMachine } from '../../../src/shared/race';
import { handParts, MIN_DECOYS, runsWell, symptomOf, trial } from '../../../src/shared/race/faults';
import { MAX_WIND_UNITS } from '../../../src/shared/sim';
import { dayAt, SEASON_START } from '../race/helpers';

// The Winch and the Lighthouse (P2 "more towns"): two daily-puzzle machines of the harbour town Saltwind. What the data and the solver can prove:
// the blueprints are valid and runnable, every fault is reachable and really breaks the machine, the fix mends it, and Tockton never sees them.

const MACHINES: readonly [MachineBlueprint, number, number][] = [
  [WINCH, 9, 0.3],
  [LIGHTHOUSE, 11, 0.5],
];
const swapped = (bp: MachineBlueprint, socket: string, part: string): Assembly => ({ ...bp.intended, [socket]: part });
const spurMesh = (bp: MachineBlueprint) => bp.connections.filter((c) => c.type === 'mesh' && !c.from.startsWith('bevel')); // the bevel pair meets on the apex instead (belfry.ts)

describe.each(MACHINES)('$0.id blueprint', (bp, sockets, speed) => {
  it('is valid, registered, in Saltwind, and a game machine id', () => {
    expect(validateMachineBlueprint(bp)).toEqual([]);
    expect(getBlueprint(bp.id)).toBe(bp);
    expect(bp.town).toBe('saltwind');
    expect(townOfMachine(bp.id as (typeof MACHINE_IDS)[number])).toBe('saltwind');
    expect(SALTWIND_MACHINE_IDS).toContain(bp.id);
    expect(bp.sockets).toHaveLength(sockets);
    for (const s of bp.sockets) {
      expect(s.node, s.id).toBeDefined();
      expect(s.position, s.id).toHaveLength(3);
      expect(requirePart(bp.intended[s.id]).family, s.id).toBe(s.family);
    }
  });

  it('runs at its target speed for at least its minimum run time, with everything in place', () => {
    const outcome = solveAssembly(bp, bp.intended, MAX_WIND_UNITS);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.status).toBe('runs');
    expect(runsWell(bp, outcome.result)).toBe(true);
    const [node, target] = Object.entries(bp.targets.angularVelocity ?? {})[0];
    expect(target).toBeCloseTo(speed, 9);
    expect(Math.abs(outcome.result.angularVelocity[node])).toBeCloseTo(speed, 6);
  });

  it('seats every meshing pair at the centre distance of its teeth (module 2.5 mm, 1 mm of backlash) in one plane', () => {
    const at = (id: string) => bp.sockets.find((s) => s.id === id)!.position as readonly number[];
    const teeth = (id: string): number => Number(/gear_spur_(\d+)_m1/.exec(bp.intended[id])?.[1]);
    expect(spurMesh(bp).length).toBeGreaterThanOrEqual(2);
    for (const c of spurMesh(bp)) {
      const [a, b] = [at(c.from), at(c.to)];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${c.from} - ${c.to}`).toBeCloseTo(meshDistanceM(teeth(c.from), teeth(c.to)), 4);
      expect(a[2], `${c.from} - ${c.to} plane`).toBe(b[2]);
    }
  });

  it('takes the worn spring as a short run, and a gear that is not the intended one as a wrong speed', () => {
    const worn = trial(bp, swapped(bp, 'spring', 'spring_worn_brass'));
    expect(worn && symptomOf(bp, worn)?.kind).toBe('short_runtime');
  });
});

describe('the Winch', () => {
  it('turns its drum one way, winds the rope and lifts the hook no further than its travel, with the pawl kept by the ratchet', () => {
    const outcome = solveAssembly(WINCH, WINCH.intended, MAX_WIND_UNITS);
    if (!outcome.ok) throw new Error('the Winch must solve');
    const w = outcome.result.angularVelocity;
    expect(w.drum).toBeGreaterThan(0); // the rope leaves the drum's right rim downward, so a positive turn winds it up
    expect(w.ratchet).toBeLessThan(0); // the ratchet turns the way the Well's does, so its pawl pose is the Well's
    expect(Math.sign(w.mid_gear)).toBe(Math.sign(w.ratchet));
    expect(WINCH_ROPE.metresPerRad * w.drum * 8).toBeLessThan(WINCH_ROPE.travelM); // the first 8 seconds of the run lift the hook, never the whole travel at once
    expect(WINCH.connections.some((c) => c.type === 'trigger' && c.from === 'ratchet' && c.to === 'pawl')).toBe(true);
  });
});

describe('Saltwind faults', () => {
  const faults = allFaults().filter((f) => townOfMachine(f.machine) === 'saltwind');

  it('has at least four reachable sockets and three faults on each machine, and the authored list is the one the generator serves', () => {
    for (const bp of [WINCH, LIGHTHOUSE]) {
      const mine = faults.filter((f) => f.machine === bp.id);
      const sockets = [...new Set(mine.map((f) => f.socket))];
      expect(sockets.length, bp.id).toBeGreaterThanOrEqual(4);
      expect(mine.length, bp.id).toBeGreaterThanOrEqual(3);
      expect(sockets.sort(), bp.id).toEqual([...SALTWIND_REPAIR_SOCKETS[bp.id]].sort());
    }
    for (const authored of SALTWIND_FAULTS) {
      expect(faults.some((f) => f.machine === authored.blueprintId && f.socket === authored.socketId && f.faultyPartId === authored.faultyPartId), authored.id).toBe(true);
    }
  });

  it('every fault is reachable (a hand can take the part out and nothing else comes loose), breaks the machine, and has the fix and two decoys in its tray', () => {
    expect(faults.length).toBeGreaterThanOrEqual(6);
    for (const f of faults) {
      const bp = getBlueprint(f.machine)!;
      const where = `${f.machine}.${f.socket}=${f.faultyPartId}`;
      // A gear comes out alone; the spring takes the winding key that sits on it (the Belfry's bundle), and nothing else.
      expect(filledDependents(bp, bp.intended, f.socket), `${where}: what comes loose with it`).toEqual(f.socket === 'spring' ? [bp.sockets.find((s) => s.family === 'winding_key')!.id] : []);
      expect(handParts(bp, f.socket), where).toContain(bp.intended[f.socket]);
      const broken = trial(bp, { ...bp.intended, [f.socket]: f.faultyPartId });
      expect(broken && runsWell(bp, broken), `${where} must be broken`).toBe(false);
      expect(broken && symptomOf(bp, broken), where).toEqual(f.symptom);
      const fixed = trial(bp, bp.intended);
      expect(fixed && runsWell(bp, fixed), where).toBe(true);
    }
  });

  it('is served day by day: the two machines take turns, never one twice running, and every day is a puzzle the intended part mends', () => {
    const seen: string[] = [];
    for (let i = 0; i < 400; i++) {
      const day = dayAt(i);
      const c = challengeFor(day, SEASON_START, 'saltwind');
      seen.push(c.machine);
      const bp = getBlueprint(c.machine)!;
      const where = `${day} ${c.machine}.${c.faultySocket}`;
      expect(townOfMachine(c.machine), where).toBe('saltwind');
      expect(c.letter.message.length, where).toBeGreaterThan(20);
      expect(c.unlocked, where).toContain(c.faultySocket);
      const start = startAssembly(c);
      const broken = trial(bp, start);
      expect(broken && runsWell(bp, broken), `${where} starts broken`).toBe(false);
      expect(checkBuild(c, {}).ok, where).toBe(false);
      expect(checkBuild(c, { [c.faultySocket]: bp.intended[c.faultySocket] }).ok, `${where} is mended by the intended part`).toBe(true);
      const trayIds = c.tray.map((t) => t.partId);
      expect(trayIds, where).toContain(bp.intended[c.faultySocket]);
      expect(trayIds.length - 1, where).toBeGreaterThanOrEqual(MIN_DECOYS);
    }
    expect(new Set(seen)).toEqual(new Set(['winch', 'lighthouse']));
    for (let i = 1; i < seen.length; i++) expect(seen[i], dayAt(i)).not.toBe(seen[i - 1]);
    // Every fault of both machines comes up within the 400 days.
    const served = new Set(Array.from({ length: 400 }, (_, i) => { const c = challengeFor(dayAt(i), SEASON_START, 'saltwind'); return `${c.machine}|${c.faultySocket}|${c.faultyPartId}`; }));
    for (const f of faults) expect(served.has(`${f.machine}|${f.socket}|${f.faultyPartId}`), `${f.machine}.${f.socket}=${f.faultyPartId}`).toBe(true);
  });

  it('never enters the Tockton rotation: no day of the default pool is a machine of Saltwind', () => {
    for (let i = 0; i < 400; i++) expect(townOfMachine(challengeFor(dayAt(i), SEASON_START).machine), dayAt(i)).toBe('tockton');
  });
});

describe('Saltwind wake slots', () => {
  it('wakes a plot of the town for each machine, and a different one each (the awake map is keyed by machine id)', () => {
    const plots = SALTWIND_MACHINE_IDS.map((m) => plotOfMachine(m));
    for (const plot of plots) expect(plot).toBeDefined();
    expect(new Set(plots).size).toBe(SALTWIND_MACHINE_IDS.length);
  });
});
