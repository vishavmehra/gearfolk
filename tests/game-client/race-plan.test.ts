import { describe, expect, it } from 'vitest';
import { finishBuild, planRace, repairOf, sheetSlots } from '../../src/client/game/race-plan';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { requirePart } from '../../src/shared/content/parts';
import { REPAIRS } from '../../src/shared/game/content';
import { challengeFor } from '../../src/shared/race';
import { ALL_REPAIRS, challengeOf } from './fixture';

// The challenge becomes a bench: for each of the seven repair sockets, the machine starts faulty, only the challenge's sockets are free, and the tray is the generator's.

describe.each(ALL_REPAIRS)('planRace(%s)', (id) => {
  const challenge = challengeOf(id);
  const repair = REPAIRS[id];
  const blueprint = getBlueprint(challenge.machine);
  const plan = planRace(challenge, 999, () => true);

  it('starts the machine with the faulty part in the faulty socket and every other part as the blueprint intends', () => {
    expect(blueprint).toBeDefined();
    expect(plan.faultySocket).toBe(challenge.faultySocket);
    expect(plan.start[challenge.faultySocket]).toBe(challenge.faultyPartId);
    for (const [socket, part] of Object.entries(blueprint!.intended)) if (socket !== challenge.faultySocket) expect(plan.start[socket], socket).toBe(part);
  });

  it('frees only the challenge sockets and locks every other seated part', () => {
    expect([...plan.unlocked].sort()).toEqual([...challenge.unlocked].sort());
    expect(plan.unlocked.has(challenge.faultySocket)).toBe(true);
    for (const socket of plan.locked) expect(plan.unlocked.has(socket), socket).toBe(false);
    expect(new Set([...plan.locked, ...plan.unlocked].filter((s) => plan.start[s] !== undefined))).toEqual(new Set(Object.keys(plan.start)));
  });

  it('puts the generator tray on the bench, one entry per piece, and holds the fix', () => {
    expect(plan.trayIds).toContain(repair.correctPartId);
    expect(plan.trayIds).toHaveLength(challenge.tray.reduce((n, t) => n + t.quantity, 0));
    expect(plan.build.trayIds).toEqual(plan.trayIds);
    expect(plan.build.handBuilt).toBe(true);
    expect(plan.trayParts).toEqual(new Set(challenge.tray.map((t) => t.partId)));
  });

  it('spawns only the pinchable tray parts and what the game seats now', () => {
    for (const part of plan.trayIds) if (requirePart(part).grab.enabled) expect(plan.build.spawnIds).toContain(part);
    for (const [, part] of plan.build.seatNow) expect(plan.build.spawnIds).toContain(part);
  });

  it('seats nothing on a socket the start does not hold, and never the fix itself', () => {
    for (const [socket, part] of plan.build.seatNow) {
      expect(plan.start[socket], socket).toBe(part);
    }
    expect(plan.build.seatNow.some(([socket, part]) => socket === challenge.faultySocket && part === repair.correctPartId)).toBe(false);
  });

  it('claims nothing in the finish request until a socket changes, then names only that socket', () => {
    expect(finishBuild(plan, plan.start)).toEqual({});
    const fixed = { ...plan.start, [challenge.faultySocket]: repair.correctPartId };
    expect(finishBuild(plan, fixed)).toEqual({ [challenge.faultySocket]: repair.correctPartId });
  });

  it('never names a locked socket, even when its part differs', () => {
    const locked = [...plan.locked].find((s) => plan.start[s] !== undefined);
    if (locked === undefined) return;
    const tampered = { ...plan.start, [locked]: repair.correctPartId };
    expect(Object.keys(finishBuild(plan, tampered))).not.toContain(locked);
  });

  it('does not tell the player the fix: the faulty socket is named by its role, never by the part that belongs there', () => {
    const slots = sheetSlots(plan);
    const slot = slots.find((s) => s.id === challenge.faultySocket);
    expect(slot).toBeDefined();
    expect(slot!.label).not.toBe(requirePart(repair.correctPartId).name);
    expect(slots.some((s) => plan.blueprint.sockets.find((b) => b.id === s.id)?.family === 'fastener')).toBe(false);
  });
});

describe('repairOf and planRace errors', () => {
  const challenge = challengeOf('worn_spring');

  it('turns a challenge into the repair planBuild takes', () => {
    const repair = repairOf(challenge, getBlueprint(challenge.machine)!);
    expect(repair.blueprintId).toBe('music_box');
    expect(repair.faultyPartId).toBe(challenge.faultyPartId);
    expect(repair.correctPartId).toBe('spring_standard_brass');
  });

  it('names the day when the machine is unknown', () => {
    expect(() => planRace({ ...challenge, machine: 'no_such_machine' as never }, 99, () => true)).toThrow(/2026-12-08.*no_such_machine/);
  });

  it('refuses a faulty socket the blueprint does not have', () => {
    expect(() => planRace({ ...challenge, faultySocket: 'nowhere' }, 99, () => true)).toThrow(/nowhere/);
  });

  it('refuses an unlocked socket the blueprint does not have', () => {
    expect(() => planRace({ ...challenge, unlocked: [...challenge.unlocked, 'nowhere'] }, 99, () => true)).toThrow(/unlocked socket "nowhere"/);
  });

  it('refuses a tray part the catalogue does not know', () => {
    expect(() => planRace({ ...challenge, tray: [{ partId: 'no_such_part', quantity: 1 }] }, 99, () => true)).toThrow();
  });
});

// Every real day of a season is a bench: a machine that holds one part twice (the Clock Tower's 10-tooth gear) must still name its faulty socket.
describe('planRace over a season of real challenges', () => {
  it('plans every day of 120 without throwing, and the faulty socket holds the faulty part', () => {
    const first = Date.UTC(2026, 11, 6);
    for (let d = 0; d < 120; d++) {
      const day = new Date(first + d * 86_400_000).toISOString().slice(0, 10);
      const challenge = challengeFor(day, '2026-12-06');
      const plan = planRace(challenge, 999, () => true);
      expect(plan.start[challenge.faultySocket], `${day} ${challenge.machine}`).toBe(challenge.faultyPartId);
    }
  });
});
