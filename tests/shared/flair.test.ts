import { describe, expect, it } from 'vitest';
import { flairText } from '../../src/shared/flair';

describe('flairText', () => {
  it('names the streak, or a plain mark when there is none', () => {
    expect(flairText(4)).toBe('Gearfolk 4-day streak');
    expect(flairText(1)).toBe('Gearfolk 1-day streak');
    expect(flairText(0)).toBe('Gearfolk apprentice');
    expect(flairText(-2)).toBe('Gearfolk apprentice');
  });
  it('writes whole days and stays inside the 64-character flair limit', () => {
    expect(flairText(3.9)).toBe('Gearfolk 3-day streak');
    expect(flairText(9999).length).toBeLessThanOrEqual(64);
  });
});
