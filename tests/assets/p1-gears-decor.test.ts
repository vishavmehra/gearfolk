// P1.1 open builds: the 18- and 22-tooth spur gears carry the same node names, extras and material slot as their siblings;
// P1.2 flourishes: every decor.json path is a shipped GLB file. The two decor items with no fitting prop are listed in NO_PROP.
import { describe, expect, it } from 'vitest';
import { PUBLIC_DIR, fs, glbJson, socketCount } from './glb';

const NEW_GEARS = [18, 22] as const;
// Decor ids of DECOR_ITEMS (src/shared/lists.ts) with no fitting small prop in the repo yet.
const NO_PROP = ['oil_can', 'flower_pot'];

interface GltfNode { name?: string; extras?: { gf?: Record<string, unknown> } }
const nodesOf = (path: string): GltfNode[] => (JSON.parse(glbJson(path)) as { nodes?: GltfNode[] }).nodes ?? [];

describe('spur gear GLBs 18 and 22 teeth', () => {
  it.each(NEW_GEARS)('%i teeth: gear node, gf extras and collider as the siblings', (teeth) => {
    const path = `assets/models/shared/spur_gear/gear_spur_${teeth}_m1.glb`;
    const json = JSON.parse(glbJson(path)) as { materials?: { name?: string }[]; nodes?: GltfNode[] };
    const gear = (json.nodes ?? []).find((n) => n.name === `GearSpur${teeth}_M1`);
    expect(gear).toBeDefined();
    expect(gear?.extras?.gf).toMatchObject({ id: `gear_spur_${teeth}_m1`, family: 'spur_gear', teeth, moduleMm: 2.5, rotationAxis: '+Z' });
    expect(typeof gear?.extras?.gf?.tipRadiusM).toBe('number');
    const collider = (json.nodes ?? []).find((n) => n.name === 'COL_Grab');
    expect(collider?.extras?.gf).toMatchObject({ type: 'collider', shape: 'sphere', purpose: 'grab' });
    expect(json.materials?.map((m) => m.name)).toEqual(['Mat_AgedBrass']);
    expect(socketCount(path)).toBe(1);
  });

  it.each(NEW_GEARS)('%i teeth: no old two-letter extras key and no extras missing gf', (teeth) => {
    const path = `assets/models/shared/spur_gear/gear_spur_${teeth}_m1.glb`;
    expect(glbJson(path).includes(`"${'w' + 'u'}"`)).toBe(false);
    for (const node of nodesOf(path)) {
      if (node.extras) expect(Object.keys(node.extras)).toEqual(['gf']);
    }
  });
});

describe('decor.json', () => {
  const decor = JSON.parse(new TextDecoder().decode(fs.readFileSync(`${PUBLIC_DIR}/assets/decor.json`))) as Record<string, string>;

  it('maps the decor ids that have a prop, and only those, to existing GLB files', () => {
    const ids = Object.keys(decor).sort();
    expect(ids).toEqual(['bell', 'bow', 'brass_key', 'lamp', 'pocket_watch', 'spare_cog']);
    for (const [id, path] of Object.entries(decor)) {
      expect(path.endsWith('.glb'), id).toBe(true);
      expect(() => fs.readFileSync(`${PUBLIC_DIR}/${path}`), `${id} -> ${path}`).not.toThrow();
      expect(glbJson(path).startsWith('{'), id).toBe(true);
    }
  });

  it('lists the gaps explicitly', () => {
    for (const id of NO_PROP) expect(decor[id]).toBeUndefined();
  });
});
