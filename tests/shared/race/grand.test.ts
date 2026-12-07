import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../../../src/shared/content/blueprints';
import { GRAND_MACHINE } from '../../../src/shared/race/grand';
import {
  GRAND_LETTER,
  GRAND_TASK,
  checkGrandBuild,
  grandChallenge,
  grandSockets,
  grandStages,
  grandStagesDone,
  grandStart,
  isGrandBuildDay,
  stageTitle,
} from '../../../src/shared/race';

// The Sunday Grand Build's pure core: which days it is, what the seven stages are, what a finish must name.

const bp = getBlueprint(GRAND_MACHINE)!;
const WHOLE: Record<string, string> = Object.fromEntries(grandSockets().map((id) => [id, bp.intended[id]]));
const day = '2026-12-13';
const challenge = grandChallenge(day, '2026-12-06');

describe('isGrandBuildDay', () => {
  it('is every UTC Sunday and no other day', () => {
    for (const sunday of ['2026-12-06', '2026-12-13', '2026-12-20', '2027-01-03']) expect(isGrandBuildDay(sunday), sunday).toBe(true);
    for (const other of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']) expect(isGrandBuildDay(other), other).toBe(false);
  });

  it('is false for anything that is not a date', () => {
    for (const bad of ['', 'Sunday', '2026-13-01', '2026-12-6', '12/13/2026', 'x'.repeat(40)]) expect(isGrandBuildDay(bad), bad).toBe(false);
  });
});

describe('the seven stages of the Music Box', () => {
  const plan = grandStages();

  it('are seven, in the blueprint\'s order, each with something for the player to place', () => {
    expect(plan.stages).toHaveLength(7);
    expect(plan.stages.map((s) => s.id)).toEqual(['frame', 'governor_end', 'cylinder', 'drive_end', 'comb', 'governor', 'power']);
    for (const stage of plan.stages) expect(stage.byHand.length, stage.id).toBeGreaterThan(0);
  });

  it('give the player twelve sockets in all, each socket in one stage only', () => {
    const sockets = grandSockets();
    expect(sockets).toHaveLength(12);
    expect(new Set(sockets).size).toBe(12);
  });

  it('never hand the hardware to the player: pins and screws are the game\'s', () => {
    const hardware = new Set(bp.sockets.filter((s) => s.family === 'fastener').map((s) => s.id));
    expect(hardware.size).toBeGreaterThan(0);
    for (const id of grandSockets()) expect(hardware.has(id), id).toBe(false);
  });

  it('each have a name for the plaque, in the town\'s lower case', () => {
    for (const stage of plan.stages) {
      const title = stageTitle(stage.id, stage.name);
      expect(title, stage.id).toMatch(/^the [a-z ]+$/);
    }
    expect(stageTitle('no_such_stage', 'The Odd One')).toBe('the odd one');
  });

  it('start with the hardware seated and every big socket empty', () => {
    const start = grandStart();
    expect(Object.keys(start).sort()).toEqual(bp.sockets.filter((s) => s.family === 'fastener').map((s) => s.id).sort());
    for (const id of grandSockets()) expect(start[id], id).toBeUndefined();
  });
});

describe('grandChallenge', () => {
  it('is the Music Box for every day, with all twelve sockets and parts, and no fault', () => {
    expect(challenge.machine).toBe(GRAND_MACHINE);
    expect(challenge.grand).toEqual({ stages: 7 });
    expect(challenge.unlocked).toEqual(grandSockets());
    expect(challenge.tray.reduce((n, t) => n + t.quantity, 0)).toBe(12);
    expect(challenge.letter).toEqual(GRAND_LETTER);
    expect(challenge.letter.message).toContain('Grand Build Sunday');
    expect(GRAND_TASK).toMatch(/seven stages/);
  });

  it('is the same on every call and counts the season day from the season start', () => {
    expect(grandChallenge(day, '2026-12-06')).toEqual(challenge);
    expect(challenge.seasonDay).toBe(8);
    expect(grandChallenge('2026-12-06', '2026-12-06').seasonDay).toBe(1);
  });

  it('has a tray that is exactly what the sockets take: each part as often as the blueprint intends it', () => {
    const wanted = new Map<string, number>();
    for (const id of challenge.unlocked) wanted.set(bp.intended[id], (wanted.get(bp.intended[id]) ?? 0) + 1);
    expect(new Map(challenge.tray.map((t) => [t.partId, t.quantity]))).toEqual(wanted);
  });

  it('keeps the copy free of links and of anything the town would not say', () => {
    for (const text of [GRAND_LETTER.message, GRAND_TASK]) {
      expect(text).not.toMatch(/https?:|www\.|\.com/i);
    }
  });
});

describe('checkGrandBuild', () => {
  it('accepts the whole machine, solved by the real solver', () => {
    const r = checkGrandBuild(challenge, WHOLE);
    expect(r.ok).toBe(true);
    expect(r.ok && r.solve).toBeTruthy();
  });

  it('refuses a machine with a stage left out: it is not whole', () => {
    const { arbor: _arbor, ...rest } = WHOLE;
    void _arbor;
    expect(checkGrandBuild(challenge, rest)).toEqual({ ok: false, reason: 'not_running' });
    expect(checkGrandBuild(challenge, {})).toEqual({ ok: false, reason: 'not_running' });
  });

  it('refuses a socket that is not one of the day\'s: hardware, or one the machine does not have', () => {
    const hardware = bp.sockets.find((s) => s.family === 'fastener')!.id;
    expect(checkGrandBuild(challenge, { ...WHOLE, [hardware]: bp.intended[hardware] })).toEqual({ ok: false, reason: 'socket' });
    expect(checkGrandBuild(challenge, { ...WHOLE, nowhere: 'shaft_short_brass' })).toEqual({ ok: false, reason: 'socket' });
  });

  it('refuses a part the tray does not hold, or the socket does not take', () => {
    expect(checkGrandBuild(challenge, { ...WHOLE, arbor: 'no_such_part' })).toEqual({ ok: false, reason: 'part' });
    expect(checkGrandBuild(challenge, { ...WHOLE, arbor: 'spring_worn_brass' })).toEqual({ ok: false, reason: 'part' });
    expect(checkGrandBuild(challenge, { ...WHOLE, governor: 'bracket_support_brass' })).toEqual({ ok: false, reason: 'part' });
  });

  it('refuses more of a part than the tray holds: one gear used in two sockets that both take it', () => {
    const governorGear = bp.intended.governor_wheel;
    expect(challenge.tray.find((t) => t.partId === governorGear)?.quantity).toBe(1);
    expect(bp.sockets.find((s) => s.id === 'cylinder_wheel')?.acceptedPartIds).toContain(governorGear); // so only the count refuses it
    expect(checkGrandBuild(challenge, { ...WHOLE, cylinder_wheel: governorGear })).toEqual({ ok: false, reason: 'quantity' });
  });

  it('refuses a build on a day that is not a Grand Build, and a build that is not an object', () => {
    const { grand: _grand, ...repair } = challenge;
    void _grand;
    expect(checkGrandBuild(repair, WHOLE)).toEqual({ ok: false, reason: 'socket' });
    expect(checkGrandBuild(challenge, [] as unknown as Record<string, string>)).toEqual({ ok: false, reason: 'socket' });
    expect(checkGrandBuild(challenge, null as unknown as Record<string, string>)).toEqual({ ok: false, reason: 'socket' });
  });
});

describe('grandStagesDone', () => {
  it('counts a stage when every one of its sockets holds the part the blueprint intends', () => {
    expect(grandStagesDone(WHOLE)).toBe(7);
    expect(grandStagesDone({})).toBe(0);
    const { arbor: _arbor, ...rest } = WHOLE;
    void _arbor;
    expect(grandStagesDone(rest)).toBe(6);
  });

  it('counts a stage as not done when a part of it sits in the wrong socket', () => {
    const sockets = grandSockets();
    const wrong = { ...WHOLE, [sockets[0]]: bp.intended.arbor };
    expect(grandStagesDone(wrong)).toBeLessThan(7);
  });
});
