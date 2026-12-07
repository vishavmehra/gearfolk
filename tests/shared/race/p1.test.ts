import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../../../src/shared/content/blueprints';
import { getPart, MODEL_PATHS, requirePart } from '../../../src/shared/content/parts';
import type { DayKey } from '../../../src/shared/api';
import { DECOR_ITEMS, FLOURISH_ANCHORS, ORIGINALITY_MAX, STYLE_MAX } from '../../../src/shared/lists';
import {
  allFaults,
  challengeFor,
  checkBuild,
  classifyTray,
  eligibleMachines,
  fingerprint,
  flourishAnchors,
  grandBuildScore,
  isRareBuild,
  originalityPoints,
  repairSockets,
  saboteurOptions,
  startAssembly,
  stylePoints,
  validateSaboteur,
} from '../../../src/shared/race';
import { challengeOnFault } from '../../../src/shared/race/challenge';
import { CROWDED_EXTRA } from '../../../src/shared/race/conditions';
import { partPools } from '../../../src/shared/race/faults';
import { GRAND_FAST_MS, GRAND_SLOW_MS } from '../../../src/shared/race/p1';
import { dayAt, rawSolve, SEASON_START } from './helpers';

const SATURDAY: DayKey = '2026-12-05';
const days = Array.from({ length: 400 }, (_, i) => dayAt(i));

describe('the 18- and 22-tooth gears (P1.1)', () => {
  it('follow the convention of the spur gears: id, family, module token, GLB path, and a grab radius of the tip radius floored to 0.1 mm', () => {
    for (const teeth of [18, 22]) {
      const id = `gear_spur_${teeth}_m1_brass`;
      const def = requirePart(id);
      expect(def.family).toBe('spur_gear');
      expect(def.mechanical).toEqual({ toothCount: teeth, module: requirePart('gear_spur_20_m1_brass').mechanical?.module });
      expect(def.visual).toEqual({ assetId: `gear_spur_${teeth}_m1`, finish: 'Mat_AgedBrass', scale: 1 });
      expect(MODEL_PATHS[`gear_spur_${teeth}_m1`]).toBe(`shared/spur_gear/gear_spur_${teeth}_m1.glb`);
      expect(def.grab.enabled).toBe(true);
      expect(def.grab.colliderRadius).toBeCloseTo(Math.floor(1.25 * (teeth + 1.7) * 10) / 10 / 1000, 6);
    }
    // The same rule reproduces the radii of the gears that were already there.
    for (const teeth of [10, 12, 16, 20, 24]) expect(getPart(`gear_spur_${teeth}_m1_brass`)?.grab.colliderRadius).toBeCloseTo(Math.floor(1.25 * (teeth + 1.7) * 10) / 10 / 1000, 6);
  });

  it('are accepted by the gear sockets, and are faults or near-fixes, never silently ignored', () => {
    const bp = getBlueprint('music_box')!;
    expect(bp.sockets.find((s) => s.id === 'cylinder_wheel')?.acceptedPartIds).toEqual(expect.arrayContaining(['gear_spur_18_m1_brass', 'gear_spur_22_m1_brass']));
    expect(allFaults()).toContainEqual(expect.objectContaining({ machine: 'music_box', socket: 'cylinder_wheel', faultyPartId: 'gear_spur_18_m1_brass' }));
    expect(allFaults().some((f) => f.machine === 'music_box' && f.socket === 'cylinder_wheel' && f.faultyPartId === 'gear_spur_22_m1_brass')).toBe(false); // it runs: a near-fix
  });
});

describe('classifyTray', () => {
  it('labels every part of every one of 400 days: one exact (the intended part), near = runs in band, wrong = does not run', () => {
    let nears = 0;
    for (const day of days) {
      const c = challengeFor(day, SEASON_START);
      const bp = getBlueprint(c.machine)!;
      const classes = classifyTray(c);
      const where = `${day} ${c.machine}.${c.faultySocket}`;
      expect(Object.keys(classes).sort(), where).toEqual(c.tray.map((t) => t.partId).sort());
      const exact = c.tray.filter((t) => classes[t.partId] === 'exact');
      expect(exact.map((t) => t.partId), `${where} exact`).toEqual([bp.intended[c.faultySocket]]);
      for (const t of c.tray) {
        const runs = checkBuild(c, { [c.faultySocket]: t.partId });
        expect(classes[t.partId] !== 'wrong', `${where} ${t.partId}`).toBe(runs.ok);
        if (classes[t.partId] === 'near') {
          nears++;
          // In band but not on target: the speed is inside the tolerance and is not the intended build's.
          const intended = rawSolve(c, { [c.faultySocket]: bp.intended[c.faultySocket] });
          expect(runs.ok && runs.solve.status === 'runs' && JSON.stringify(runs.solve.angularVelocity) !== JSON.stringify(intended.angularVelocity), `${where} ${t.partId} near`).toBe(true);
        }
      }
      expect(c.tray.filter((t) => classes[t.partId] === 'wrong').length, `${where} decoys`).toBeGreaterThanOrEqual(2);
    }
    expect(nears).toBeGreaterThan(0);
  });

  it('finds the 22-tooth gear as a near-fix on the two sockets where it runs in band (Music Box cylinder, Windmill 24-tooth) and the 18 as a wrong part', () => {
    const seen = new Set<string>();
    for (const day of days) {
      const c = challengeFor(day, SEASON_START);
      const classes = classifyTray(c);
      const key = `${c.machine}.${c.faultySocket}`;
      if (key === 'music_box.cylinder_wheel' || key === 'windmill.gear_24') {
        seen.add(key);
        expect(classes['gear_spur_22_m1_brass'], `${day} ${key}`).toBe('near');
        if ('gear_spur_18_m1_brass' in classes) expect(classes['gear_spur_18_m1_brass']).toBe('wrong');
      } else expect(Object.values(classes).includes('near'), `${day} ${key} has no near-fix`).toBe(false);
    }
    expect([...seen].sort()).toEqual(['music_box.cylinder_wheel', 'windmill.gear_24']);
  });

  it('puts the nearest misses in a weekend tray: the harder day holds more decoys, and the closest ones come first', () => {
    const wk = days.map((d) => challengeFor(d, SEASON_START));
    const weekend = wk.filter((c) => [0, 6].includes(new Date(`${c.day}T00:00:00Z`).getUTCDay()));
    const weekday = wk.filter((c) => !weekend.includes(c));
    const decoys = (c: (typeof wk)[number]): number => Object.values(classifyTray(c)).filter((k) => k === 'wrong').length;
    for (const c of weekday) expect(decoys(c), c.day).toBe(c.condition === 'crowded_tray' ? 2 + CROWDED_EXTRA : 2); // a Crowded tray (a weekday condition) adds its decoys
    for (const c of weekend) expect(decoys(c), c.day).toBeGreaterThanOrEqual(2);
    expect(Math.max(...weekend.map(decoys))).toBe(4);
    // The decoys a weekend tray takes from the parts that fit the socket are the ones that miss by the least.
    let compared = 0;
    for (const c of weekend) {
      const bp = getBlueprint(c.machine)!;
      const fault = allFaults().find((f) => f.machine === c.machine && f.socket === c.faultySocket && f.faultyPartId === c.faultyPartId)!;
      if (fault.decoys) continue; // an author's own decoys come first, whatever they miss by
      const { fitting } = partPools(bp, fault, c.unlocked);
      const inTray = new Set(c.tray.map((t) => t.partId));
      const taken = fitting.filter((f) => inTray.has(f.partId)).map((f) => f.off);
      const left = fitting.filter((f) => !inTray.has(f.partId)).map((f) => f.off);
      if (taken.length > 0 && left.length > 0) {
        compared++;
        expect(Math.max(...taken), c.day).toBeLessThanOrEqual(Math.min(...left));
      }
    }
    expect(compared).toBeGreaterThan(10);
  });
});

describe('originalityPoints and isRareBuild', () => {
  it('scores the share of finishers who did not build it, whole numbers from 0 to 100', () => {
    expect(originalityPoints(1, 1)).toBe(0);
    expect(originalityPoints(5, 10)).toBe(50);
    expect(originalityPoints(1, 10)).toBe(90);
    expect(originalityPoints(10, 10)).toBe(0);
    expect(originalityPoints(1, 1000)).toBe(100);
    expect(originalityPoints(71, 100)).toBe(29); // the exact fix everyone found
    expect(originalityPoints(18, 100)).toBe(82); // the rare 22-tooth gear
  });

  it('is never more for a commoner build, and stays in range for any input', () => {
    for (const total of [1, 2, 3, 7, 50, 1000]) {
      let last = ORIGINALITY_MAX + 1;
      for (let count = 1; count <= total; count++) {
        const p = originalityPoints(count, total);
        expect(Number.isInteger(p) && p >= 0 && p <= ORIGINALITY_MAX, `${count}/${total}`).toBe(true);
        expect(p).toBeLessThanOrEqual(last);
        last = p;
      }
    }
    for (const [a, b] of [[0, 0], [0, 5], [-3, 5], [9, 5], [Number.NaN, 4], [2, Number.NaN], [Infinity, Infinity], [1.9, 4.2]] as const) {
      const p = originalityPoints(a, b);
      expect(Number.isInteger(p) && p >= 0 && p <= ORIGINALITY_MAX, `${a}/${b}`).toBe(true);
    }
  });

  it('calls a build rare when at most a third of at least three finishers share it', () => {
    expect(isRareBuild(1, 1)).toBe(false);
    expect(isRareBuild(1, 2)).toBe(false);
    expect(isRareBuild(1, 3)).toBe(true);
    expect(isRareBuild(2, 3)).toBe(false);
    expect(isRareBuild(3, 9)).toBe(true);
    expect(isRareBuild(4, 9)).toBe(false);
    expect(isRareBuild(1, 100)).toBe(true);
    expect(isRareBuild(100, 100)).toBe(false);
    expect(isRareBuild(Number.NaN, 10)).toBe(true); // a count that is not a count is 1
    expect(isRareBuild(1, Number.NaN)).toBe(false);
  });
});

describe('stylePoints (P1.2)', () => {
  const anchors = flourishAnchors('music_box');
  const [a, b, c] = anchors;

  it('has the contracted anchors and puts decor in the fingerprint', () => {
    expect(anchors).toHaveLength(FLOURISH_ANCHORS);
    expect(new Set(anchors).size).toBe(FLOURISH_ANCHORS);
    const build = { cylinder_wheel: 'gear_spur_20_m1_brass' };
    expect(fingerprint(build, { [a]: 'bell' })).not.toBe(fingerprint(build));
    expect(fingerprint(build, { [a]: 'bell' })).not.toBe(fingerprint(build, { [a]: 'bow' }));
    expect(fingerprint(build, { [b]: 'bell', [a]: 'bow' })).toBe(fingerprint(build, { [a]: 'bow', [b]: 'bell' }));
  });

  it('scores nothing for no flourishes, more for more, and more for variety, up to 50', () => {
    const [x, y, z] = DECOR_ITEMS.map((d) => d.id);
    expect(stylePoints(undefined, anchors)).toBe(0);
    expect(stylePoints({}, anchors)).toBe(0);
    const one = stylePoints({ [a]: x }, anchors);
    const two = stylePoints({ [a]: x, [b]: y }, anchors);
    const three = stylePoints({ [a]: x, [b]: y, [c]: z }, anchors);
    const threeAlike = stylePoints({ [a]: x, [b]: x, [c]: x }, anchors);
    expect(three).toBe(STYLE_MAX);
    expect(0 < one && one < two && two < three).toBe(true);
    expect([one, two, three, threeAlike]).toEqual([17, 33, 50, 33]);
    for (const p of [one, two, three, threeAlike]) expect(Number.isInteger(p) && p <= STYLE_MAX).toBe(true);
  });

  it('scores nothing for a key that is not an anchor or a value that is not a decor item', () => {
    const [x] = DECOR_ITEMS.map((d) => d.id);
    expect(stylePoints({ nope: x }, anchors)).toBe(0);
    expect(stylePoints({ [a]: 'a free text value' }, anchors)).toBe(0);
    expect(stylePoints({ [a]: x, nope: x, [b]: 'nope' }, anchors)).toBe(stylePoints({ [a]: x }, anchors));
    expect(stylePoints({ constructor: x, toString: x } as Record<string, string>, anchors)).toBe(0);
    expect(stylePoints(null as never, anchors)).toBe(0);
    expect(stylePoints([x] as never, anchors)).toBe(0);
    expect(stylePoints({ [a]: x }, [])).toBe(0);
    expect(stylePoints({ [a]: x }, [a, a])).toBe(STYLE_MAX); // an anchor listed twice is still one anchor
  });
});

describe('Saboteur Saturday (P2)', () => {
  const options = saboteurOptions();

  it('lists, from the content, every machine with a repairable socket, its repair sockets and the wrong parts each may hold', () => {
    expect(options.map((o) => o.machine)).toEqual(eligibleMachines());
    for (const o of options) {
      const bp = getBlueprint(o.machine)!;
      expect(o.sockets.map((s) => s.socket)).toEqual(repairSockets(o.machine));
      for (const s of o.sockets) {
        const accepted = bp.sockets.find((x) => x.id === s.socket)!.acceptedPartIds!;
        expect(s.partIds.length, `${o.machine}.${s.socket}`).toBeGreaterThan(0);
        expect(new Set(s.partIds).size).toBe(s.partIds.length);
        for (const p of s.partIds) {
          expect(accepted, p).toContain(p);
          expect(p, `${o.machine}.${s.socket} lists its own fix`).not.toBe(bp.intended[s.socket]);
          expect(getPart(p)?.grab.enabled).toBe(true);
        }
      }
    }
    expect(JSON.stringify(saboteurOptions())).toBe(JSON.stringify(options)); // deterministic
  });

  it('proves every listed design with the solver: a fault the game can serve, or "runs_fine" for a part that only looks wrong', () => {
    let proved = 0;
    for (const o of options) {
      for (const s of o.sockets) {
        for (const partId of s.partIds) {
          const design = { machine: o.machine, socket: s.socket, partId };
          const where = `${o.machine}.${s.socket}=${partId}`;
          const check = validateSaboteur(design, SATURDAY, SEASON_START);
          if (!check.ok) {
            expect(check.reason, where).toBe('runs_fine');
            expect(rawSolve({ machine: o.machine, faultySocket: s.socket, faultyPartId: s.socket } as never, { [s.socket]: partId }).status, where).toBe('runs');
            continue;
          }
          proved++;
          const { fault, challenge: c } = check;
          expect(fault).toMatchObject({ machine: o.machine, socket: s.socket, faultyPartId: partId });
          expect(c).toMatchObject({ day: SATURDAY, machine: o.machine, faultySocket: s.socket, faultyPartId: partId, unlocked: repairSockets(o.machine), symptom: fault.symptom });
          expect(startAssembly(c)[s.socket], where).toBe(partId);
          expect(checkBuild(c, {}), where).toEqual({ ok: false, reason: 'not_running' }); // broken at the start
          const classes = classifyTray(c);
          expect(Object.values(classes).filter((k) => k === 'exact'), where).toHaveLength(1);
          expect(Object.values(classes).filter((k) => k === 'wrong').length, `${where} decoys`).toBeGreaterThanOrEqual(2);
          expect(checkBuild(c, { [s.socket]: getBlueprint(o.machine)!.intended[s.socket] }).ok, where).toBe(true);
          expect(c.letter.message.length).toBeGreaterThan(20);
          expect(c).toEqual(challengeOnFault(SATURDAY, SEASON_START, fault, allFaults().filter((f) => f.machine === o.machine))); // same inputs, same challenge
        }
      }
    }
    expect(proved).toBeGreaterThan(30);
  });

  it('refuses a design that is not on the lists: an unknown machine, socket or part, or a shape that is not a design', () => {
    const good = { machine: 'music_box' as const, socket: 'cylinder_wheel', partId: 'gear_spur_24_m1_brass' };
    expect(validateSaboteur(good, SATURDAY, SEASON_START).ok).toBe(true);
    const bad = (d: unknown) => validateSaboteur(d as never, SATURDAY, SEASON_START);
    expect(bad({ ...good, machine: 'tower_of_babel' })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad({ ...good, socket: 'no_such_socket' })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad({ ...good, partId: 'no_such_part' })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad({ ...good, partId: 'spring_worn_brass' })).toEqual({ ok: false, reason: 'unknown' }); // real, but the socket does not take it
    expect(bad({ ...good, partId: 'constructor' })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad({ ...good, socket: 7 })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad({ ...good, partId: undefined })).toEqual({ ok: false, reason: 'unknown' });
    expect(bad(null)).toEqual({ ok: false, reason: 'unknown' });
    expect(bad('music_box')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('refuses a socket a hand cannot repair as "unreachable", and a part that does not break the machine as "runs_fine"', () => {
    const bp = getBlueprint('music_box')!;
    const hidden = bp.sockets.map((s) => s.id).find((id) => !repairSockets('music_box').includes(id) && bp.sockets.find((s) => s.id === id)!.family === 'spur_gear')!;
    expect(hidden).toBeDefined(); // the governor wheel: a gear, but not one the game lets a hand take out
    expect(validateSaboteur({ machine: 'music_box', socket: hidden, partId: 'gear_spur_24_m1_brass' }, SATURDAY, SEASON_START)).toEqual({ ok: false, reason: 'unreachable' });
    expect(validateSaboteur({ machine: 'music_box', socket: 'cylinder_wheel', partId: 'gear_spur_22_m1_brass' }, SATURDAY, SEASON_START)).toEqual({ ok: false, reason: 'runs_fine' }); // in band
    expect(validateSaboteur({ machine: 'music_box', socket: 'cylinder_wheel', partId: 'gear_spur_20_m1_brass' }, SATURDAY, SEASON_START)).toEqual({ ok: false, reason: 'runs_fine' }); // the fix itself
    expect(validateSaboteur({ machine: 'windmill', socket: 'gear_24', partId: 'gear_spur_22_m1_brass' }, SATURDAY, SEASON_START)).toEqual({ ok: false, reason: 'runs_fine' });
  });

  it('makes a Saturday tray that is as hard as a weekend one, and a different day is a different tray of the same puzzle', () => {
    const design = { machine: 'music_box' as const, socket: 'cylinder_wheel', partId: 'gear_spur_18_m1_brass' };
    const sat = validateSaboteur(design, SATURDAY, SEASON_START);
    const tue = validateSaboteur(design, '2026-12-01', SEASON_START);
    if (!sat.ok || !tue.ok) throw new Error('the design should be provable');
    const wrong = (c: typeof sat.challenge) => Object.values(classifyTray(c)).filter((k) => k === 'wrong').length;
    expect(wrong(sat.challenge)).toBe(4);
    expect(wrong(tue.challenge)).toBe(2);
    expect(sat.challenge.faultyPartId).toBe(tue.challenge.faultyPartId);
    expect(sat.challenge.tray.map((t) => t.partId)).toContain('gear_spur_22_m1_brass'); // the near-fix is in the tray
  });
});

describe('grandBuildScore (P2)', () => {
  const full = { machine: 'music_box' as const, stages: 7, stagesDone: 7, ms: GRAND_FAST_MS, swaps: 0, helper: false };

  it('gives 800 for a clean, fast, complete build, as a practice card whose rows add up', () => {
    const card = grandBuildScore(full);
    expect(card).toEqual({ fix: 300, speed: 250, precision: 150, thrift: 100, total: 800, ms: GRAND_FAST_MS, ranked: false, practice: true });
  });

  it('loses speed along the clock, thrift to swaps and the Helper, and every row for stages not done', () => {
    expect(grandBuildScore({ ...full, ms: GRAND_SLOW_MS }).speed).toBe(0);
    expect(grandBuildScore({ ...full, ms: (GRAND_FAST_MS + GRAND_SLOW_MS) / 2 }).speed).toBe(125);
    expect(grandBuildScore({ ...full, ms: 1 }).speed).toBe(250);
    expect(grandBuildScore({ ...full, swaps: 1 }).thrift).toBe(100); // one swap is free, as on a repair day
    expect(grandBuildScore({ ...full, swaps: 4 }).thrift).toBe(55);
    expect(grandBuildScore({ ...full, swaps: 99 }).thrift).toBe(0);
    expect(grandBuildScore({ ...full, helper: true }).thrift).toBe(60);
    const half = grandBuildScore({ ...full, stagesDone: 3 });
    expect(half).toMatchObject({ fix: 129, speed: 107, precision: 64, thrift: 100 });
    expect(half.total).toBe(half.fix + half.speed + half.precision + half.thrift);
    expect(grandBuildScore({ ...full, stagesDone: 0 })).toMatchObject({ fix: 0, speed: 0, precision: 0, thrift: 0, total: 0 });
  });

  it('is whole numbers within 0-800 for any input, and a machine with no blueprint earns nothing', () => {
    for (const input of [
      { ...full, stagesDone: 99 },
      { ...full, stagesDone: -4 },
      { ...full, stages: 0 },
      { ...full, ms: Number.NaN, swaps: Number.NaN },
      { ...full, ms: -5, stages: 2.9, stagesDone: 1.5 },
      { ...full, ms: Number.POSITIVE_INFINITY },
    ]) {
      const c = grandBuildScore(input);
      expect(Object.values({ fix: c.fix, speed: c.speed, precision: c.precision, thrift: c.thrift, total: c.total }).every((n) => Number.isInteger(n) && n >= 0), JSON.stringify(input)).toBe(true);
      expect(c.total).toBeLessThanOrEqual(800);
      expect(c.total).toBe(c.fix + c.speed + c.precision + c.thrift);
    }
    expect(grandBuildScore({ ...full, stagesDone: 99 }).fix).toBe(300);
    expect(grandBuildScore({ ...full, machine: 'nowhere' as never }).total).toBe(0);
  });
});
