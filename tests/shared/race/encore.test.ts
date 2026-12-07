import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../../../src/shared/content/blueprints';
import { challengeFor, checkBuild, grandChallenge, isGrandBuildDay } from '../../../src/shared/race';
import { ENCORE_HELPER_MS, ENCORE_STAGES, ENCORE_WRONG_RUN_MS, encoreFaults, encorePlan, encoreTimeMs } from '../../../src/shared/race/encore';
import { allFaults } from '../../../src/shared/race/faults';
import { dayAt, SEASON_START } from './helpers';

// Encore's pure core: the three faults that follow the day's repair. The same for everyone, never today's fault, never a repeat, always mendable, never on a Grand Build Sunday.

const days = Array.from({ length: 400 }, (_, i) => dayAt(i));
const keyOf = (socket: string, partId: string): string => `${socket}|${partId}`;
/** Machines with fewer than four faults cannot give three others: their days have no Encore. */
const thin = (machine: string): boolean => allFaults().filter((f) => f.machine === machine).length <= ENCORE_STAGES;

describe('the faults of an Encore, over 400 days', () => {
  const base = (day: string) => (isGrandBuildDay(day) ? grandChallenge(day, SEASON_START) : challengeFor(day, SEASON_START));

  it('are three, different from the day\'s own fault and from each other', () => {
    let withEncore = 0;
    for (const day of days) {
      const c = base(day);
      const plan = encorePlan(c);
      if (!plan) continue;
      withEncore++;
      expect(plan, day).toHaveLength(ENCORE_STAGES);
      const keys = plan.map((s) => keyOf(s.fault.socket, s.fault.faultyPartId));
      expect(new Set(keys).size, `${day} three different faults`).toBe(ENCORE_STAGES);
      expect(keys, `${day} not the day's own fault`).not.toContain(keyOf(c.faultySocket, c.faultyPartId));
      for (const s of plan) expect(s.fault.machine, day).toBe(c.machine);
    }
    expect(withEncore, 'most of the season has an Encore').toBeGreaterThan(200);
  });

  it('are the same on every call, and keep the day, the machine and the season day', () => {
    for (const day of days.slice(0, 120)) {
      const c = base(day);
      const a = encorePlan(c);
      expect(encorePlan(c), day).toEqual(a);
      expect(encorePlan({ ...c, letter: { sender: 'x', message: 'y' } }), `${day}: only the day and the machine seed it`).toEqual(a);
      for (const s of a ?? []) expect(s.challenge).toMatchObject({ day: c.day, machine: c.machine, seasonDay: c.seasonDay });
    }
  });

  it('can each be mended with the part the blueprint intends, and not left as they are', () => {
    for (const day of days) {
      const plan = encorePlan(base(day));
      for (const s of plan ?? []) {
        const bp = getBlueprint(s.challenge.machine)!;
        const fix = bp.intended[s.fault.socket];
        expect(s.challenge.faultySocket, day).toBe(s.fault.socket);
        expect(s.challenge.faultyPartId, day).toBe(s.fault.faultyPartId);
        expect(s.challenge.tray.some((t) => t.partId === fix), `${day}: the tray holds the fix`).toBe(true);
        expect(checkBuild(s.challenge, { [s.fault.socket]: fix }), `${day}: ${s.fault.socket} mended`).toMatchObject({ ok: true });
        expect(checkBuild(s.challenge, {}), `${day}: the broken machine does not count`).toMatchObject({ ok: false });
        expect(checkBuild(s.challenge, { [s.fault.socket]: s.fault.faultyPartId }), `${day}: the faulty part does not count`).toMatchObject({ ok: false });
      }
    }
  });

  it('are none on a Grand Build Sunday, and none on a machine too thin to give three', () => {
    const sundays = days.filter(isGrandBuildDay);
    expect(sundays.length).toBeGreaterThan(50);
    for (const day of sundays) {
      const grand = grandChallenge(day, SEASON_START);
      expect(grand.grand, day).toBeDefined();
      expect(encoreFaults(grand), day).toBeNull();
      expect(encorePlan(grand), day).toBeNull();
    }
    for (const day of days.filter((d) => !isGrandBuildDay(d))) {
      const c = challengeFor(day, SEASON_START);
      expect(encorePlan(c) === null, `${day} ${c.machine}`).toBe(thin(c.machine));
    }
  });

  it('vary from day to day, and take the machine\'s other sockets before they repeat the day\'s own', () => {
    const triples = new Set<string>();
    for (const day of days) {
      const c = challengeFor(day, SEASON_START);
      const plan = encorePlan(c);
      if (!plan) continue;
      triples.add(`${c.machine}:${plan.map((s) => keyOf(s.fault.socket, s.fault.faultyPartId)).join(',')}`);
      const sockets = new Set(allFaults().filter((f) => f.machine === c.machine).map((f) => f.socket));
      if (sockets.size >= 3) expect(new Set(plan.map((s) => s.fault.socket)).size, `${day} ${c.machine}`).toBeGreaterThanOrEqual(2);
      if (sockets.size >= 2) expect(plan.some((s) => s.fault.socket !== c.faultySocket), day).toBe(true);
    }
    expect(triples.size, 'the faults change from day to day').toBeGreaterThan(40);
  });
});

describe('encoreTimeMs', () => {
  it('adds a penalty for each wrong Run and each Helper call, and never goes below nothing', () => {
    expect(encoreTimeMs(41_234, 0, 0)).toBe(41_234);
    expect(encoreTimeMs(41_234, 2, 0)).toBe(41_234 + 2 * ENCORE_WRONG_RUN_MS);
    expect(encoreTimeMs(41_234, 1, 1)).toBe(41_234 + ENCORE_WRONG_RUN_MS + ENCORE_HELPER_MS);
    expect(encoreTimeMs(-5, -1, -1)).toBe(0);
    expect(encoreTimeMs(1_000.6, 1.9, 0.5)).toBe(1_001 + ENCORE_WRONG_RUN_MS);
  });
});
