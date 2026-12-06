// The socket count of every GLB (except the Carousel and Clock Tower, which L9 is still changing) must stay as in socket-counts.json.
// To change it on purpose, regenerate the snapshot and say so in the commit.
import { describe, expect, it } from 'vitest';
import { fs, listGlbs, proc, socketCount } from './glb';

const EXCLUDED = ['tockton/carousel/', 'tockton/clock_tower/'];
const snapshot = JSON.parse(new TextDecoder().decode(fs.readFileSync(`${proc.cwd()}/tests/assets/socket-counts.json`))) as Record<string, number>;
const glbs = listGlbs().filter((p) => !EXCLUDED.some((e) => p.includes(e)));

describe('socket counts', () => {
  it('covers every GLB outside the excluded families', () => {
    expect(Object.keys(snapshot).sort()).toEqual(glbs);
  });
  it.each(glbs)('%s keeps its snapshot count', (path) => {
    expect(socketCount(path)).toBe(snapshot[path]);
  });
});
