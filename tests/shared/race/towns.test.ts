import { describe, expect, it } from 'vitest';
import { BLUEPRINTS } from '../../../src/shared/content/blueprints';
import type { TownId } from '../../../src/shared/content/towns';
import type { MachineId } from '../../../src/shared/game/content';
import { allFaults, challengeFor, challengeFrom, townOfMachine, townPool } from '../../../src/shared/race';
import { fnv1a } from '../../../src/shared/race/seed';
import { dayAt, SEASON_START } from './helpers';

// Pool routing (P2 "more towns"): the day's machine is drawn from the hosting town's machines. Saltwind has none yet in this build, so its pool is a test fixture
// (a machine of Tockton's that a stand-in `townOf` calls Saltwind's; the real Winch and Lighthouse are covered by saltwind.test.ts); Tockton's days must not move when a town is added.

const saltwindFixture = (machines: readonly MachineId[]) => (m: MachineId): TownId => (machines.includes(m) ? 'saltwind' : 'tockton');

describe('Tockton days are the days they always were', () => {
  it('has the same 400 challenges as before towns: the whole season, tray, letter and symptom included', () => {
    const season = '2026-12-06';
    const days = Array.from({ length: 400 }, (_, i) => challengeFor(new Date(Date.UTC(2026, 11, 6 + i)).toISOString().slice(0, 10), season));
    // The digest of the generator's output, taken over the JSON of every challenge. It was 2563435777 at 9a6b35f (before towns) and moved once, with the workshop
    // conditions: each day now carries its `condition`, and the 55 crowded-tray days hold two more decoys. The other 345 days are the old challenges plus that field
    // (checked against the generator at e0aafeb), and the towns work still moves nothing: this digest only moves again if a day does. It moved a second time when
    // Monday gained the gentle Fair weather condition (57 days gain `condition: 'fair_weather'`; with that one field taken off again the digest is still 585746181, so no
    // machine, fault, tray or letter moved).
    expect(fnv1a(JSON.stringify(days))).toBe(2143212907);
    expect(days.slice(0, 8).map((c) => `${c.day} ${c.machine} ${c.faultyPartId} ${c.faultySocket}`)).toEqual([
      '2026-12-06 well gear_spur_18_m1_brass cam_gear',
      '2026-12-07 windmill gear_spur_12_m1_brass gear_24',
      '2026-12-08 belfry spring_worn_brass spring',
      '2026-12-09 well gear_spur_20_m1_brass cam_gear',
      '2026-12-10 belfry spring_worn_brass spring',
      '2026-12-11 carousel gear_spur_20_m1_brass drive_gear',
      '2026-12-12 clock_tower gear_spur_12_m1_brass large_gear',
      '2026-12-13 windmill gear_spur_16_m1_brass gear_24',
    ]);
  });

  it('is the default: no town argument and "tockton" make the same challenge', () => {
    for (let i = 0; i < 40; i++) expect(challengeFor(dayAt(i), SEASON_START, 'tockton')).toEqual(challengeFor(dayAt(i), SEASON_START));
  });

  it('holds only machines whose blueprint says Tockton (or says nothing): a machine of another town never enters it', () => {
    for (const bp of BLUEPRINTS) expect(townOfMachine(bp.id as MachineId), bp.id).toBe(bp.town ?? 'tockton');
    for (let i = 0; i < 120; i++) expect(townOfMachine(challengeFor(dayAt(i), SEASON_START).machine), dayAt(i)).toBe('tockton');
  });
});

describe('townPool', () => {
  const some: readonly MachineId[] = ['music_box', 'carousel', 'windmill', 'well'];

  it('keeps the hosting town\'s machines, in order', () => {
    expect(townPool(some, { town: 'saltwind', townOf: saltwindFixture(['carousel', 'well']) })).toEqual(['carousel', 'well']);
    expect(townPool(some, { town: 'tockton', townOf: saltwindFixture(['carousel', 'well']) })).toEqual(['music_box', 'windmill']);
  });

  it('falls back to Tockton\'s machines when the town has none, so a day always has a machine', () => {
    expect(townPool(some, { town: 'saltwind', townOf: saltwindFixture([]) })).toEqual(some);
    expect(townPool(some, { town: 'saltwind' })).toEqual(some); // the real blueprints: none of these four is Saltwind's
  });

  it('defaults to Tockton', () => {
    expect(townPool(some)).toEqual(some);
    expect(townPool([])).toEqual([]);
  });
});

describe('challengeFrom with a Saltwind pool', () => {
  const faults = allFaults();

  it('draws every day from the town\'s machines only', () => {
    const pool = { town: 'saltwind', townOf: saltwindFixture(['carousel']) } as const;
    for (let i = 0; i < 40; i++) expect(challengeFrom(dayAt(i), SEASON_START, faults, pool).machine, dayAt(i)).toBe('carousel');
  });

  it('with two machines, alternates them and never repeats one on two days running', () => {
    const pool = { town: 'saltwind', townOf: saltwindFixture(['carousel', 'windmill']) } as const;
    const machines = Array.from({ length: 60 }, (_, i) => challengeFrom(dayAt(i), SEASON_START, faults, pool).machine);
    expect(new Set(machines)).toEqual(new Set(['carousel', 'windmill']));
    for (let i = 1; i < machines.length; i++) expect(machines[i], dayAt(i)).not.toBe(machines[i - 1]);
  });

  it('is deterministic, and repairs a machine of the town (the fix is in the tray)', () => {
    const pool = { town: 'saltwind', townOf: saltwindFixture(['windmill']) } as const;
    for (let i = 0; i < 20; i++) {
      const c = challengeFrom(dayAt(i), SEASON_START, faults, pool);
      expect(challengeFrom(dayAt(i), SEASON_START, faults, pool)).toEqual(c);
      expect(c.tray.length).toBeGreaterThan(1);
    }
  });

  it('an empty Saltwind pool is Tockton\'s day exactly', () => {
    const none = { town: 'saltwind', townOf: saltwindFixture([]) } as const;
    const tocktonOnly = faults.filter((f) => townOfMachine(f.machine) === 'tockton'); // a game with no machine of Saltwind's (it has two now: saltwind.test.ts)
    for (let i = 0; i < 40; i++) expect(challengeFrom(dayAt(i), SEASON_START, tocktonOnly, none)).toEqual(challengeFor(dayAt(i), SEASON_START));
  });

  it('a Tockton day does not move when another town\'s machines join the game', () => {
    const joined = { town: 'tockton', townOf: saltwindFixture(['carousel', 'windmill']) } as const;
    const rest = faults.filter((f) => f.machine !== 'carousel' && f.machine !== 'windmill');
    const base = { town: 'tockton', townOf: saltwindFixture([]) } as const;
    for (let i = 0; i < 40; i++) expect(challengeFrom(dayAt(i), SEASON_START, faults, joined), dayAt(i)).toEqual(challengeFrom(dayAt(i), SEASON_START, rest, base));
  });
});
