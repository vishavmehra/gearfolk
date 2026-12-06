import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { PLATE_NORMAL_X, SKIN_RADIUS, trimLidWebs } from '../src/client/world/materials/lid-webs';

/** One triangle: three points sharing a normal. Lid frame: y up from 0 to 0.03, z across +-0.045, x along the lid. */
type Tri = { at: [number, number, number]; normal: [number, number, number] };

function lidGeometry(tris: Tri[]): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      position.push(t.at[0] + (k === 1 ? 0.001 : 0), t.at[1] + (k === 2 ? 0.001 : 0), t.at[2]);
      normal.push(...t.normal);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(tris.flatMap((_, i) => [i * 3, i * 3 + 1, i * 3 + 2]));
  return g;
}

const plate: Tri = { at: [0.05, 0.012, 0.0], normal: [1, 0, 0] }; // +x face in the middle of the vault
const plateBack: Tri = { at: [0.04, 0.012, 0.0], normal: [-1, 0, 0] };
const skinSide: Tri = { at: [0.05, 0.0, 0.045], normal: [1, 0, 0] }; // +x face at the edge of the vault: the visible strap edge
const outer: Tri = { at: [0.05, 0.03, 0.0], normal: [0, 1, 0] }; // the strap's top
const under: Tri = { at: [0.05, 0.0, 0.0], normal: [0, -1, 0] };
// the extent of the lid: the bounding box needs the corners, which the skin and outer faces give (y 0..0.03, z +-0.045)
const edgeL: Tri = { at: [0.0, 0.0, -0.045], normal: [0, 0, -1] };

function lidMesh(name: string, material: string, tris: Tri[]): Mesh {
  const mesh = new Mesh(lidGeometry(tris), new MeshStandardMaterial());
  mesh.name = name;
  mesh.material.name = material;
  return mesh;
}

describe('trimLidWebs', () => {
  const all = [plate, plateBack, skinSide, outer, under, edgeL];

  it('drops the plates inside the vault and keeps the strap skin, its top and its underside', () => {
    const mesh = lidMesh('MusicBoxCase_Lid_2', 'Mat_PolishedBrass', all);
    expect(trimLidWebs(mesh)).toBe(2);
    expect(mesh.geometry.getIndex()!.count / 3).toBe(all.length - 2);
  });

  it('does it once: a second call, or a clone sharing the geometry, drops nothing more', () => {
    const mesh = lidMesh('MusicBoxCase_Lid_2', 'Mat_PolishedBrass', all);
    trimLidWebs(mesh);
    expect(trimLidWebs(mesh)).toBe(0);
    const clone = mesh.clone();
    expect(trimLidWebs(clone)).toBe(0);
  });

  it('leaves the lid walnut alone: its end walls face +-x too', () => {
    const walnut = lidMesh('MusicBoxCase_Lid_1', 'Mat_Walnut', all);
    expect(trimLidWebs(walnut)).toBe(0);
    expect(walnut.geometry.getIndex()!.count / 3).toBe(all.length);
  });

  it('leaves polished brass elsewhere alone', () => {
    const pin = lidMesh('Pin_Taper2', 'Mat_PolishedBrass', all);
    expect(trimLidWebs(pin)).toBe(0);
  });

  it('names its thresholds so a retune is one edit', () => {
    expect(PLATE_NORMAL_X).toBeGreaterThan(0.5);
    expect(SKIN_RADIUS).toBeLessThan(1);
  });
});
