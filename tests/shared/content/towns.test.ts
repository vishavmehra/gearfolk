import { describe, expect, it } from 'vitest';
import { SALTWIND_LETTERS } from '../../../src/shared/content/saltwind-letters';
import { DEFAULT_TOWN, isTownId, parseTownSetting, plotOfMachine, resolveTown, SALTWIND_SLOTS, TOWN_IDS, TOWN_SETTINGS, TOWNS, townMeta, townName, townOf } from '../../../src/shared/content/towns';
import { MACHINE_PLOT, PLOT_IDS } from '../../../src/shared/game/content';
import { hasLetter, letterFor } from '../../../src/shared/race/letters';
import { mulberry32 } from '../../../src/shared/race/seed';
import type { MachineId } from '../../../src/shared/game/content';

// The towns a subreddit can host (P2 "more towns"): the table, the setting that picks one, the district slots, and Saltwind's fixed letters.


describe('the town table', () => {
  it('has Tockton and Saltwind, each with a name, a story, an accent and districts', () => {
    expect(TOWN_IDS).toEqual(['tockton', 'saltwind']);
    expect(DEFAULT_TOWN).toBe('tockton');
    for (const id of TOWN_IDS) {
      const t = TOWNS[id];
      expect(t.id).toBe(id);
      expect(t.name.length).toBeGreaterThan(2);
      expect(t.story).toMatch(/\.$/);
      expect(t.accent).toMatch(/^#[0-9A-F]{6}$/i);
      expect(Object.keys(t.districts).length).toBeGreaterThan(0);
    }
    expect(TOWNS.saltwind.story).toBe('A harbour town whose lighthouse and winches stopped the night the tide clock stopped.');
    expect(Object.keys(TOWNS.saltwind.districts).sort()).toEqual(['lighthouse', 'winch']);
    expect(Object.keys(TOWNS.tockton.districts).sort()).toEqual(Object.keys(MACHINE_PLOT).sort());
  });

  it('reads a town id, and takes anything else as Tockton', () => {
    expect(isTownId('saltwind')).toBe(true);
    expect(isTownId('Saltwind')).toBe(false);
    expect(isTownId(undefined)).toBe(false);
    expect(townOf('saltwind')).toBe('saltwind');
    for (const bad of [undefined, null, '', 'rotate', 'atlantis', 7, {}, ['saltwind']]) expect(townOf(bad), String(bad)).toBe('tockton');
    expect(townName()).toBe('Tockton');
    expect(townName('saltwind')).toBe('Saltwind');
    expect(townName('nowhere')).toBe('Tockton');
    expect(townMeta('saltwind')).toBe(TOWNS.saltwind);
  });
});

describe('the town setting', () => {
  it('takes a select\'s string or one-item list, and anything unknown as Tockton', () => {
    expect([...TOWN_SETTINGS]).toEqual(['tockton', 'saltwind', 'rotate']);
    for (const v of TOWN_SETTINGS) {
      expect(parseTownSetting(v)).toBe(v);
      expect(parseTownSetting([v])).toBe(v);
    }
    for (const bad of [undefined, null, '', 'Saltwind', ' saltwind', 'both', 3, true, [], [''], [['rotate']], {}, { value: 'rotate' }]) expect(parseTownSetting(bad), JSON.stringify(bad)).toBe('tockton');
  });

  it('hosts the named town in every season', () => {
    for (const season of [1, 2, 3, 10, 0, -4, 1.5, NaN]) {
      expect(resolveTown('tockton', season)).toBe('tockton');
      expect(resolveTown('saltwind', season)).toBe('saltwind');
    }
  });

  it('rotates by season: odd seasons Tockton, even Saltwind (the first season is Tockton)', () => {
    expect([1, 2, 3, 4, 5, 6].map((s) => resolveTown('rotate', s))).toEqual(['tockton', 'saltwind', 'tockton', 'saltwind', 'tockton', 'saltwind']);
    for (const bad of [0, -2, 1.5, NaN, Infinity]) expect(resolveTown('rotate', bad), String(bad)).toBe('tockton');
  });
});

describe('the district slots', () => {
  it('wakes Saltwind\'s two districts at the Windmill\'s and the Clock Tower\'s wake sources', () => {
    expect(plotOfMachine('winch')).toBe('plot_windmill');
    expect(plotOfMachine('lighthouse')).toBe('plot_clock_tower');
    expect(Object.keys(SALTWIND_SLOTS).sort()).toEqual(Object.keys(TOWNS.saltwind.districts).sort());
    for (const plot of Object.values(SALTWIND_SLOTS)) expect(PLOT_IDS).toContain(plot);
  });

  it('is Tockton\'s own plot for every Tockton machine, and nothing for an unknown or inherited name', () => {
    for (const [machine, plot] of Object.entries(MACHINE_PLOT)) expect(plotOfMachine(machine), machine).toBe(plot);
    for (const name of ['', 'nope', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(plotOfMachine(name), name).toBeUndefined();
  });
});

describe('Saltwind\'s letters', () => {
  const tones = ['fast', 'slow', 'short'] as const;

  it('are fixed text: about fourteen, each in the voice of the Tockton ones', () => {
    expect(SALTWIND_LETTERS.length).toBeGreaterThanOrEqual(14);
    expect(new Set(SALTWIND_LETTERS.map((l) => l.message)).size).toBe(SALTWIND_LETTERS.length);
    for (const l of SALTWIND_LETTERS) {
      expect(l.sender.length, l.sender).toBeGreaterThan(2);
      expect(l.message.length, l.message).toBeGreaterThan(80);
      expect(l.message.length, l.message).toBeLessThan(260);
      expect(l.message, 'a letter asks for help').toMatch(/\?$/);
      expect(`${l.sender} ${l.message}`, 'no digits: counts and times are the symptom line\'s').not.toMatch(/\d/);
      expect(`${l.sender} ${l.message}`, 'no links, no names of real people').not.toMatch(/https?:|www\.|\.com|\bu\/|\br\/|@/i);
    }
  });

  it('cover both machines in all three tones, so a Saltwind fault always has words that agree with it', () => {
    for (const machine of Object.keys(TOWNS.saltwind.districts)) {
      for (const tone of tones) expect(SALTWIND_LETTERS.filter((l) => l.machine === machine && l.tone === tone).length, `${machine} ${tone}`).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(SALTWIND_LETTERS.map((l) => l.machine))).toEqual(new Set(Object.keys(TOWNS.saltwind.districts)));
    expect(new Set(SALTWIND_LETTERS.map((l) => l.sender)).size).toBeGreaterThanOrEqual(5);
    const text = SALTWIND_LETTERS.map((l) => l.message).join(' ');
    expect(text).toMatch(/tide clock/);
  });

  it('reach the race core by machine id and tone, as the Tockton ones do', () => {
    for (const l of SALTWIND_LETTERS) {
      expect(hasLetter(l.machine as MachineId, l.tone), `${l.machine} ${l.tone}`).toBe(true);
      const got = letterFor(l.machine as MachineId, l.tone, mulberry32(7));
      expect(SALTWIND_LETTERS.some((x) => x.machine === l.machine && x.tone === l.tone && x.message === got.message && x.sender === got.sender)).toBe(true);
    }
    expect(hasLetter('windmill', 'slow')).toBe(true); // Tockton's are still served
  });

  it('mention the harbour: a winch letter speaks of the winch, a lighthouse letter of the lamp or the light', () => {
    for (const l of SALTWIND_LETTERS) expect(l.message.toLowerCase(), l.message).toMatch(l.machine === 'winch' ? /winch|drum|crate|net|rope/ : /lamp|beam|light/);
  });
});
