import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gatherHits, MIN_TARGET_PX, TAP_REACH_PX, toScreen } from '../../src/client/touch/pick';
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
    expect(gatherHits(items, cam, W, H, p.x, p.y)).toEqual([{ kind: 'part', partId: 'gear_20', socket: null, distPx: 0, ref: undefined }]);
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
