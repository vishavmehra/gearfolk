import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gatherHits, MIN_TARGET_PX, pointOn, TAP_REACH_PX, toScreen } from '../../src/client/touch/pick';
import type { PickItems } from '../../src/client/touch/pick';

const W = 390;
const H = 844;

function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(45, W / H, 0.01, 20);
  c.position.set(0, 0.35, 0.3);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  c.updateProjectionMatrix();
  return c;
}

const box = (scene: Scene, x: number, size = 0.01): Mesh => {
  const m = new Mesh(new BoxGeometry(size, size, size), new MeshBasicMaterial());
  m.position.set(x, 0, 0);
  scene.add(m);
  m.updateMatrixWorld(true);
  return m;
};

const empty = (scene: Scene, x: number): Object3D => {
  const o = new Object3D();
  o.position.set(x, 0, 0);
  scene.add(o);
  o.updateMatrixWorld(true);
  return o;
};

const screenOf = (cam: PerspectiveCamera, o: Object3D): { x: number; y: number } => toScreen(o.getWorldPosition(new Vector3()), cam, W, H, { x: 0, y: 0 });

describe('gatherHits (what is under a fingertip)', () => {
  it('makes a 1 cm part a 44 px target: a tap 20 px off its middle still hits it, dead on', () => {
    const cam = camera();
    const scene = new Scene();
    const gear = box(scene, 0);
    const items: PickItems = { parts: [{ partId: 'gear_20', socket: null, key: false, object: gear }], sockets: [], plaques: [] };
    const p = screenOf(cam, gear);
    expect(gatherHits(items, cam, W, H, p.x, p.y)).toMatchObject([{ kind: 'part', partId: 'gear_20', socket: null, distPx: 0 }]);
    const near = gatherHits(items, cam, W, H, p.x + MIN_TARGET_PX / 2 - 2, p.y);
    expect(near[0]).toMatchObject({ kind: 'part', distPx: 0 });
  });

  it('counts a tap just outside the target (within the reach) and not one beyond it', () => {
    const cam = camera();
    const scene = new Scene();
    const gear = box(scene, 0);
    const items: PickItems = { parts: [{ partId: 'g', socket: null, key: false, object: gear }], sockets: [], plaques: [] };
    const p = screenOf(cam, gear);
    const edge = MIN_TARGET_PX / 2;
    const out = gatherHits(items, cam, W, H, p.x + edge + 6, p.y);
    expect(out).toHaveLength(1);
    expect(out[0].distPx).toBeCloseTo(6, 0);
    expect(gatherHits(items, cam, W, H, p.x + edge + TAP_REACH_PX + 3, p.y)).toEqual([]);
  });

  it('lists the kinds with their ids: a seated key, a socket, a plaque', () => {
    const cam = camera();
    const scene = new Scene();
    const key = box(scene, -0.06);
    const seat = empty(scene, 0.0);
    const sign = box(scene, 0.06, 0.03);
    const items: PickItems = {
      parts: [{ partId: 'winding_key', socket: 'key_seat', key: true, object: key }],
      sockets: [{ id: 'drive', object: seat }],
      plaques: [{ name: 'UI_Run', object: sign }],
    };
    const at = (o: Object3D) => screenOf(cam, o);
    expect(gatherHits(items, cam, W, H, at(key).x, at(key).y)[0]).toMatchObject({ kind: 'key', socket: 'key_seat' });
    expect(gatherHits(items, cam, W, H, at(seat).x, at(seat).y)[0]).toMatchObject({ kind: 'socket', socket: 'drive' });
    expect(gatherHits(items, cam, W, H, at(sign).x, at(sign).y)[0]).toMatchObject({ kind: 'plaque', name: 'UI_Run' });
  });

  it('lists the hit nearest the camera first', () => {
    const cam = camera();
    const scene = new Scene();
    const far = box(scene, 0);
    const near = box(scene, 0);
    near.position.copy(cam.position).sub(far.position).normalize().multiplyScalar(0.05); // on the same line of sight, closer to the lens
    near.updateMatrixWorld(true);
    const items: PickItems = {
      parts: [
        { partId: 'far', socket: null, key: false, object: far },
        { partId: 'near', socket: null, key: false, object: near },
      ],
      sockets: [],
      plaques: [],
    };
    const p = screenOf(cam, near);
    expect(gatherHits(items, cam, W, H, p.x, p.y).map((h) => (h.kind === 'part' ? h.partId : ''))).toEqual(['near', 'far']);
  });
});

describe('gatherHits: targets that overlap', () => {
  it('reports how far the pointer is from the middle of each, so the nearer middle can win', () => {
    const cam = camera();
    const scene = new Scene();
    const a = box(scene, 0);
    const b = box(scene, 0.002); // 2 mm away: a few pixels on a phone, inside each other's 44 px target
    const items: PickItems = {
      parts: [
        { partId: 'a', socket: 'one', key: false, object: a },
        { partId: 'b', socket: 'two', key: false, object: b },
      ],
      sockets: [],
      plaques: [],
    };
    const at = screenOf(cam, b);
    const hits = gatherHits(items, cam, W, H, at.x, at.y);
    expect(hits).toHaveLength(2);
    expect(hits.every((h) => h.distPx === 0)).toBe(true);
    const centre = (id: string): number => (hits.find((h) => h.kind === 'part' && h.partId === id) as { centrePx: number }).centrePx;
    expect(centre('b')).toBeLessThan(centre('a'));
  });
});

describe('what the pointer is on (two parts a few pixels apart)', () => {
  it('records how far along the ray the part under the pointer is, and none for a part it misses', () => {
    const cam = camera();
    const scene = new Scene();
    const on = box(scene, 0);
    const off = box(scene, 0.012); // its target still contains the pointer, its mesh does not
    const items: PickItems = {
      parts: [
        { partId: 'on', socket: null, key: false, object: on },
        { partId: 'off', socket: null, key: false, object: off },
      ],
      sockets: [],
      plaques: [],
    };
    const p = screenOf(cam, on);
    const hits = gatherHits(items, cam, W, H, p.x, p.y);
    expect(hits.find((h) => h.kind === 'part' && h.partId === 'on')?.rayM).toBeGreaterThan(0.3);
    expect(hits.find((h) => h.kind === 'part' && h.partId === 'off')?.rayM).toBeUndefined();
  });

  it('pointOn finds a point where the part is what a finger would be on, even with a neighbour in front', () => {
    const cam = camera();
    const scene = new Scene();
    const back = box(scene, 0, 0.02);
    const front = box(scene, 0.004, 0.02);
    front.position.y = 0.012; // nearer the camera, covering the back part's upper half
    front.updateMatrixWorld(true);
    const at = pointOn(back, [back, front], cam, W, H);
    expect(at).not.toBeNull();
    const hits = gatherHits({ parts: [{ partId: 'back', socket: null, key: false, object: back }, { partId: 'front', socket: null, key: false, object: front }], sockets: [], plaques: [] }, cam, W, H, (at as { x: number }).x, (at as { y: number }).y);
    const [bk, fr] = [hits.find((h) => h.kind === 'part' && h.partId === 'back'), hits.find((h) => h.kind === 'part' && h.partId === 'front')];
    expect(bk?.rayM).toBeDefined();
    expect(fr?.rayM === undefined || (bk?.rayM as number) <= fr.rayM).toBe(true);
  });
});
