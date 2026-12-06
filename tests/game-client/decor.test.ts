import { BoxGeometry, Box3, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from '@iwsdk/core';
import { describe, expect, it, vi } from 'vitest';
import { ANCHOR_SPOTS, DecorBench, PROP_SIZE_M, pickAnchor } from '../../src/client/world/decor';
import type { MaterialRegistry } from '../../src/client/world/materials';
import { flourishAnchors } from '../../src/shared/race';

const anchors = flourishAnchors('music_box');
const materials = { get: () => undefined, has: () => false, owns: () => false, names: () => [] } as unknown as MaterialRegistry;
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A prop that is 10 cm wide and 4 cm tall, off-centre, so the scaling and the standing are both tested. */
const source = (): Promise<{ scene: Group; animations: [] }> => {
  const scene = new Group();
  const m = new Mesh(new BoxGeometry(0.1, 0.04, 0.05), new MeshBasicMaterial());
  m.position.set(0.3, 0.5, -0.2);
  scene.add(m);
  return Promise.resolve({ scene, animations: [] });
};

function bench(over: Partial<ConstructorParameters<typeof DecorBench>[0]> = {}): { bench: DecorBench; stage: Group } {
  const stage = new Group();
  return { stage, bench: new DecorBench({ stage, machine: 'music_box', materials, source, manifest: () => Promise.resolve({ lamp: 'assets/models/x/lamp.glb', bell: 'assets/models/x/bell.glb' }), ...over }) };
}

describe('pickAnchor', () => {
  const pts = [{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 150, y: 100 }, { id: 'c', x: 200, y: 100 }];
  it('takes the nearest anchor within reach, and none outside it', () => {
    expect(pickAnchor(pts, 108, 104, 56)).toBe('a');
    expect(pickAnchor(pts, 140, 100, 56)).toBe('b');
    expect(pickAnchor(pts, 400, 400, 56)).toBeNull();
    expect(pickAnchor([], 1, 1)).toBeNull();
  });
});

describe('DecorBench', () => {
  it('stands each flourish on its anchor, scaled to the strip, resting on the bench', async () => {
    const { bench: b, stage } = bench();
    b.show({ [anchors[1]]: 'lamp' });
    await flush();
    const holder = stage.getObjectByName(`${anchors[1]}:lamp`);
    expect(holder?.position.toArray()).toEqual([...ANCHOR_SPOTS[1]]);
    holder?.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(holder!);
    const size = box.getSize(new Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(PROP_SIZE_M, 4);
    expect(box.min.y).toBeCloseTo(ANCHOR_SPOTS[1][1], 4); // its foot is on the bench top
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(ANCHOR_SPOTS[1][0], 4); // centred on the anchor
  });

  it('shows exactly what it is told: a changed or cleared anchor loses its old prop', async () => {
    const { bench: b, stage } = bench();
    b.show({ [anchors[0]]: 'lamp', [anchors[2]]: 'bell' });
    await flush();
    b.show({ [anchors[0]]: 'bell' });
    await flush();
    expect(stage.getObjectByName(`${anchors[0]}:lamp`)).toBeUndefined();
    expect(stage.getObjectByName(`${anchors[0]}:bell`)).toBeDefined();
    expect(stage.getObjectByName(`${anchors[2]}:bell`)).toBeUndefined();
    b.show({});
    expect(stage.getObjectByName('Flourishes')?.children.filter((c) => c.name.includes(':'))).toHaveLength(0);
  });

  it('draws a token for an item with no prop, or whose file will not load, and ignores ids that are not anchors', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bench: b, stage } = bench({ source: () => Promise.reject(new Error('404')) });
    b.show({ [anchors[0]]: 'lamp', [anchors[1]]: 'oil_can', not_an_anchor: 'bell' });
    await flush();
    for (const a of [anchors[0], anchors[1]]) expect(stage.getObjectByName(`${a}:${a === anchors[0] ? 'lamp' : 'oil_can'}`)?.children).toHaveLength(1);
    expect(stage.getObjectByName('not_an_anchor:bell')).toBeUndefined();
    warn.mockRestore();
  });

  it('marks show and hide, and a tap on an anchor on the screen picks it', () => {
    const { bench: b, stage } = bench();
    expect(stage.getObjectByName('FlourishMarks')?.visible).toBe(false);
    b.marks(true);
    expect(stage.getObjectByName('FlourishMarks')?.visible).toBe(true);
    const camera = new PerspectiveCamera(45, 390 / 844, 0.1, 10);
    camera.position.set(ANCHOR_SPOTS[1][0], 0.6, ANCHOR_SPOTS[1][2] + 0.5);
    camera.lookAt(...ANCHOR_SPOTS[1]);
    const points = b.screenPoints(camera, 390, 844);
    expect(points.map((p) => p.id)).toEqual(anchors);
    const middle = points[1];
    expect(Math.abs(middle.x - 195)).toBeLessThan(2); // the camera looks straight at it
    expect(b.anchorAt(camera, 390, 844, middle.x + 4, middle.y - 4)).toBe(anchors[1]);
    expect(b.anchorAt(camera, 390, 844, 10, 10)).toBeNull();
  });
});
