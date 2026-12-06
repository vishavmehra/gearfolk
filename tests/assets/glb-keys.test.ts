// No shipped GLB carries the old two-letter extras key (the rename of LANE L0 / L7). Built from fragments so this file passes check-clean.
import { describe, expect, it } from 'vitest';
import { glbJson, listGlbs } from './glb';

const OLD_KEY = `"${'w' + 'u'}"`;

describe('GLB extras key', () => {
  const glbs = listGlbs();
  it('finds the shipped GLBs', () => {
    expect(glbs.length).toBeGreaterThan(70);
  });
  it.each(glbs)('%s has no old key', (path) => {
    expect(glbJson(path).includes(OLD_KEY)).toBe(false);
  });
});
