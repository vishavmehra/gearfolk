// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { pipPath, windWords } from '../../src/client/ui/wind';

describe('windWords', () => {
  it('counts the units and names the next step', () => {
    expect(windWords(0, 8)).toEqual({ title: 'Wound 0 of 8', hint: 'Tap the key to wind it' });
    expect(windWords(3, 8).title).toBe('Wound 3 of 8');
    expect(windWords(8, 8).hint).toBe('Fully wound. Press Run');
  });
  it('clamps what the key reports to the dial', () => {
    expect(windWords(-2, 8).title).toBe('Wound 0 of 8');
    expect(windWords(11, 8).title).toBe('Wound 8 of 8');
  });
  it('never says drag, which a finger on a phone is not asked to do', () => {
    for (const u of [0, 1, 4, 8]) expect(Object.values(windWords(u, 8)).join(' ')).not.toMatch(/drag|pinch|grab|hand/i);
  });
});

describe('pipPath', () => {
  it('gives each pip its own arc, clockwise from the top, with a gap between neighbours', () => {
    const paths = Array.from({ length: 8 }, (_, i) => pipPath(i, 8));
    expect(new Set(paths).size).toBe(8);
    expect(paths[0]).toMatch(/^M 2[0-9.]+ [0-9.]+ A 15 15 0 0 1 /); // the first starts just right of the top (x past the middle, y near the top)
    const end = (d: string): string => d.split('A 15 15 0 0 1 ')[1];
    const start = (d: string): string => d.slice(2).split(' A')[0];
    expect(end(paths[0])).not.toBe(start(paths[1])); // the gap
  });
});
