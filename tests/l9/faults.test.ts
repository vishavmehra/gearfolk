import { describe, expect, it } from 'vitest';
import { CAROUSEL, CLOCK_TOWER, getBlueprint, L9_FAULTS, L9_REPAIR_SOCKETS, faultTray, repairStart, solveAssembly } from '../../src/shared/content/blueprints';
import type { Assembly, MachineFault } from '../../src/shared/content/blueprints';
import { getPart, requirePart } from '../../src/shared/content/parts';
import { REPAIRS } from '../../src/shared/game/content';

// Lane L9: the Carousel and the Clock Tower are daily puzzles like the other four. Each reachable gear socket has faults (a wrong gear that makes
// the machine run wrong), the one right fix and decoys, in the same `RepairDef` shape the working machines use (src/shared/content/blueprints/faults.ts).

const NODES = { drive_gear: 'DriveGear', drive_pinion: 'DrivePinion', large_gear: 'LargeGear', inter_gear_1: 'InterGear1' } as const;
const blueprintOf = (f: MachineFault) => getBlueprint(f.blueprintId)!;

function solveWith(f: MachineFault, partId: string, socketId = f.socketId) {
  const outcome = solveAssembly(blueprintOf(f), { ...blueprintOf(f).intended, [socketId]: partId });
  if (!outcome.ok) throw new Error(`${f.id}: ${partId} in ${socketId} refused: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}
const targetNode = (f: MachineFault): string => Object.keys(blueprintOf(f).targets.angularVelocity ?? {})[0];

describe('L9 repair sockets of the Carousel and the Clock Tower', () => {
  it('are two per machine, each on the blueprint with its GLB node and a spur-gear family', () => {
    expect(L9_REPAIR_SOCKETS).toEqual({ carousel: ['drive_gear', 'drive_pinion'], clock_tower: ['large_gear', 'inter_gear_1'] });
    for (const [machine, sockets] of Object.entries(L9_REPAIR_SOCKETS)) {
      const blueprint = getBlueprint(machine)!;
      for (const id of sockets) {
        const socket = blueprint.sockets.find((s) => s.id === id);
        expect(socket, `${machine}.${id} is not on the blueprint`).toBeDefined();
        expect(socket!.node).toBe(NODES[id as keyof typeof NODES]);
        expect(socket!.family).toBe('spur_gear');
        expect(socket!.required).toBe(true);
        expect(socket!.position, `${machine}.${id} has no bench position`).toBeDefined();
        expect(socket!.rotation).toBeDefined();
        // a hand pulling one gear must not eject the other: no repair socket depends on another one
        expect((socket!.dependencies ?? []).filter((d) => sockets.includes(d)), `${machine}.${id}`).toEqual([]);
      }
    }
  });

  it('carry a gear on both machines in the intended build, and the intended machines run', () => {
    for (const blueprint of [CAROUSEL, CLOCK_TOWER]) {
      const outcome = solveAssembly(blueprint, blueprint.intended);
      expect(outcome.ok).toBe(true);
      if (outcome.ok) expect(outcome.result.status, blueprint.id).toBe('runs');
    }
  });

  it('give the Clock Tower a target, so a wrong gear in either of its two sockets runs wrong', () => {
    expect(CLOCK_TOWER.targets.angularVelocity?.escape_wheel).toBeCloseTo(0.1309, 4);
    expect(CLOCK_TOWER.targets.tolerance?.escape_wheel).toBeCloseTo(0.1, 6);
  });
});

describe('L9 faults', () => {
  it('are two per reachable socket at least, with unique ids that do not collide with the story repairs', () => {
    expect(L9_FAULTS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(L9_FAULTS.map((f) => f.id)).size).toBe(L9_FAULTS.length);
    for (const f of L9_FAULTS) expect(Object.keys(REPAIRS)).not.toContain(f.id);
    for (const [machine, sockets] of Object.entries(L9_REPAIR_SOCKETS)) {
      for (const socket of sockets) expect(L9_FAULTS.filter((f) => f.blueprintId === machine && f.socketId === socket).length, `${machine}.${socket}`).toBeGreaterThanOrEqual(2);
    }
  });

  describe.each(L9_FAULTS.map((f) => [f.id, f] as const))('%s', (_id, f) => {
    it('puts the fault in a reachable socket whose intended part is the fix', () => {
      expect(L9_REPAIR_SOCKETS[f.blueprintId]).toContain(f.socketId);
      expect(blueprintOf(f).intended[f.socketId]).toBe(f.correctPartId);
      expect(f.faultyPartId).not.toBe(f.correctPartId);
    });

    it('solves to runs_wrong with the faulty gear in, and the target missed is the machine one', () => {
      const result = solveWith(f, f.faultyPartId);
      expect(result.status).toBe('runs_wrong');
      expect(result.wrongTargets).toEqual([targetNode(f)]);
    });

    it('solves to runs with the intended gear in', () => {
      expect(solveWith(f, f.correctPartId).status).toBe('runs');
    });

    it('states a symptom ratio that is the real speed of the faulty build over the intended one', () => {
      expect(f.symptom.kind).toBe('speed_ratio');
      const node = targetNode(f);
      const speed = (partId: string): number => Math.abs(solveWith(f, partId).angularVelocity[node]);
      if (f.symptom.kind === 'speed_ratio') expect(speed(f.faultyPartId) / speed(f.correctPartId)).toBeCloseTo(f.symptom.ratio, 9);
    });

    it('lets repairStart build the start state, with the faulty socket named', () => {
      const start = repairStart(f);
      expect(start).toBeDefined();
      expect(start!.faultySocket).toBe(f.socketId);
      expect(start!.assembly).toEqual({ ...blueprintOf(f).intended, [f.socketId]: f.faultyPartId } satisfies Assembly);
      expect(start!.unlocked[0]).toBe(f.socketId);
      expect(start!.tray).toEqual([{ partId: f.correctPartId, quantity: 1 }]);
      const ids = new Set(blueprintOf(f).sockets.map((s) => s.id));
      for (const id of start!.unlocked) expect(ids.has(id), id).toBe(true);
      // the unit is one gear: it does not drag the other repair socket, a shaft or the case out with it
      expect(start!.unlocked.filter((id) => L9_REPAIR_SOCKETS[f.blueprintId].includes(id))).toEqual([f.socketId]);
    });

    it('has a tray with one working fix and two decoys that each run wrong, every part in the catalogue and accepted by the socket', () => {
      const tray = faultTray(f);
      const fixes = tray.filter((t) => !t.decoy);
      const decoys = tray.filter((t) => t.decoy);
      expect(fixes.map((t) => t.partId)).toEqual([f.correctPartId]);
      expect(decoys).toHaveLength(2);
      expect(new Set(tray.map((t) => t.partId)).size).toBe(3);
      expect(tray.map((t) => t.partId)).not.toContain(f.faultyPartId);
      for (const t of tray) {
        expect(getPart(t.partId), `${t.partId} is not in the catalogue`).toBeDefined();
        expect(requirePart(t.partId).grab.enabled, t.partId).toBe(true);
        expect(t.quantity).toBe(1);
      }
      for (const t of fixes) expect(solveWith(f, t.partId).status, t.partId).toBe('runs');
      for (const t of decoys) {
        const result = solveWith(f, t.partId);
        expect(result.status, t.partId).toBe('runs_wrong');
        expect(result.wrongTargets, t.partId).toEqual([targetNode(f)]);
      }
    });

    it('keeps every part of the start state in the catalogue', () => {
      for (const partId of Object.values(repairStart(f)!.assembly)) expect(getPart(partId), partId).toBeDefined();
    });
  });

  it('cannot tell the Clock Tower gears apart without the socket id, which is why every fault carries it', () => {
    const f = L9_FAULTS.find((x) => x.blueprintId === 'clock_tower' && x.socketId === 'large_gear')!;
    expect(repairStart({ blueprintId: f.blueprintId, faultyPartId: f.faultyPartId, correctPartId: f.correctPartId })).toBeUndefined();
    expect(repairStart({ ...f, socketId: 'inter_gear_1' })).toBeUndefined(); // the 24-tooth gear is not what belongs there
    expect(repairStart(f)).toBeDefined();
  });

  it('leaves the working repairs as they were: repairStart still answers every story repair without a socket id', () => {
    for (const repair of Object.values(REPAIRS)) expect(repairStart(repair), repair.id).toBeDefined();
  });
});
