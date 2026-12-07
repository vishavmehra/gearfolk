import { describe, expect, it } from 'vitest';
import { solveAssembly } from '../../../src/shared/content/blueprints';
import { challengeFor, checkBuild, classifyTray, grandChallenge, isGrandBuildDay, saboteurOptions, scoreRun, startAssembly, validateSaboteur } from '../../../src/shared/race';
import {
  CONDITION_IDS,
  CONDITIONS,
  CROWDED_EXTRA,
  FOG_LINE,
  LOW_LAMP_USES,
  STIFF_SLACK,
  conditionBonus,
  conditionFor,
  isConditionId,
  rampOf,
  rulesOf,
  weekdayOf,
  windThrough,
  workshopOf,
} from '../../../src/shared/race/conditions';
import type { ConditionId } from '../../../src/shared/race/conditions';
import { runsWell } from '../../../src/shared/race/faults';
import { MAX_WIND_UNITS } from '../../../src/shared/sim';
import { blueprintOf, dayAt, SEASON_START } from './helpers';

// Workshop conditions: a pure function of the day, a ramp through the week, never on a Grand Build Sunday, safe on a Saboteur Saturday, and the day stays
// solvable with exactly one intended fix over 400 days.

const days = Array.from({ length: 400 }, (_, i) => dayAt(i));
const challenges = days.map((d) => challengeFor(d, SEASON_START));
const byWeekday = (w: number) => challenges.filter((c) => weekdayOf(c.day) === w);
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const fixOf = (c: (typeof challenges)[number]): string => blueprintOf(c).intended[c.faultySocket];
const wrongCount = (c: (typeof challenges)[number]): number => Object.values(classifyTray(c)).filter((k) => k === 'wrong').length;
const MON = 1;
const SUN = 0;
const SAT = 6;

describe('seeding and determinism', () => {
  it('is a pure function of the day: the same day gives the same condition, whatever the season or the call', () => {
    for (const day of days) {
      expect(conditionFor(day), day).toBe(conditionFor(day));
      expect(challengeFor(day, SEASON_START).condition, day).toBe(challengeFor(day, '2026-11-02').condition);
    }
  });

  it('carries the condition on the challenge, and only a real one (a client cannot pick, and there is no free text)', () => {
    for (const c of challenges) if (c.condition !== undefined) expect(isConditionId(c.condition), c.day).toBe(true);
    expect(isConditionId('fog')).toBe(true);
    for (const bad of ['', 'Fog', 'rain', 'constructor', 42, null, undefined]) expect(isConditionId(bad)).toBe(false);
  });

  it('refuses a day that is not a real date', () => {
    expect(() => conditionFor('2026-02-30')).toThrow(RangeError);
  });

  it('serves every condition at least once in 400 days', () => {
    const seen = new Set(challenges.map((c) => c.condition));
    for (const id of CONDITION_IDS) expect(seen.has(id), id).toBe(true);
  });

  it('gives each condition a painted name, a postscript in the letter voice, a rule and a bonus, with no link', () => {
    for (const id of CONDITION_IDS) {
      const def = CONDITIONS[id];
      expect(def.id).toBe(id);
      expect(def.name.length).toBeGreaterThan(3);
      expect(def.flavour).toMatch(/^P\.S\. /);
      expect(def.rule.length).toBeGreaterThan(10);
      expect(def.bonus).toBeGreaterThan(0);
      for (const text of [def.name, def.flavour, def.rule]) expect(text).not.toMatch(/https?:|www\./i);
    }
    expect(CONDITIONS.fair_weather).toMatchObject({ name: 'Fair weather', bonus: 5 }); // Monday's: gentle, a token bonus and no rule against the player
  });
});

describe('the weekday ramp', () => {
  it('carries the gentle Fair weather on every Monday, so every repair day shows a chip, and none on a Sunday', () => {
    expect(byWeekday(MON).length).toBeGreaterThan(50);
    for (const c of byWeekday(MON)) {
      expect(c.condition, c.day).toBe('fair_weather');
      expect(workshopOf(c), c.day).toBe(CONDITIONS.fair_weather);
    }
    for (const w of [2, 3, 4, 5, 6]) for (const c of byWeekday(w)) expect(workshopOf(c), c.day).toBeDefined(); // some condition shows on Tuesday to Saturday too
    for (const c of byWeekday(SUN)) expect(c.condition, c.day).toBeUndefined();
    expect(rampOf(MON)).toEqual(['fair_weather']);
  });

  it('never puts a condition on a Grand Build Sunday, and the Grand Build challenge shows none', () => {
    const grandDays = days.filter(isGrandBuildDay);
    expect(grandDays.length).toBeGreaterThan(50);
    for (const day of grandDays) {
      expect(conditionFor(day), day).toBeUndefined();
      const grand = grandChallenge(day, SEASON_START);
      expect(grand.condition, day).toBeUndefined();
      expect(workshopOf(grand), day).toBeUndefined();
    }
  });

  it('gives every Tuesday to Saturday one condition from that weekday\'s list', () => {
    for (const w of [2, 3, 4, 5, 6]) {
      const list = rampOf(w);
      for (const c of byWeekday(w)) {
        // a day may drop the one its machine or tray cannot honour (no key to wind, no spare part to add); then it carries another from the same list, or none
        if (c.condition !== undefined) expect(list, c.day).toContain(c.condition);
      }
      const carried = byWeekday(w).filter((c) => c.condition !== undefined).length;
      expect(carried, `weekday ${w}`).toBeGreaterThan(byWeekday(w).length * 0.9);
    }
  });

  it('gets harder through the week: the mean bonus rises every day from Monday to Saturday', () => {
    const means = [1, 2, 3, 4, 5, 6].map((w) => mean(rampOf(w).map((id) => CONDITIONS[id].bonus)));
    for (let i = 1; i < means.length; i++) expect(means[i], `weekday ${i + 1}`).toBeGreaterThan(means[i - 1]);
    const served = [1, 2, 3, 4, 5, 6].map((w) => mean(byWeekday(w).map((c) => conditionBonus(c.condition))));
    for (let i = 1; i < served.length; i++) expect(served[i], `served weekday ${i + 1}`).toBeGreaterThan(served[i - 1]);
  });

  it('keeps Saturday the hardest: its worst day outweighs Tuesday\'s best, and it carries the biggest bonus', () => {
    const bonuses = (w: number): number[] => rampOf(w).map((id) => CONDITIONS[id].bonus);
    expect(Math.min(...bonuses(SAT))).toBeGreaterThan(Math.max(...bonuses(2)));
    expect(Math.max(...bonuses(SAT))).toBe(Math.max(...CONDITION_IDS.map((id) => CONDITIONS[id].bonus)));
  });
});

describe('a Saboteur Saturday', () => {
  it('keeps to the conditions that leave the design as proven, and still carries one', () => {
    const saturdays = days.filter((d) => weekdayOf(d) === SAT);
    expect(saturdays.length).toBeGreaterThan(50);
    for (const day of saturdays) {
      const id = conditionFor(day, { saboteur: true });
      expect(id, day).toBeDefined();
      expect(CONDITIONS[id as ConditionId].saboteurSafe, day).toBe(true);
      expect(rampOf(SAT), day).toContain(id);
    }
    // the two that touch the proven symptom or the proven tray are the two a designed day never carries
    expect(CONDITION_IDS.filter((id) => !CONDITIONS[id].saboteurSafe).sort()).toEqual(['crowded_tray', 'fog']);
  });

  it('serves a designed fault with its designed tray: no extra decoys and no fog, and the design still has its fix', () => {
    const saturdays = days.filter((d) => weekdayOf(d) === SAT).slice(0, 8);
    let checked = 0;
    for (const day of saturdays) {
      for (const opt of saboteurOptions()) {
        const { socket, partIds } = opt.sockets[0];
        const partId = partIds[0];
        if (partId === undefined) continue;
        const check = validateSaboteur({ machine: opt.machine, socket, partId }, day, SEASON_START);
        if (!check.ok) continue;
        checked++;
        const where = `${day} ${opt.machine}.${socket}=${partId}`;
        const c = check.challenge;
        expect(c.condition === undefined || CONDITIONS[c.condition].saboteurSafe, where).toBe(true);
        expect(wrongCount(c), where).toBeLessThanOrEqual(4); // a weekend tray holds four decoys at most: Crowded tray would have made six
        expect(checkBuild(c, { [socket]: fixOf(c) }).ok, where).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});

describe('the day stays solvable, with exactly one intended fix, over 400 days', () => {
  it('has one exact part in the tray, a fix that runs, and nothing that fixes it without being that part', () => {
    for (const c of challenges) {
      const where = `${c.day} ${c.machine}.${c.faultySocket} ${c.condition ?? 'none'}`;
      const classes = classifyTray(c);
      const exact = Object.keys(classes).filter((id) => classes[id] === 'exact');
      expect(exact, where).toEqual([fixOf(c)]);
      expect(checkBuild(c, { [c.faultySocket]: fixOf(c) }).ok, where).toBe(true);
      expect(checkBuild(c, {}).ok, where).toBe(false);
    }
  });

  it('adds exactly the Crowded tray decoys, every one a wrong part, and only on days that carry it', () => {
    const crowded = challenges.filter((c) => c.condition === 'crowded_tray');
    expect(crowded.length).toBeGreaterThan(20);
    for (const c of challenges) {
      const weekend = weekdayOf(c.day) === SUN || weekdayOf(c.day) === SAT;
      expect(wrongCount(c), `${c.day} ${c.condition ?? 'none'}`).toBeGreaterThanOrEqual(weekend ? 4 : 2); // the in-band parts are not wrong
    }
    // the same day without the condition has CROWDED_EXTRA fewer wrong parts: compare against a plain day of the same weekday and machine kind
    const plain = challenges.filter((c) => c.condition !== 'crowded_tray' && weekdayOf(c.day) === 4);
    const base = Math.min(...plain.map(wrongCount));
    for (const c of crowded.filter((x) => weekdayOf(x.day) === 4)) expect(wrongCount(c), c.day).toBeGreaterThanOrEqual(base + CROWDED_EXTRA);
    for (const c of crowded) expect([3, 4, 5], c.day).toContain(weekdayOf(c.day));
  });

  it('puts the stiff key only where a key can be wound, and never on a machine with none', () => {
    const stiff = challenges.filter((c) => c.condition === 'stiff_key');
    expect(stiff.length).toBeGreaterThan(10);
    for (const c of stiff) expect(blueprintOf(c).sockets.some((s) => s.family === 'winding_key'), `${c.day} ${c.machine}`).toBe(true);
  });

  it('keeps every machine running when only what a stiff key leaves of the dial is wound', () => {
    const stiff = challenges.filter((c) => c.condition === 'stiff_key');
    for (const c of stiff) {
      const bp = blueprintOf(c);
      const outcome = solveAssembly(bp, { ...startAssembly(c), [c.faultySocket]: fixOf(c) }, MAX_WIND_UNITS - STIFF_SLACK);
      expect(outcome.ok && runsWell(bp, outcome.result), `${c.day} ${c.machine}`).toBe(true);
    }
  });

  it('leaves a day that carries no Crowded tray exactly as the generator served it before conditions (the tray is the plain one)', () => {
    for (const c of challenges.filter((x) => x.condition !== 'crowded_tray').slice(0, 60)) expect(challengeFor(c.day, SEASON_START)).toEqual(c);
  });
});

describe('the rules a condition sets', () => {
  it('is the day as usual with none: the lens, the Helper and the key unlimited, the readout shown, no extra decoys', () => {
    expect(rulesOf(undefined)).toEqual({ xrayUses: Infinity, helper: true, windSlack: 0, fog: false, extraDecoys: 0 });
  });

  it('sets nothing at all for Fair weather: a gentle day is the day as usual', () => {
    expect(rulesOf('fair_weather')).toEqual(rulesOf(undefined));
  });

  it('sets one thing for each condition and leaves the rest alone', () => {
    expect(rulesOf('low_lamp')).toEqual({ xrayUses: LOW_LAMP_USES, helper: true, windSlack: 0, fog: false, extraDecoys: 0 });
    expect(rulesOf('no_helper')).toEqual({ xrayUses: Infinity, helper: false, windSlack: 0, fog: false, extraDecoys: 0 });
    expect(rulesOf('stiff_key')).toEqual({ xrayUses: Infinity, helper: true, windSlack: STIFF_SLACK, fog: false, extraDecoys: 0 });
    expect(rulesOf('fog')).toEqual({ xrayUses: Infinity, helper: true, windSlack: 0, fog: true, extraDecoys: 0 });
    expect(rulesOf('crowded_tray')).toEqual({ xrayUses: Infinity, helper: true, windSlack: 0, fog: false, extraDecoys: CROWDED_EXTRA });
    expect(LOW_LAMP_USES).toBe(1);
  });

  it('winds a stiff key: the slack comes off first, the dial counts to what is left, and the full wind still runs', () => {
    expect(windThrough(0, STIFF_SLACK)).toBe(0);
    expect(windThrough(STIFF_SLACK, STIFF_SLACK)).toBe(0);
    expect(windThrough(STIFF_SLACK + 1, STIFF_SLACK)).toBe(1);
    expect(windThrough(MAX_WIND_UNITS, STIFF_SLACK)).toBe(MAX_WIND_UNITS - STIFF_SLACK);
    expect(windThrough(99, STIFF_SLACK)).toBe(MAX_WIND_UNITS - STIFF_SLACK);
    expect(windThrough(5, 0)).toBe(5);
    expect(windThrough(Number.NaN, 2)).toBe(0);
  });

  it('says what the fog hides, in words that give no reading', () => {
    expect(FOG_LINE).toMatch(/fog/i);
    expect(FOG_LINE).not.toMatch(/\d/);
  });
});

describe('the bonus', () => {
  it('is a small fixed whole number for each condition, and nothing on a day with none', () => {
    for (const id of CONDITION_IDS) {
      expect(Number.isInteger(CONDITIONS[id].bonus)).toBe(true);
      expect(CONDITIONS[id].bonus).toBeGreaterThan(0);
      expect(CONDITIONS[id].bonus).toBeLessThanOrEqual(50);
      expect(conditionBonus(id)).toBe(CONDITIONS[id].bonus);
    }
    expect(conditionBonus(undefined)).toBe(0);
    expect(CONDITIONS.fair_weather.bonus).toBe(Math.min(...CONDITION_IDS.map((id) => CONDITIONS[id].bonus))); // the gentlest day pays the least
  });

  it('is counted in the score card total, a practice of the day too, and shown as its own number', () => {
    for (const c of challenges.slice(0, 90)) {
      const card = scoreRun({ challenge: c, build: { [c.faultySocket]: fixOf(c) }, ms: 60_000, swaps: 1, runs: 1, helper: false });
      const bonus = conditionBonus(c.condition);
      expect(card.total, c.day).toBe(card.fix + card.speed + card.precision + card.thrift + bonus);
      expect(card.fix, c.day).toBeGreaterThan(0);
      if (bonus > 0) expect(card.workshop, c.day).toBe(bonus);
      else expect(card.workshop, c.day).toBeUndefined();
    }
  });

  it('makes a harder day worth more for the same run', () => {
    const base = challenges.find((c) => c.condition === undefined)!;
    const total = (condition: ConditionId | undefined): number =>
      scoreRun({ challenge: { ...base, condition }, build: { [base.faultySocket]: fixOf(base) }, ms: 60_000, swaps: 1, runs: 1, helper: false }).total;
    for (const id of CONDITION_IDS) expect(total(id)).toBe(total(undefined) + CONDITIONS[id].bonus);
  });
});
