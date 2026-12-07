// First-load bytes of a race, per machine (P0.14): at most 6 MiB. The measure script (tools/assets/measure-race-path.mjs) prints the rows.
import { describe, expect, it } from 'vitest';
import { childProcess, proc } from './glb';

const MAX_BYTES = 6 * 1048576;

interface Row {
  id: string;
  total: number;
}

const rows = JSON.parse(
  childProcess.execFileSync(proc.execPath, [`${proc.cwd()}/tools/assets/measure-race-path.mjs`, '--json'], { encoding: 'utf8', timeout: 120_000 }),
) as Row[];

describe('race-path first-load assets', () => {
  it('measures all eight machines, the six of Tockton and the two of Saltwind', () => {
    expect(rows.map((r) => r.id).sort()).toEqual(['belfry', 'carousel', 'clock_tower', 'lighthouse', 'music_box', 'well', 'winch', 'windmill']);
  });
  for (const row of rows) {
    it(`${row.id} is at most 6 MiB`, () => {
      expect(row.total).toBeLessThanOrEqual(MAX_BYTES);
    });
  }
});
