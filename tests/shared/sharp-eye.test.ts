import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { addDays } from '../../src/server/core/time';
import { challengeFor, grandChallenge } from '../../src/shared/race';
import { sharpEyeOptions } from '../../src/shared/race/sharp-eye';
import { SHARP_EYE_BONUS, SHARP_EYE_CAP, SHARP_EYE_OPTIONS, sharpEyeBonus } from '../../src/shared/sharp-eye';

const START = '2026-12-06';
const days = (n: number): string[] => Array.from({ length: n }, (_, i) => addDays(START, i));

describe('the four options of Sharp Eye', () => {
  it('are the faulty socket and three others of the same machine, for every one of 400 days', () => {
    for (const day of days(400)) {
      const c = challengeFor(day, START);
      const options = sharpEyeOptions(c);
      expect(options, day).not.toBeNull();
      const ids = options!.map((o) => o.id);
      expect(ids, day).toHaveLength(SHARP_EYE_OPTIONS);
      expect(new Set(ids).size, day).toBe(SHARP_EYE_OPTIONS);
      expect(ids, day).toContain(c.faultySocket);
      const bp = getBlueprint(c.machine)!;
      for (const o of options!) {
        const socket = bp.sockets.find((s) => s.id === o.id);
        expect(socket, `${day} ${o.id}`).toBeDefined();
        expect(socket!.family, `${day} ${o.id}`).not.toBe('fastener');
        expect(o.family).toBe(socket!.family);
      }
    }
  });

  it('are the same on every call, whoever asks, and differ from one day to the next', () => {
    const seen = new Set<string>();
    for (const day of days(60)) {
      const c = challengeFor(day, START);
      expect(sharpEyeOptions(c)).toEqual(sharpEyeOptions({ ...c }));
      seen.add(JSON.stringify(sharpEyeOptions(c)));
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it('put the faulty one in every place about equally often, so position says nothing', () => {
    const places = [0, 0, 0, 0];
    for (const day of days(400)) {
      const c = challengeFor(day, START);
      places[sharpEyeOptions(c)!.findIndex((o) => o.id === c.faultySocket)]!++;
    }
    for (const n of places) expect(n).toBeGreaterThan(60); // 100 expected each
  });

  it('prefer the machine\'s other repair sockets as decoys, then its drive train; never a housing or hardware', () => {
    const c = challengeFor('2026-12-14', START); // the Music Box: three repair sockets
    expect(c.unlocked.length).toBeGreaterThanOrEqual(3);
    const ids = sharpEyeOptions(c)!.map((o) => o.id);
    for (const repair of c.unlocked) expect(ids).toContain(repair);
  });

  it('is not offered on a Grand Build, and not on a machine too small to give three decoys', () => {
    expect(sharpEyeOptions(grandChallenge('2026-12-13', START))).toBeNull();
    const tiny = { ...challengeFor('2026-12-14', START), machine: 'no_such_machine' as never, unlocked: [] };
    expect(sharpEyeOptions(tiny)).toBeNull();
  });
});

describe('the bonus', () => {
  it('is paid for a correct call only, and never above the cap', () => {
    expect(sharpEyeBonus(true)).toBe(SHARP_EYE_BONUS);
    expect(sharpEyeBonus(false)).toBe(0);
    expect(SHARP_EYE_BONUS).toBeLessThanOrEqual(SHARP_EYE_CAP);
    expect(SHARP_EYE_CAP).toBeLessThanOrEqual(50);
  });
});
