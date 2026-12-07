import { describe, expect, it } from 'vitest';
import type { Challenge, Command, ScoreCard } from '../../../src/shared/api';
import { CLEAN_BONUS, challengeFor, cleanStatsFrom, evidenceOf, grandChallenge, isCleanRepair, isGrandBuildDay, medalFor, parFor, silverLimit, withMedal, wrongRunsOf } from '../../../src/shared/race';
import { GRAND_FAST_MS } from '../../../src/shared/race/p1';
import { FAST_MS } from '../../../src/shared/race/score';
import { PAR_BASE_MS, PAR_PER_ALTERNATIVE_MS, PAR_PER_LOOK_MS, PAR_PER_SOCKET_MS, PAR_STEP_MS, RUN_DEDUPE_MS, SILVER_FACTOR } from '../../../src/shared/race/medals';
import { getBlueprint } from '../../../src/shared/content/blueprints';
import { dayAt, pinned, SEASON_START } from './helpers';

/** The challenge of each of 400 days, a Sunday's being the Grand Build. */
const year = (): Challenge[] =>
  Array.from({ length: 400 }, (_, i) => (isGrandBuildDay(dayAt(i)) ? grandChallenge(dayAt(i), SEASON_START) : challengeFor(dayAt(i), SEASON_START)));

describe('parFor', () => {
  it('is deterministic: the same challenge always has the same par, and a copy of it too', () => {
    for (const c of year().slice(0, 60)) {
      expect(parFor(c)).toBe(parFor(c));
      expect(parFor(JSON.parse(JSON.stringify(c)))).toBe(parFor(c));
    }
  });

  it('stays in bounds over 400 days: a whole 5 s, never under the Speed row\'s full-marks time, and a repair never over 1:15', () => {
    const pars = new Set<number>();
    for (const c of year()) {
      const par = parFor(c);
      pars.add(par);
      expect(par % PAR_STEP_MS, c.day).toBe(0);
      expect(Number.isFinite(par)).toBe(true);
      if (c.grand) expect(par).toBeGreaterThanOrEqual(GRAND_FAST_MS);
      else {
        expect(par, `${c.day} ${c.machine}`).toBeGreaterThanOrEqual(FAST_MS);
        expect(par, `${c.day} ${c.machine}`).toBeLessThanOrEqual(75_000);
      }
    }
    expect(pars.size, 'the pars are not all one figure').toBeGreaterThan(4);
  });

  it('is the documented formula: the base, 4 s per extra tray part, 3 s per extra repair socket, a quarter second per visible part, rounded to 5 s', () => {
    const c = pinned('music_box', 'cylinder_wheel');
    const looks = getBlueprint('music_box')!.sockets.filter((s) => s.node !== undefined).length;
    const alternatives = c.tray.reduce((n, t) => n + t.quantity, 0) - 1;
    const raw = PAR_BASE_MS + PAR_PER_ALTERNATIVE_MS * alternatives + PAR_PER_SOCKET_MS * (c.unlocked.length - 1) + PAR_PER_LOOK_MS * looks;
    expect(parFor(c)).toBe(Math.max(FAST_MS, Math.round(raw / PAR_STEP_MS) * PAR_STEP_MS));
  });

  it('grows with the tray and with the repair sockets, and never shrinks when a decoy is added', () => {
    const c = pinned('music_box', 'cylinder_wheel');
    const base = parFor(c);
    const bigger = { ...c, tray: [...c.tray, { partId: 'extra_a', quantity: 1 }, { partId: 'extra_b', quantity: 1 }, { partId: 'extra_c', quantity: 1 }] };
    expect(parFor(bigger)).toBeGreaterThan(base);
    expect(parFor({ ...c, unlocked: [...c.unlocked, 'extra_socket', 'extra_socket_2', 'extra_socket_3'] })).toBeGreaterThan(base);
    expect(parFor({ ...c, tray: c.tray.slice(0, 1) })).toBeLessThanOrEqual(base);
  });

  it('gives a weekend day (two more decoys) a par at least 5 s above a weekday of the same machine', () => {
    const days = year().filter((c) => !c.grand);
    for (const machine of new Set(days.map((c) => c.machine))) {
      const parsOf = (weekend: boolean): number[] => days.filter((c) => c.machine === machine && [0, 6].includes(new Date(`${c.day}T00:00:00Z`).getUTCDay()) === weekend).map(parFor);
      const wkday = parsOf(false);
      const wkend = parsOf(true);
      if (wkday.length === 0 || wkend.length === 0) continue;
      expect(Math.min(...wkend), machine).toBeGreaterThanOrEqual(Math.min(...wkday) + 5_000);
    }
  });

  it('a Grand Build Sunday has one par, the sum of its seven stages, and it is above the Grand Speed row', () => {
    const sundays = year().filter((c) => c.grand);
    expect(sundays.length).toBeGreaterThan(50);
    expect(new Set(sundays.map(parFor)).size).toBe(1);
    expect(parFor(sundays[0])).toBe(190_000); // 7 stages x 8 s + 12 parts x 10 s + 15 s = 191 s, to the 5 s
    expect(parFor(sundays[0])).toBeGreaterThan(GRAND_FAST_MS);
  });

  it('calibration: the fixture board of a Music Box day (0:41, 0:59 and 1:36) earns Gold, Gold and Bronze, and the card of a 0:47 run is Gold', () => {
    const c = pinned('music_box', 'cylinder_wheel');
    expect(parFor(c)).toBe(60_000);
    expect([41_200, 58_900, 96_000, 47_300].map((ms) => medalFor(ms, parFor(c)))).toEqual(['gold', 'gold', 'bronze', 'gold']);
  });
});

describe('medalFor', () => {
  const par = 60_000;
  it('is Gold at or under par, Silver within 1.5 times par and Bronze beyond, exactly on the edges', () => {
    expect(SILVER_FACTOR).toBe(1.5);
    expect(silverLimit(par)).toBe(90_000);
    expect(medalFor(0, par)).toBe('gold');
    expect(medalFor(59_999, par)).toBe('gold');
    expect(medalFor(60_000, par)).toBe('gold');
    expect(medalFor(60_001, par)).toBe('silver');
    expect(medalFor(90_000, par)).toBe('silver');
    expect(medalFor(90_001, par)).toBe('bronze');
    expect(medalFor(3_600_000, par)).toBe('bronze');
  });
  it('gives Bronze, not a crash, to a time or a par that is not a number', () => {
    expect(medalFor(Number.NaN, par)).toBe('bronze');
    expect(medalFor(Infinity, par)).toBe('bronze');
    expect(medalFor(30_000, Number.NaN)).toBe('bronze');
  });
  it('never gets better as the time grows', () => {
    const rank = { gold: 0, silver: 1, bronze: 2 } as const;
    let last = 0;
    for (let ms = 0; ms <= 200_000; ms += 500) {
      const r = rank[medalFor(ms, par)];
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
  });
});

describe('isCleanRepair', () => {
  it('needs no X-ray, no wrong Run and no Helper', () => {
    expect(isCleanRepair({ xrays: 0, wrongRuns: 0, helper: false })).toBe(true);
    expect(isCleanRepair({ xrays: 1, wrongRuns: 0, helper: false })).toBe(false);
    expect(isCleanRepair({ xrays: 0, wrongRuns: 1, helper: false })).toBe(false);
    expect(isCleanRepair({ xrays: 0, wrongRuns: 0, helper: true })).toBe(false);
  });
  it('counts anything that is not a clean zero (a negative, a NaN) as not clean', () => {
    expect(isCleanRepair({ xrays: -1, wrongRuns: 0, helper: false })).toBe(false);
    expect(isCleanRepair({ xrays: Number.NaN, wrongRuns: 0, helper: false })).toBe(false);
    expect(isCleanRepair({ xrays: 0, wrongRuns: Number.NaN, helper: false })).toBe(false);
  });
  it('reads the wrong Runs of a finish as its Runs less the one that came out true', () => {
    expect([0, 1, 2, 5].map(wrongRunsOf)).toEqual([0, 0, 1, 4]);
    expect(wrongRunsOf(-3)).toBe(0);
    expect(wrongRunsOf(Number.NaN)).toBe(0);
  });
});

const run = (t: number): Command => ({ t, kind: 'run' });

describe('evidenceOf and cleanStatsFrom', () => {
  it('reads the lens switched on, the Helper and the Runs from the recorded actions; the lens switched off is nothing', () => {
    const actions: Command[] = [{ t: 1, kind: 'xray', on: false }, run(100), { t: 400, kind: 'helper' }, run(5_000), { t: 6_000, kind: 'xray', on: true }];
    expect(evidenceOf(actions)).toEqual({ xrays: 1, helper: true, runs: 2 });
    expect(evidenceOf(undefined)).toEqual({ xrays: 0, helper: false, runs: 0 });
  });
  it('counts two Run reports closer than the dedupe window as one press, as the client counts them', () => {
    expect(RUN_DEDUPE_MS).toBe(250);
    expect(evidenceOf([run(1_000), run(1_100), run(1_249)]).runs).toBe(1);
    expect(evidenceOf([run(1_000), run(1_250)]).runs).toBe(2);
  });
  it('gives nothing to judge when no X-ray count was reported: no report, no bonus', () => {
    expect(cleanStatsFrom({ runs: 1, helper: false })).toBeUndefined();
    expect(cleanStatsFrom({ runs: 1, helper: false }, [])).toBeUndefined();
  });
  it('is clean when the report is clean and the record agrees', () => {
    const stats = cleanStatsFrom({ xrays: 0, runs: 1, helper: false }, [{ t: 10, kind: 'wind', units: 8 }, run(900)]);
    expect(stats).toEqual({ xrays: 0, wrongRuns: 0, helper: false });
    expect(stats && isCleanRepair(stats)).toBe(true);
  });
  it('takes the worse of the report and the record: a lens, a Helper or a second Run in the record spoils a clean report', () => {
    const clean = { xrays: 0, runs: 1, helper: false };
    expect(isCleanRepair(cleanStatsFrom(clean, [{ t: 5, kind: 'xray', on: true }])!)).toBe(false);
    expect(isCleanRepair(cleanStatsFrom(clean, [{ t: 5, kind: 'helper' }])!)).toBe(false);
    expect(isCleanRepair(cleanStatsFrom(clean, [run(1_000), run(9_000)])!)).toBe(false);
    expect(isCleanRepair(cleanStatsFrom({ xrays: 2, runs: 1, helper: false })!)).toBe(false);
    expect(isCleanRepair(cleanStatsFrom({ xrays: 0, runs: 3, helper: false })!)).toBe(false);
    expect(isCleanRepair(cleanStatsFrom({ xrays: 0, runs: 1, helper: true })!)).toBe(false);
  });
});

describe('withMedal', () => {
  const challenge = pinned('music_box', 'cylinder_wheel');
  const card = (ms: number): ScoreCard => ({ fix: 300, speed: 200, precision: 120, thrift: 100, total: 720, ms, ranked: true, practice: false });
  it('lays the par and the medal over a card, and adds the capped bonus to the total only for a Clean Repair', () => {
    const clean = withMedal(card(47_300), challenge, { xrays: 0, wrongRuns: 0, helper: false });
    expect(clean).toMatchObject({ par: 60_000, medal: 'gold', clean: CLEAN_BONUS, total: 720 + CLEAN_BONUS });
    expect(CLEAN_BONUS).toBe(50);
    const dirty = withMedal(card(75_000), challenge, { xrays: 1, wrongRuns: 0, helper: false });
    expect(dirty).toMatchObject({ par: 60_000, medal: 'silver', total: 720 });
    expect(dirty.clean).toBeUndefined();
    expect(withMedal(card(200_000), challenge).medal).toBe('bronze'); // no facts to judge: a medal, no bonus
    expect(withMedal(card(200_000), challenge).clean).toBeUndefined();
  });
  it('leaves the rest of the card alone', () => {
    const base = card(47_300);
    expect(withMedal(base, challenge, { xrays: 0, wrongRuns: 0, helper: false })).toEqual({ ...base, total: base.total + CLEAN_BONUS, par: 60_000, medal: 'gold', clean: CLEAN_BONUS });
  });
});
