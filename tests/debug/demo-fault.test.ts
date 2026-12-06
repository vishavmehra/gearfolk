import { describe, expect, it, vi } from 'vitest';
import { faultChallenge, faultRequest } from '../../src/client/world/debug/demo';
import { getBlueprint, solveAssembly } from '../../src/shared/content/blueprints';
import { MACHINE_IDS } from '../../src/shared/game/content';
import { startAssembly } from '../../src/shared/race';
import { faultPool } from '../../src/shared/race/pool';
import { MAX_WIND_UNITS } from '../../src/shared/sim';

describe('the fault demo (`&fault=<repair id>`)', () => {
  it('builds the race challenge for a repair: its machine, faulty part and symptom', () => {
    expect(faultChallenge('worn_spring')).toMatchObject({ machine: 'music_box', faultyPartId: 'spring_worn_brass', symptom: { kind: 'short_runtime', seconds: 1.5 } });
    expect(faultChallenge('wrong_gear')).toMatchObject({ machine: 'windmill', faultyPartId: 'gear_spur_12_m1_brass', symptom: { kind: 'speed_ratio', ratio: 2 } });
    expect(faultChallenge('racing_platter')).toMatchObject({ machine: 'carousel' });
    expect(faultChallenge('hurried_hands')).toMatchObject({ machine: 'clock_tower', faultySocket: 'large_gear' });
  });

  it('answers null for an id that is no repair', () => {
    expect(faultChallenge('nope')).toBeNull();
    expect(faultChallenge('')).toBeNull();
  });

  it('reads the id from the query, and warns about one it cannot use', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(faultRequest('?debug&demo=music_box')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(faultRequest('?debug&demo=music_box&fault=worn_spring')?.machine).toBe('music_box');
    expect(faultRequest('?debug&demo=music_box&fault=nope')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('breaks the machine for the solver: the faulty start is not the proper run', () => {
    const run = (id: string) => {
      const c = faultChallenge(id)!;
      const bp = getBlueprint(c.machine)!;
      const whole = solveAssembly(bp, bp.intended, MAX_WIND_UNITS);
      const broken = solveAssembly(bp, startAssembly(c), MAX_WIND_UNITS);
      expect(whole.ok && broken.ok).toBe(true);
      return { whole: whole.ok ? whole.result : null!, broken: broken.ok ? broken.result : null! };
    };
    const spring = run('worn_spring');
    expect(spring.broken.runSeconds).toBeLessThan(spring.whole.runSeconds);
    expect(spring.broken.runSeconds).toBeCloseTo(1.5, 1);
    const mill = run('wrong_gear');
    expect(mill.broken.status).toBe('runs_wrong');
    const [socket] = mill.broken.wrongTargets ?? [];
    expect(Math.abs(mill.broken.angularVelocity[socket]) / Math.abs(mill.whole.angularVelocity[socket])).toBeCloseTo(2, 1); // the millstone turns twice as fast
  });

  it('has at least one usable fault for every machine of the game', () => {
    for (const m of MACHINE_IDS) {
      const ids = faultPool().filter((r) => r.blueprintId === m && faultChallenge(r.id) !== null);
      expect(ids.length, m).toBeGreaterThan(0);
    }
  });
});
