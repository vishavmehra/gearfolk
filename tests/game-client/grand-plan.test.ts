import { describe, expect, it } from 'vitest';
import { grandView, planGrand, sameView, stageParts, stageViewOf } from '../../src/client/game/grand-plan';
import { planRace } from '../../src/client/game/race-plan';
import { sheetSlots } from '../../src/client/game/race-plan';
import { getBlueprint } from '../../src/shared/content/blueprints';
import type { Assembly } from '../../src/shared/content/blueprints';
import { requirePart } from '../../src/shared/content/parts';
import { GRAND_MACHINE } from '../../src/shared/race/grand';
import { grandChallenge, grandSockets, grandStages, grandStart } from '../../src/shared/race';
import { ALL_REPAIRS, challengeOf } from './fixture';

// The Grand Build as a bench: the plan the touch layer and the stage gate read, and the stage view the plaque shows, on the real Music Box.

const bp = getBlueprint(GRAND_MACHINE)!;
const stages = grandStages();
const challenge = grandChallenge('2026-12-13', '2026-12-06');
const plan = planGrand(challenge, 999, () => true);
const ORDER = grandSockets();

/** The machine with the first `n` big sockets (in stage order) filled with the part the blueprint intends. */
const built = (n: number): Assembly => ({ ...grandStart(), ...Object.fromEntries(ORDER.slice(0, n).map((id) => [id, bp.intended[id]])) });

describe('planGrand', () => {
  it('lays the twelve big parts in the tray, in stage order, with the hardware for the game to seat', () => {
    expect(plan.trayIds).toEqual(ORDER.map((id) => bp.intended[id]));
    expect(plan.build.trayIds).toEqual(plan.trayIds);
    expect(plan.trayParts).toEqual(new Set(challenge.tray.map((t) => t.partId)));
    const hardware = bp.sockets.filter((s) => s.family === 'fastener').map((s) => s.id);
    for (const id of hardware) expect(id in plan.build.fixed, id).toBe(true); // the game seats every pin and screw, as on a repair day
    for (const id of ORDER) expect(id in plan.build.fixed, id).toBe(false); // and none of the twelve
  });

  it('starts with only the hardware seated and nothing locked: every big socket is the player\'s', () => {
    expect(plan.start).toEqual(grandStart());
    expect([...plan.unlocked].sort()).toEqual([...ORDER].sort());
    expect(plan.locked.size).toBe(0);
    expect(plan.build.handBuilt).toBe(true);
    expect(plan.build.seatNow).toEqual([]);
    expect(plan.stages).toEqual(stages);
    for (const part of plan.build.spawnIds) expect(requirePart(part).grab.enabled).toBe(true);
  });

  it('leaves a repair plan without stages, and a repair plan\'s sheet in its own words', () => {
    const repair = planRace(challengeOf(ALL_REPAIRS[0]), 999, () => true);
    expect(repair.stages).toBeUndefined();
    expect(sheetSlots(repair).length).toBeGreaterThan(0);
  });

  it('gives a big part whose socket the housing does not carry to the game, and leaves it out of the tray', () => {
    const missing = 'comb';
    const partial = planGrand(challenge, 999, (id) => id !== missing);
    expect(missing in partial.build.fixed).toBe(true);
    expect(partial.trayIds).toHaveLength(11);
    expect(partial.trayIds).not.toContain(bp.intended[missing]);
  });

  it('refuses a challenge that is not a Grand Build, naming the day', () => {
    const { grand: _grand, ...repair } = challenge;
    void _grand;
    expect(() => planGrand(repair, 999, () => true)).toThrow(/2026-12-13/);
    expect(() => planGrand({ ...challenge, machine: 'no_such_machine' as typeof challenge.machine }, 999, () => true)).toThrow(/not a Grand Build/);
  });
});

describe('stageViewOf: how the plaque reads', () => {
  it('opens at stage 1 of 7 with the frame\'s two brackets armed and no pip done', () => {
    const v = stageViewOf(bp, stages, built(0));
    expect(v).toMatchObject({ stage: 1, total: 7, id: 'frame', title: 'the frame', done: 0, count: 2, complete: false });
    expect(v.armed).toEqual(['bracket_left', 'bracket_right']);
    expect(v.pips).toEqual(['open', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
  });

  it('counts the parts of the open stage that are in, and moves to the next stage when it is whole', () => {
    expect(stageViewOf(bp, stages, built(1))).toMatchObject({ stage: 1, done: 1, count: 2 });
    const next = stageViewOf(bp, stages, built(2));
    expect(next).toMatchObject({ stage: 2, id: 'governor_end', done: 0 });
    expect(next.pips.slice(0, 2)).toEqual(['done', 'open']);
  });

  it('never leaves the player without a socket to go to until the machine is whole, and never skips a stage', () => {
    let last = 1;
    for (let n = 0; n < ORDER.length; n++) {
      const v = stageViewOf(bp, stages, built(n));
      expect(v.complete, `${n} in`).toBe(false);
      expect(v.armed.length, `${n} in: something is armed`).toBeGreaterThan(0);
      expect(v.armed, `${n} in: the next socket in order is open`).toContain(ORDER[n]);
      expect(v.stage - last, `${n} in`).toBeGreaterThanOrEqual(0);
      expect(v.stage - last, `${n} in`).toBeLessThanOrEqual(1);
      last = v.stage;
    }
    const whole = stageViewOf(bp, stages, built(ORDER.length));
    expect(whole).toMatchObject({ complete: true, stage: 7, total: 7, armed: [] });
    expect(whole.pips).toEqual(Array(7).fill('done'));
  });

  it('opens each stage once: seven stage numbers in all, each from the build order', () => {
    const seen = new Set<number>();
    for (let n = 0; n <= ORDER.length; n++) seen.add(stageViewOf(bp, stages, built(n)).stage);
    expect([...seen]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('keeps each part id to one stage, so a part is told apart by its stage (the two brackets are both the frame\'s)', () => {
    const lists = stageParts(bp, stages);
    expect(lists).toHaveLength(7);
    expect(lists.flat()).toEqual(ORDER.map((id) => bp.intended[id]));
    const stagesOf = new Map<string, Set<number>>();
    lists.forEach((ids, i) => ids.forEach((id) => stagesOf.set(id, (stagesOf.get(id) ?? new Set<number>()).add(i))));
    expect(stagesOf.size).toBe(11); // twelve parts, two of them the same bracket
    for (const [id, at] of stagesOf) expect(at.size, id).toBe(1);
  });

  it('is null for a repair plan and the view for a Grand Build plan', () => {
    expect(grandView(planRace(challengeOf(ALL_REPAIRS[0]), 999, () => true), {})).toBeNull();
    expect(grandView(plan, built(0))).toEqual(stageViewOf(bp, stages, built(0)));
  });
});

describe('sameView', () => {
  const a = stageViewOf(bp, stages, built(0));

  it('is the same when stage, progress and armed sockets are the same, and nothing else says otherwise', () => {
    expect(sameView(a, stageViewOf(bp, stages, built(0)))).toBe(true);
    expect(sameView(null, null)).toBe(true);
    expect(sameView(a, a)).toBe(true);
  });

  it('is different after a part goes in, after a stage opens, and against nothing', () => {
    expect(sameView(a, stageViewOf(bp, stages, built(1)))).toBe(false);
    expect(sameView(stageViewOf(bp, stages, built(1)), stageViewOf(bp, stages, built(2)))).toBe(false);
    expect(sameView(a, null)).toBe(false);
    expect(sameView(undefined, a)).toBe(false);
  });
});
