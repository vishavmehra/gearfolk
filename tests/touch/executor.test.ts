import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Grabbed } from '@iwsdk/core';
import { SnappedTo, WindKey } from '../../src/client/world/interaction/components.js';
import { isXRayLensOn, setXRayLens } from '../../src/client/world/interaction/xray-state.js';
import { BenchExecutor } from '../../src/client/touch/executor.js';
import { record, run } from '../interaction/world.js';
import { bench } from './rig.js';

let rec = record();
beforeEach(() => {
  rec = record();
});
afterEach(() => {
  rec.stop();
  setXRayLens(false);
});
const types = (): string[] => rec.intents.map((i) => i.type);

describe('BenchExecutor (contract C-CMD)', () => {
  it('seat goes through seatNow: the part is seated and `snapped` is emitted', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    rec.intents.length = 0;
    expect(ex.apply({ t: 0, kind: 'pull', partId: 'gear_b', socket: 'drive' })).toBe(true);
    expect(ex.apply({ t: 1, kind: 'seat', partId: 'gear_a', socket: 'drive' })).toBe(true);
    expect(types()).toEqual(['unsnapped', 'snapped']);
    expect(b.fix.hasComponent(SnappedTo)).toBe(true);
    expect(b.faulty.hasComponent(SnappedTo)).toBe(false);
  });

  it('pull removes SnappedTo, emits `unsnapped` and sends the part home', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    rec.intents.length = 0;
    expect(ex.apply({ t: 0, kind: 'pull', partId: 'gear_b', socket: 'drive' })).toBe(true);
    expect(rec.intents).toMatchObject([{ type: 'unsnapped', partId: 'gear_b', socketName: 'Drive' }]);
    const object = b.faulty.object3D as NonNullable<typeof b.faulty.object3D>;
    run(b.world, 40); // 0.35 s of ease at 72 Hz is 26 frames
    expect(object.position.x).toBeCloseTo(-0.04, 3); // its spawn place, the tray
  });

  it('a wrong socket is `rejected` (family, or occupied) and nothing is seated', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    rec.intents.length = 0;
    expect(ex.apply({ t: 0, kind: 'seat', partId: 'spring_x', socket: 'drive' })).toBe(false);
    expect(rec.intents).toMatchObject([{ type: 'rejected', reason: 'family', partId: 'spring_x' }]);
    rec.intents.length = 0;
    expect(ex.apply({ t: 0, kind: 'seat', partId: 'gear_a', socket: 'drive' })).toBe(false); // the faulty gear still sits there
    expect(rec.intents).toMatchObject([{ type: 'rejected', reason: 'occupied' }]);
    expect(b.decoy.hasComponent(SnappedTo)).toBe(false);
  });

  it('refuses ids it does not know, and a part that is not where the command says', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    expect(ex.apply({ t: 0, kind: 'seat', partId: 'gear_a', socket: 'nowhere' })).toBe(false);
    expect(ex.apply({ t: 0, kind: 'seat', partId: 'no_such_part', socket: 'drive' })).toBe(false);
    expect(ex.apply({ t: 0, kind: 'pull', partId: 'gear_a', socket: 'drive' })).toBe(false); // lying in the tray
    expect(ex.apply({ t: 0, kind: 'pull', partId: 'gear_b', socket: 'spring_seat' })).toBe(false); // seated elsewhere
  });

  it('a part in a hand is not seated by a command', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    b.fix.addComponent(Grabbed);
    expect(ex.apply({ t: 0, kind: 'pull', partId: 'gear_b', socket: 'drive' })).toBe(true);
    expect(ex.apply({ t: 0, kind: 'seat', partId: 'gear_a', socket: 'drive' })).toBe(false);
  });

  it('wind adds units through WindSystem.addUnits: `wind` then `windEnd`, clamped to eight', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    rec.intents.length = 0;
    expect(ex.apply({ t: 0, kind: 'wind', units: 3 })).toBe(true);
    expect(rec.intents).toMatchObject([
      { type: 'wind', units: 3, gained: 3 },
      { type: 'windEnd', units: 3, gained: 3 },
    ]);
    expect(b.key.getValue(WindKey, 'units')).toBe(3);
    expect(ex.apply({ t: 0, kind: 'wind', units: 20 })).toBe(true);
    expect(b.key.getValue(WindKey, 'units')).toBe(8);
    expect(ex.apply({ t: 0, kind: 'wind', units: 1 })).toBe(false); // full
  });

  it('xray sets the lens, and run and helper click the 3D plaque when it answers', () => {
    const b = bench();
    const ex = new BenchExecutor(b.world, b.view);
    expect(ex.apply({ t: 0, kind: 'xray', on: true })).toBe(true);
    expect(isXRayLensOn()).toBe(true);
    expect(ex.apply({ t: 0, kind: 'run' })).toBe(true);
    expect(b.clicks).toEqual(['UI_Run']);
    expect(ex.apply({ t: 0, kind: 'helper' })).toBe(false); // no such plaque on this bench
  });
});

describe('WindSystem.addUnits', () => {
  it('keeps a drag to `wind` events and ends it with one `windEnd` carrying the total', async () => {
    const b = bench();
    const { WindSystem } = await import('../../src/client/world/interaction/wind-system.js');
    const system = b.world.getSystem(WindSystem);
    rec.intents.length = 0;
    expect(system?.addUnits(b.key, 1, 'right', false)).toBe(1);
    expect(system?.addUnits(b.key, 1, 'right', false)).toBe(1);
    system?.endWind(b.key, 2);
    expect(rec.intents).toMatchObject([
      { type: 'wind', units: 1, gained: 1 },
      { type: 'wind', units: 2, gained: 1 },
      { type: 'windEnd', units: 2, gained: 2 },
    ]);
    expect(system?.addUnits(b.faulty, 1)).toBe(0); // not a key
  });
});
