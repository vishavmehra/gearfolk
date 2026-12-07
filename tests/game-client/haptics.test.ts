import { describe, expect, it, vi } from 'vitest';
import { browserVibrate, buzzOnCommands, createHaptics, PULSES } from '../../src/client/game/haptics';
import { DAY_HOUR, NIGHT_HOUR, townLightsHour } from '../../src/client/game/town-lights';
import { isNightHour } from '../../src/client/game/race';
import type { Command } from '../../src/client/touch/commands';

describe('createHaptics', () => {
  it('buzzes a short pulse for a seat and a longer pattern for a fault, as plain numbers', () => {
    const vibrate = vi.fn(() => true);
    const haptics = createHaptics({ enabled: () => true, vibrate });
    expect(haptics.pulse('seat')).toBe(true);
    expect(haptics.pulse('fault')).toBe(true);
    expect(vibrate.mock.calls).toEqual([[PULSES.seat], [[...(PULSES.fault as readonly number[])]]]);
    expect(PULSES.seat).toBeLessThan(40);
    expect((PULSES.fault as readonly number[]).reduce((a, b) => a + b, 0)).toBeGreaterThan(PULSES.seat as number);
  });

  it('does nothing while the Vibration setting is off, and follows the setting as it changes', () => {
    const vibrate = vi.fn(() => true);
    let on = false;
    const haptics = createHaptics({ enabled: () => on, vibrate });
    expect(haptics.pulse('seat')).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
    on = true;
    expect(haptics.pulse('seat')).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('does nothing, and does not throw, on a device that cannot vibrate', () => {
    const haptics = createHaptics({ enabled: () => true, vibrate: null });
    expect(haptics.pulse('seat')).toBe(false);
    expect(haptics.pulse('fault')).toBe(false);
  });
});

describe('browserVibrate', () => {
  it('is nothing where navigator has no vibrate (a desktop, an iPhone)', () => {
    expect(browserVibrate({})).toBeNull();
    expect(browserVibrate({ vibrate: 'yes' })).toBeNull();
    expect(browserVibrate(undefined)).toBeNull();
  });

  it('calls the device with the navigator as `this`, and reports a refusal or a throw as false', () => {
    const nav = {
      calls: [] as unknown[],
      vibrate(this: { calls: unknown[] }, pattern: unknown): boolean {
        this.calls.push(pattern);
        return pattern === 14;
      },
    };
    const vibrate = browserVibrate(nav);
    expect(vibrate?.(14)).toBe(true);
    expect(vibrate?.([5, 5])).toBe(false);
    expect(nav.calls).toEqual([14, [5, 5]]);
    const blocked = browserVibrate({
      vibrate: () => {
        throw new Error('blocked by a permissions policy');
      },
    });
    expect(blocked?.(14)).toBe(false);
  });
});

describe('buzzOnCommands', () => {
  const seat: Command = { t: 1, kind: 'seat', partId: 'gear_a', socket: 's1' };
  const pullFaulty: Command = { t: 2, kind: 'pull', partId: 'worn', socket: 's1' };
  const pullOther: Command = { t: 3, kind: 'pull', partId: 'gear_a', socket: 's2' };
  const run: Command = { t: 4, kind: 'run' };

  it('buzzes for a seat and for pulling the faulty part, and for nothing else', () => {
    let listener: ((cmd: Command) => void) | null = null;
    const bus = {
      subscribe: (cb: (cmd: Command) => void) => {
        listener = cb;
        return () => {
          listener = null;
        };
      },
    };
    const pulses: string[] = [];
    const off = buzzOnCommands({ pulse: (kind) => (pulses.push(kind), true) }, 'worn', bus);
    for (const cmd of [seat, pullOther, run, pullFaulty]) listener!(cmd);
    expect(pulses).toEqual(['seat', 'fault']);
    off();
    expect(listener).toBeNull();
  });
});

describe('townLightsHour', () => {
  it('follows the clock on auto and holds a fixed hour for day or night, whatever the clock says', () => {
    for (let hour = 0; hour < 24; hour++) {
      expect(townLightsHour('auto', hour)).toBe(hour);
      expect(isNightHour(townLightsHour('day', hour)), `day at ${hour}`).toBe(false);
      expect(isNightHour(townLightsHour('night', hour)), `night at ${hour}`).toBe(true);
    }
    expect(DAY_HOUR).not.toBe(NIGHT_HOUR);
  });
});
