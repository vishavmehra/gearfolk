import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BENCH_BOX, BENCH_ROLL, PORTRAIT_BENCH_BAND, PORTRAIT_PLAY_BOX, PREVIEW_CAMERA, STAGE_ORIGIN, benchFrame, benchInsets, benchRolled } from '../../src/client/world/stage-framing';
import type { StageBox, StageFrame } from '../../src/client/world/stage-framing';

/** Where the box's eight corners land in a window of `w` x `h` CSS pixels, through three.js' own projection with the frame applied (and the camera rolled as the game rolls it in portrait). */
function project(w: number, h: number, frame: StageFrame, box: StageBox): Array<{ x: number; y: number }> {
  const camera = new PerspectiveCamera(PREVIEW_CAMERA.fovDeg, w / h, 0.01, 20);
  camera.position.set(...PREVIEW_CAMERA.position);
  camera.lookAt(...PREVIEW_CAMERA.lookAt);
  if (benchRolled(w, h)) camera.rotateZ(BENCH_ROLL);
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
    it(`keeps the tray and machine in the top ${PORTRAIT_BENCH_BAND * 100}% with a margin all round, at ${w}x${h}`, () => {
      const points = project(w, h, benchFrame(w, h), PORTRAIT_PLAY_BOX);
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      expect(left).toBeGreaterThanOrEqual(0.02 * w); // a margin each side
      expect(right).toBeLessThanOrEqual(0.98 * w);
      expect(top).toBeGreaterThanOrEqual(0.04 * h); // clear of the timer bar
      expect(bottom).toBeLessThanOrEqual(PORTRAIT_BENCH_BAND * h - 0.01 * h); // clear of the thumb zone
      expect(Math.max(right - left, (bottom - top) * (w / (PORTRAIT_BENCH_BAND * h)))).toBeGreaterThan(0.8 * w); // and as large as the window allows
    });

    it(`puts the parts tray below the machine, at ${w}x${h}`, () => {
      const frame = benchFrame(w, h);
      const mid = (box: StageBox): { x: number; y: number } => {
        const ps = project(w, h, frame, box);
        return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
      };
      // The tray's and the machine's places, bench-local x -15.5 cm and 0, on the bench at z = +27.5 cm of the stage.
      const at = (x: number): StageBox => ({ min: [x - 0.05, 0, 0.25], max: [x + 0.05, 0.03, 0.3] });
      expect(mid(at(-0.155)).y).toBeGreaterThan(mid(at(0)).y + 0.1 * h);
    });

    it(`makes the machine big enough to touch the parts of at ${w}x${h}`, () => {
      const frame = benchFrame(w, h);
      const ps = project(w, h, frame, { min: [-0.05, 0.03, 0.25], max: [0.05, 0.03, 0.25] }); // 10 cm along the bench
      const [a, b] = [ps[0], ps[4]]; // the same y and z, x -5 and +5 cm
      expect(Math.hypot(a.x - b.x, a.y - b.y) / 10).toBeGreaterThan(8.5); // CSS pixels per cm: the unrolled bench gave 7.4 at 390x844, this gives 11.4
    });
  }

  it('leaves the bottom 28% of a portrait window empty of the bench (the thumb zone)', () => {
    const insets = benchInsets(390, 844);
    expect(insets.bottom).toBeCloseTo(844 * (1 - PORTRAIT_BENCH_BAND), 0);
    expect(insets.left + insets.right).toBe(0);
  });

  it('keeps the authored view on a landscape window and still fits the box', () => {
    const [w, h] = [1280, 800];
    expect(benchRolled(w, h)).toBe(false);
    const insets = benchInsets(w, h);
    expect(insets.bottom).toBeLessThan(0.2 * h);
    const points = project(w, h, benchFrame(w, h), BENCH_BOX);
    expect(Math.max(...points.map((p) => p.y))).toBeLessThanOrEqual(h - insets.bottom + 0.5);
    expect(Math.min(...points.map((p) => p.y))).toBeGreaterThanOrEqual(insets.top - 0.5);
  });

  it('frames a smaller box (the part of the bench a race shows) larger than the whole bench', () => {
    const play: StageBox = { min: [-0.225, 0, 0.15], max: [0.12, 0.17, 0.4] };
    expect(benchFrame(1280, 800, { min: [-0.1, 0, 0.2], max: [0.1, 0.17, 0.35] }).zoom).toBeGreaterThan(benchFrame(1280, 800, play).zoom);
    expect(benchFrame(390, 844, { min: [-0.1, 0, 0.2], max: [0.1, 0.17, 0.35] }).zoom).toBeGreaterThan(benchFrame(390, 844).zoom);
  });
});
