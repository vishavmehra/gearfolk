import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BENCH_BOX, PORTRAIT_BENCH_BAND, PREVIEW_CAMERA, STAGE_ORIGIN, benchFrame, benchInsets } from '../../src/client/world/stage-framing';
import type { StageBox, StageFrame } from '../../src/client/world/stage-framing';

/** Where the box's eight corners land in a window of `w` x `h` CSS pixels, through three.js' own projection with the frame applied. */
function project(w: number, h: number, frame: StageFrame, box: StageBox): Array<{ x: number; y: number }> {
  const camera = new PerspectiveCamera(PREVIEW_CAMERA.fovDeg, w / h, 0.01, 20);
  camera.position.set(...PREVIEW_CAMERA.position);
  camera.lookAt(...PREVIEW_CAMERA.lookAt);
  camera.zoom = frame.zoom;
  camera.setViewOffset(w, h, frame.offsetX, frame.offsetY, w, h);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const out: Array<{ x: number; y: number }> = [];
  for (const x of [box.min[0], box.max[0]]) {
    for (const y of [box.min[1], box.max[1]]) {
      for (const z of [box.min[2], box.max[2]]) {
        const v = new Vector3(STAGE_ORIGIN[0] + x, STAGE_ORIGIN[1] + y, STAGE_ORIGIN[2] + z).project(camera);
        out.push({ x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h });
      }
    }
  }
  return out;
}

describe('benchFrame (the race bench in portrait)', () => {
  for (const [w, h] of [
    [390, 844],
    [360, 740],
    [375, 667],
    [412, 915],
  ] as const) {
    it(`keeps the bench box in the top ${PORTRAIT_BENCH_BAND * 100}% with a margin all round, at ${w}x${h}`, () => {
      const points = project(w, h, benchFrame(w, h), BENCH_BOX);
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      expect(left).toBeGreaterThanOrEqual(0.02 * w); // a margin each side
      expect(right).toBeLessThanOrEqual(0.98 * w);
      expect(top).toBeGreaterThanOrEqual(0.04 * h); // clear of the timer bar
      expect(bottom).toBeLessThanOrEqual(PORTRAIT_BENCH_BAND * h - 0.01 * h); // clear of the thumb zone
      expect(right - left).toBeGreaterThan(0.85 * w); // and as large as the width allows
    });
  }

  it('leaves the bottom 28% of a portrait window empty of the bench (the thumb zone)', () => {
    const insets = benchInsets(390, 844);
    expect(insets.bottom).toBeCloseTo(844 * (1 - PORTRAIT_BENCH_BAND), 0);
    expect(insets.left + insets.right).toBe(0);
  });

  it('uses the preview margins on a landscape window and still fits the box', () => {
    const [w, h] = [1280, 800];
    const insets = benchInsets(w, h);
    expect(insets.bottom).toBeLessThan(0.2 * h);
    const points = project(w, h, benchFrame(w, h), BENCH_BOX);
    expect(Math.max(...points.map((p) => p.y))).toBeLessThanOrEqual(h - insets.bottom + 0.5);
    expect(Math.min(...points.map((p) => p.y))).toBeGreaterThanOrEqual(insets.top - 0.5);
  });

  it('frames a smaller box (the part of the bench a race shows) larger than the whole bench', () => {
    const play: StageBox = { min: [-0.225, 0, 0.15], max: [0.12, 0.17, 0.4] };
    expect(benchFrame(390, 844, play).zoom).toBeGreaterThan(benchFrame(390, 844).zoom);
  });
});
