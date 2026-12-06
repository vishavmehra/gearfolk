import { describe, expect, it } from 'vitest';
import { finishBuild, planRace, repairOf, settleWave, sheetSlots } from '../../src/client/game/race-plan';
import { filledDependents, getBlueprint } from '../../src/shared/content/blueprints';
import type { Assembly } from '../../src/shared/content/blueprints';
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

// Pulling the faulty part takes whatever stood on it out too (the Well's cam, follower, ratchet, pawl and pulleys; the Belfry's one). Seating the fix must put the
// machine's own parts back, wave by wave, and only those: this is why the Well and Belfry repairs came up short on a phone.
describe('settleWave: the machine puts its own parts back after the fix is seated', () => {
  const first = Date.UTC(2026, 11, 6);
  const days = Array.from({ length: 120 }, (_, d) => new Date(first + d * 86_400_000).toISOString().slice(0, 10));

  for (const day of days.filter((d, i) => i < 40 || d.endsWith('-14'))) {
    const challenge = challengeFor(day, '2026-12-06');
    const blueprint = getBlueprint(challenge.machine)!;
    const plan = planRace(challenge, 999, () => true);
    const fix = blueprint.intended[challenge.faultySocket];
    // Each part that comes loose takes what stood on it too (`unsnapped` repeats for each).
    const cascade: string[] = [];
    const rest: Assembly = { ...plan.start };
    for (const queue = [challenge.faultySocket]; queue.length > 0; ) {
      const id = queue.shift() as string;
      delete rest[id];
      for (const dependent of filledDependents(blueprint, rest, id)) {
        cascade.push(dependent);
        queue.push(dependent);
        delete rest[dependent];
      }
    }
    if (cascade.length === 0) continue;

    for (const pullsToo of [false, true]) {
      it(`${day} ${challenge.machine}: ${cascade.length} of its own parts come back, in dependency order${pullsToo ? ', and a part the player pulled stays out' : ''}`, () => {
        const assembly: Assembly = { ...plan.start };
        const loose: string[] = [];
        for (const id of [challenge.faultySocket, ...cascade]) {
          loose.push(assembly[id]);
          delete assembly[id];
        }
        assembly[challenge.faultySocket] = fix;
        loose.shift(); // the faulty part lies in the tray; the fix was taken from it
        // A part of the player's own pulling: an unlocked socket that is not the faulty one keeps its part out.
        const pulled = pullsToo ? [...plan.unlocked].filter((id) => id !== challenge.faultySocket && assembly[id] !== undefined) : [];
        for (const id of pulled) {
          loose.push(assembly[id]);
          delete assembly[id];
        }
        for (let wave = 0; wave < 20; wave++) {
          const next = settleWave(plan, assembly, loose, () => true, false);
          if (next.length === 0) break;
          for (const [id, partId] of next) {
            assembly[id] = partId;
            loose.splice(loose.indexOf(partId), 1);
          }
        }
        expect(settleWave(plan, assembly, loose, () => true, false), 'the settle is finished').toEqual([]);
        if (!pullsToo) for (const id of cascade) if (plan.locked.has(id)) expect(assembly[id], id).toBe(plan.start[id]);
        for (const id of pulled) expect(assembly[id], `${id} stays out`).toBeUndefined();
      });
    }
  }

  it('on the first seating (wide) it also puts back the unlocked sockets, which a pulled part never gets', () => {
    const challenge = challengeFor('2026-12-06', '2026-12-06');
    const plan = planRace(challenge, 999, () => true);
    const first = settleWave(plan, {}, Object.values(plan.start), () => true, true);
    expect(first.length).toBeGreaterThan(0);
    expect(settleWave(plan, {}, Object.values(plan.start), () => true, false).every(([id]) => plan.locked.has(id))).toBe(true);
  });

  it('puts nothing back in a socket the housing does not have, or whose part is not loose', () => {
    const challenge = challengeFor('2026-12-06', '2026-12-06');
    const plan = planRace(challenge, 999, () => true);
    expect(settleWave(plan, {}, Object.values(plan.start), () => false, true)).toEqual([]);
    expect(settleWave(plan, {}, [], () => true, true)).toEqual([]);
  });
});
