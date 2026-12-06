import { describe, expect, it, vi } from 'vitest';
import { fingerprint, isToday } from '../../src/shared/race';
import { commands } from '../../src/client/touch/commands';

describe('C-RACE helpers', () => {
  it('fingerprint ignores key order and appends decor after a bar', () => {
    expect(fingerprint({ b: 'p2', a: 'p1' })).toBe('a=p1;b=p2');
    expect(fingerprint({ a: 'p1' }, { z: 'd' })).toBe('a=p1|z=d');
    expect(fingerprint({ a: 'p1' }, {})).toBe('a=p1');
  });

  it('isToday compares the UTC day only', () => {
    const t = Date.UTC(2026, 11, 8, 23, 59, 59);
    expect(isToday('2026-12-08', t)).toBe(true);
    expect(isToday('2026-12-09', t)).toBe(false);
    expect(isToday('2026-12-08', Number.NaN)).toBe(false);
  });
});

describe('C-CMD bus', () => {
  it('delivers to every subscriber, stops after unsubscribe, survives a throwing listener', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: string[] = [];
    const offBad = commands.subscribe(() => {
      throw new Error('boom');
    });
    const off = commands.subscribe((c) => seen.push(c.kind));
    commands.emit({ t: 1, kind: 'run' });
    off();
    commands.emit({ t: 2, kind: 'helper' });
    expect(seen).toEqual(['run']);
    expect(err).toHaveBeenCalledTimes(2);
    offBad();
    err.mockRestore();
  });
});
