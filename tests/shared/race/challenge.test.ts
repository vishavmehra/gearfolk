import { describe, expect, it } from 'vitest';
import { CAROUSEL, getBlueprint, repairStart } from '../../../src/shared/content/blueprints';
import { hasPart } from '../../../src/shared/content/parts';
import { MACHINE_IDS, REPAIR_IDS, REPAIRS } from '../../../src/shared/game/content';
import type { MachineId } from '../../../src/shared/game/content';
import { allFaults, challengeFor, challengeFrom, checkBuild, eligibleMachines, repairSockets, startAssembly, townOfMachine } from '../../../src/shared/race';
import { FALLBACK_MIN_RUN_SECONDS, faultsFromBlueprint, socketsOf } from '../../../src/shared/race/faults';
import { faultPool } from '../../../src/shared/race/pool';
import type { PoolRepair } from '../../../src/shared/race/pool';
import { blueprintOf, dayAt, rawSolve, SEASON_START } from './helpers';

const fixOf = (c: ReturnType<typeof challengeFor>): string => blueprintOf(c).intended[c.faultySocket];

describe('challengeFor', () => {
  it('is deterministic: the same day and season give the same challenge, a fresh object each time', () => {
    for (let i = 0; i < 30; i++) {
      const a = challengeFor(dayAt(i), SEASON_START);
      expect(challengeFor(dayAt(i), SEASON_START)).toEqual(a);
    }
    const a = challengeFor(dayAt(3), SEASON_START);
    a.tray.length = 0;
    a.unlocked.length = 0;
    expect(challengeFor(dayAt(3), SEASON_START).tray.length).toBeGreaterThan(0);
  });

  it('numbers the season days from 1 and does not let the season start change the puzzle', () => {
    expect(challengeFor(SEASON_START, SEASON_START).seasonDay).toBe(1);
    expect(challengeFor(dayAt(13), SEASON_START).seasonDay).toBe(14);
    const { seasonDay: _a, ...first } = challengeFor(dayAt(5), SEASON_START);
    const { seasonDay: _b, ...later } = challengeFor(dayAt(5), '2026-11-20');
    expect(later).toEqual(first);
  });

  it('refuses a day or a season start that is not a real date', () => {
    expect(() => challengeFor('2026-02-30', SEASON_START)).toThrow(RangeError);
    expect(() => challengeFor(SEASON_START, 'nope')).toThrow(RangeError);
  });

  it('the 14-day season of the original four machines is a hand-checked table', () => {
    // Pinned to those four machines, so a machine added later does not move it. Deliberately re-checked when the 18- and 22-tooth gears joined
    // the catalogue (P1.1): they add faults (an 18 is a fault on every gear socket), so the days shift; every row below is still a fault the solver
    // calls broken, with the exact fix in the tray, the 22 beside it as a near-fix on the two sockets where it runs in band, and the rest decoys.
    const original: MachineId[] = ['music_box', 'windmill', 'well', 'belfry'];
    const pool = allFaults().filter((f) => original.includes(f.machine));
    const rows = Array.from({ length: 14 }, (_, i) => {
      const c = challengeFrom(dayAt(i), SEASON_START, pool);
      const parts = c.tray.map((t) => t.partId.replace('_brass', '').replace('_m1', '')).join(' ');
      return `${c.day} #${c.seasonDay} ${c.machine} ${c.faultySocket}=${c.faultyPartId.replace('_brass', '')} (${JSON.stringify(c.symptom)}) tray[${parts}] ${c.letter.sender}`;
    });
    expect(rows).toMatchInlineSnapshot(`
      [
        "2026-12-01 #1 well cam_gear=gear_spur_12_m1 ({"kind":"speed_ratio","ratio":0.8333}) tray[gear_spur_16 gear_spur_22 gear_spur_10] Gardener",
        "2026-12-02 #2 music_box cylinder_wheel=gear_spur_18_m1 ({"kind":"speed_ratio","ratio":1.1111}) tray[gear_spur_12 gear_spur_22 gear_spur_20 gear_spur_24] Mira",
        "2026-12-03 #3 belfry spring=spring_worn ({"kind":"short_runtime","seconds":1.5}) tray[spring_standard gear_spur_16 gear_spur_24] Bell-ringer",
        "2026-12-04 #4 windmill pinion=gear_spur_16_m1 ({"kind":"speed_ratio","ratio":1.3333}) tray[gear_spur_24 gear_spur_22 gear_spur_12] Otto",
        "2026-12-05 #5 music_box cylinder_wheel=gear_spur_24_m1 ({"kind":"speed_ratio","ratio":0.8333}) tray[gear_spur_20 gear_spur_22 gear_spur_18 gear_spur_12 gear_spur_16 gear_spur_10] Mira",
        "2026-12-06 #6 windmill pinion=gear_spur_18_m1 ({"kind":"speed_ratio","ratio":1.5}) tray[gear_spur_12 gear_spur_10 gear_spur_22 gear_spur_16 gear_spur_20] Otto",
        "2026-12-07 #7 belfry spring=spring_worn ({"kind":"short_runtime","seconds":1.5}) tray[gear_spur_24 gear_spur_12 spring_standard] Bell-ringer",
        "2026-12-08 #8 well cam_gear=gear_spur_16_m1 ({"kind":"speed_ratio","ratio":0.625}) tray[gear_spur_22 gear_spur_20 gear_spur_10] Gardener",
        "2026-12-09 #9 belfry spring=spring_worn ({"kind":"short_runtime","seconds":1.5}) tray[spring_standard shaft_long gear_spur_24] Bell-ringer",
        "2026-12-10 #10 well cam_gear=gear_spur_18_m1 ({"kind":"speed_ratio","ratio":0.5556}) tray[gear_spur_10 gear_spur_22 gear_spur_20 gear_spur_12 gear_spur_16] Gardener",
        "2026-12-11 #11 windmill pinion=gear_spur_20_m1 ({"kind":"speed_ratio","ratio":1.6667}) tray[gear_spur_18 gear_spur_16 gear_spur_12] Otto",
        "2026-12-12 #12 music_box main_spring=spring_worn ({"kind":"short_runtime","seconds":1.5}) tray[gear_spur_10 gear_spur_18 spring_standard gear_spur_16 gear_spur_12] Mira",
        "2026-12-13 #13 well cam_gear=gear_spur_20_m1 ({"kind":"speed_ratio","ratio":0.5}) tray[gear_spur_10 gear_spur_16 gear_spur_22 gear_spur_12 gear_spur_18] Gardener",
        "2026-12-14 #14 belfry spring=spring_worn ({"kind":"short_runtime","seconds":1.5}) tray[spring_standard gear_bevel_12 gear_spur_16] Bell-ringer",
      ]
    `);
  });

  it('the live 14-day season shows every eligible machine, never the same one two days running', () => {
    const machines = eligibleMachines().filter((m) => townOfMachine(m) === 'tockton'); // Saltwind's machines take turns in their own pool (saltwind.test.ts)
    const season = Array.from({ length: 14 }, (_, i) => challengeFor(dayAt(i), SEASON_START));
    expect(season.map((c) => c.seasonDay)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    for (const m of machines) expect(season.some((c) => c.machine === m), `${m} never appears in 14 days`).toBe(true);
    if (machines.length > 2) for (let i = 1; i < 14; i++) expect(season[i].machine).not.toBe(season[i - 1].machine);
  });

  it('serves a harder tray on a weekend (more decoys) than on a weekday', () => {
    const sat = challengeFor('2026-12-05', SEASON_START); // a Saturday
    const tue = challengeFor('2026-12-01', SEASON_START);
    const decoys = (c: typeof sat) => c.tray.filter((t) => checkBuild(c, { [c.faultySocket]: t.partId }).ok === false).length;
    expect(decoys(tue)).toBe(2);
    expect(decoys(sat)).toBeGreaterThan(2);
  });
});

describe('the content decides what can be raced', () => {
  it('every machine whose content declares a reachable gear or spring, or a repair, is eligible (so a machine that gains sockets is picked up)', () => {
    const declares = (m: MachineId): boolean =>
      REPAIR_IDS.some((id) => REPAIRS[id].blueprintId === m) ||
      (getBlueprint(m)?.sockets ?? []).some((s) => s.node !== undefined && (s.family === 'spur_gear' || s.family === 'spring'));
    const missing = MACHINE_IDS.filter((m) => declares(m) && !eligibleMachines().includes(m));
    expect(missing, `declared but not eligible: ${missing.join(', ')}`).toEqual([]);
  });

  it('the unlocked sockets of a machine are its repair sockets: where its authored repairs put a faulty part, and nowhere else', () => {
    for (const m of eligibleMachines()) {
      const authored = REPAIR_IDS.map((id) => REPAIRS[id]).filter((r) => r.blueprintId === m);
      if (authored.length === 0) continue;
      const sockets = new Set(authored.map((r) => repairStart(r)?.faultySocket));
      expect(repairSockets(m), m).toEqual(getBlueprint(m)!.sockets.map((s) => s.id).filter((id) => sockets.has(id)));
      for (const r of authored) expect(allFaults(), r.id).toContainEqual(expect.objectContaining({ machine: m, socket: repairStart(r)?.faultySocket, faultyPartId: r.faultyPartId }));
    }
  });

  it('a machine with no authored repair gets its faults from its blueprint: every reachable gear or spring times every other part it accepts', () => {
    // The Carousel as it will be once its gears carry GLB empties: the same blueprint with a `node` on each gear and its spring.
    const bare = CAROUSEL.sockets.map(({ node: _node, ...s }) => s); // no empties at all, whatever the content has by now
    const reachable = { ...CAROUSEL, sockets: bare.map((s) => (s.family === 'spur_gear' || s.family === 'spring' ? { ...s, node: `Empty_${s.id}` } : s)) };
    const faults = faultsFromBlueprint(reachable, []);
    // Only the gears and the spring, and only those that come out clean (which they are depends on the blueprint's dependencies).
    expect(socketsOf(reachable, faults)).toContain('drive_gear');
    for (const id of socketsOf(reachable, faults)) expect(['spring', 'drive_pinion', 'drive_gear']).toContain(id);
    for (const f of faults) {
      const solve = rawSolve({ machine: 'carousel', faultySocket: f.socket, faultyPartId: f.faultyPartId } as never, {});
      expect(solve.status === 'runs_wrong' || solve.runSeconds < FALLBACK_MIN_RUN_SECONDS, `${f.socket}=${f.faultyPartId}`).toBe(true);
    }
    expect(faults.find((f) => f.socket === 'drive_gear' && f.faultyPartId === 'gear_spur_12_m1_brass')?.symptom).toEqual({ kind: 'speed_ratio', ratio: 1.3333 }); // 0.8 x 10/12 over the 0.5 target
    // And the generator can serve them end to end.
    for (let i = 0; i < 20; i++) {
      const c = challengeFrom(dayAt(i), SEASON_START, faults);
      expect(c.machine).toBe('carousel');
      expect(checkBuild(c, {}).ok).toBe(false);
      expect(checkBuild(c, { [c.faultySocket]: blueprintOf(c).intended[c.faultySocket] }).ok).toBe(true);
    }
  });

  it('reads its authored repairs from one pool: the games own, plus any entry that names its socket and its decoys (the shape new faults arrive in)', () => {
    expect(faultPool().map((r) => r.id)).toEqual(expect.arrayContaining([...REPAIR_IDS]));
    // A Carousel fault as an entry of the pool: the socket is named, the author picked the decoys.
    const entry: PoolRepair = {
      id: 'carousel_drive_gear',
      blueprintId: 'carousel',
      socketId: 'drive_gear',
      faultyPartId: 'gear_spur_12_m1_brass',
      correctPartId: 'gear_spur_16_m1_brass',
      decoys: ['gear_spur_24_m1_brass', 'gear_spur_20_m1_brass'],
    };
    const faults = faultsFromBlueprint(getBlueprint('carousel')!, [entry]);
    expect(socketsOf(getBlueprint('carousel')!, faults)).toEqual(['drive_gear']);
    const authored = faults.filter((f) => f.faultyPartId === entry.faultyPartId);
    expect(authored).toHaveLength(1);
    const c = challengeFrom('2026-12-01', SEASON_START, authored); // a Tuesday: two decoys, and they are the author's
    expect(c).toMatchObject({ machine: 'carousel', unlocked: ['drive_gear'], faultySocket: 'drive_gear', faultyPartId: entry.faultyPartId });
    expect(c.tray.map((t) => t.partId).sort()).toEqual(['gear_spur_16_m1_brass', ...entry.decoys!].sort());
    expect(checkBuild(c, {})).toEqual({ ok: false, reason: 'not_running' });
    expect(checkBuild(c, { drive_gear: entry.correctPartId }).ok).toBe(true);
  });

  it('drops a machine with no reachable socket instead of serving a puzzle nobody can solve', () => {
    expect(faultsFromBlueprint({ ...CAROUSEL, sockets: CAROUSEL.sockets.map(({ node: _node, ...s }) => s) }, [])).toEqual([]);
  });
});

describe('400 consecutive days', () => {
  const days = Array.from({ length: 400 }, (_, i) => dayAt(i));

  it('every day is a fair puzzle: broken at the start, fixed by the intended part, a tray with a fix and decoys, every id real', () => {
    for (const day of days) {
      const c = challengeFor(day, SEASON_START);
      const bp = blueprintOf(c);
      const where = `${day} ${c.machine}.${c.faultySocket}`;

      // Ids are real and the sockets are the machine's own repair sockets.
      expect(eligibleMachines(), where).toContain(c.machine);
      expect(c.unlocked, where).toContain(c.faultySocket);
      for (const s of c.unlocked) expect(bp.sockets.some((x) => x.id === s), `${where} unlocked ${s}`).toBe(true);
      expect(c.unlocked, where).toEqual(repairSockets(c.machine));
      for (const p of [c.faultyPartId, ...c.tray.map((t) => t.partId)]) expect(hasPart(p), `${where} part ${p}`).toBe(true);
      expect(new Set(c.tray.map((t) => t.partId)).size, `${where} duplicate tray rows`).toBe(c.tray.length);
      for (const t of c.tray) expect(t.quantity).toBeGreaterThanOrEqual(1);
      expect(c.letter.sender.length).toBeGreaterThan(0);
      expect(c.letter.message.length).toBeGreaterThan(20);

      // Broken at the start: the solver says `runs_wrong`, or the run is shorter than the minimum.
      const broken = rawSolve(c, {});
      expect(broken.status === 'runs_wrong' || (broken.status === 'runs' && broken.runSeconds < (bp.targets.minRunSeconds ?? FALLBACK_MIN_RUN_SECONDS)), `${where} is not broken: ${broken.status}`).toBe(true);
      expect(startAssembly(c)[c.faultySocket]).toBe(c.faultyPartId);
      expect(checkBuild(c, {})).toEqual({ ok: false, reason: 'not_running' });

      // The intended build runs, and its part is in the tray.
      const fix = checkBuild(c, { [c.faultySocket]: fixOf(c) });
      expect(fix.ok, `${where} intended build`).toBe(true);
      if (fix.ok) expect(fix.solve.status).toBe('runs');
      expect(c.tray.map((t) => t.partId), where).toContain(fixOf(c));

      // At least one working fix and at least two decoys.
      const working = c.tray.filter((t) => checkBuild(c, { [c.faultySocket]: t.partId }).ok);
      expect(working.length, `${where} fixes`).toBeGreaterThanOrEqual(1);
      expect(c.tray.length - working.length, `${where} decoys`).toBeGreaterThanOrEqual(2);
    }
  });

  it('serves every fault of the content at least once', () => {
    const served = new Set(days.map((d) => { const c = challengeFor(d, SEASON_START); return `${c.machine}|${c.faultySocket}|${c.faultyPartId}`; }));
    for (const f of allFaults().filter((x) => townOfMachine(x.machine) === 'tockton')) expect(served.has(`${f.machine}|${f.socket}|${f.faultyPartId}`), `${f.machine}.${f.socket}=${f.faultyPartId}`).toBe(true);
  });

  it('its symptom is what the solver gives for the fault', () => {
    for (const day of days.slice(0, 60)) {
      const c = challengeFor(day, SEASON_START);
      const bp = blueprintOf(c);
      const r = rawSolve(c, {});
      if (c.symptom.kind === 'short_runtime') expect(c.symptom.seconds).toBeCloseTo(r.runSeconds, 1);
      else {
        const [node, target] = Object.entries(bp.targets.angularVelocity ?? {})[0];
        expect(c.symptom.ratio).toBeCloseTo(Math.abs(r.angularVelocity[node]) / target, 3);
      }
    }
  });
});
