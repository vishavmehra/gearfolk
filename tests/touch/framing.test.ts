import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BENCH_BOX,
  MACHINE_TOP_M,
  PORTRAIT_BENCH_BAND,
  PORTRAIT_CAMERA,
  PORTRAIT_HINT_BAND,
  PORTRAIT_YAW,
  PREVIEW_VIEW,
  STAGE_ORIGIN,
  TOWN_BOX,
  TOWN_CROP_M,
  benchFrame,
  benchInsets,
  benchPortrait,
  benchView,
  portraitBoxes,
  portraitView,
  townCrop,
  townFrame,
  townInsets,
  townView,
} from '../../src/client/world/stage-framing';
import { PLOTS } from '../../src/client/world/town/layout';
import type { StageBox, StageFrame } from '../../src/client/world/stage-framing';
import { XRAY_SHELL } from '../../src/client/world/town/xray-view';

/** Where a stage-local point lands in a window of `w` x `h` CSS pixels, through three.js' own projection with the frame applied and the stage turned as the game turns it in portrait. */
function projector(w: number, h: number, frame: StageFrame, machine?: string, view = benchView(w, h, machine)): (x: number, y: number, z: number) => { x: number; y: number } {
  const { camera: pose, yaw } = view;
  const camera = new PerspectiveCamera(pose.fovDeg, w / h, 0.01, 20);
  camera.position.set(...pose.position);
  camera.lookAt(...pose.lookAt);
  camera.zoom = frame.zoom;
  camera.setViewOffset(w, h, frame.offsetX, frame.offsetY, w, h);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return (x, y, z) => {
    const v = new Vector3(STAGE_ORIGIN[0] + x * Math.cos(yaw) + z * Math.sin(yaw), STAGE_ORIGIN[1] + y, STAGE_ORIGIN[2] - x * Math.sin(yaw) + z * Math.cos(yaw)).project(camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  };
}

const cornersOf = (box: StageBox): Array<[number, number, number]> =>
  [box.min[0], box.max[0]].flatMap((x) => [box.min[1], box.max[1]].flatMap((y) => [box.min[2], box.max[2]].map((z): [number, number, number] => [x, y, z])));

function extent(points: Array<{ x: number; y: number }>): { left: number; right: number; top: number; bottom: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

const PHONES = [
  [390, 844],
  [360, 740],
  [375, 667],
  [412, 915],
] as const;

describe('benchFrame (the race bench in portrait)', () => {
  for (const [w, h] of PHONES) {
    for (const machine of Object.keys(MACHINE_TOP_M)) {
      it(`keeps the tray and the ${machine} in the top ${PORTRAIT_BENCH_BAND * 100}% with a margin all round, at ${w}x${h}`, () => {
        const at = projector(w, h, benchFrame(w, h, undefined, machine), machine);
        const e = extent(portraitBoxes(machine).flatMap((b) => cornersOf(b).map((c) => at(...c))));
        expect(e.left).toBeGreaterThanOrEqual(0.01 * w); // a margin each side
        expect(e.right).toBeLessThanOrEqual(0.99 * w);
        expect(e.top).toBeGreaterThanOrEqual(PORTRAIT_HINT_BAND * h - 1); // clear of the timer bar and of the hint slip under it
        expect(e.bottom).toBeLessThanOrEqual(PORTRAIT_BENCH_BAND * h); // the tray is above the thumb zone: the HUD dock is below it
      });
    }

    it(`puts the parts tray below the machine and within the thumb's reach, at ${w}x${h}`, () => {
      const at = projector(w, h, benchFrame(w, h, undefined, 'music_box'), 'music_box');
      const tray = at(-0.155, 0.03, 0.275);
      expect(tray.y).toBeGreaterThan(at(0, 0.03, 0.275).y + 0.2 * h); // the tray is the lower one
      expect(tray.y).toBeGreaterThan(0.45 * h); // and in the lower half of the picture, just above the dock
      expect(tray.y).toBeLessThan(PORTRAIT_BENCH_BAND * h);
    });

    it(`makes the machine big enough to touch the parts of at ${w}x${h}`, () => {
      const at = projector(w, h, benchFrame(w, h, undefined, 'music_box'), 'music_box');
      const cm = (from: [number, number, number], to: [number, number, number], length: number): number => Math.hypot(at(...from).x - at(...to).x, at(...from).y - at(...to).y) / length;
      const along = cm([-0.025, 0.03, 0.275], [0.025, 0.03, 0.275], 5); // CSS pixels per cm down the bench, the way the tray and the machine are lined up (foreshortened by the camera's pitch)
      const across = cm([0, 0.03, 0.235], [0, 0.03, 0.315], 8); // and across it
      expect(along).toBeGreaterThan(0.0135 * h); // 11.4 at 844: the old rolled bench's long axis, which was all it had
      expect(across).toBeGreaterThan(1.1 * along); // the machine is wider on screen than the foreshortened axis
    });
  }

  it('turns the stage a quarter so the key side runs away from the player, and looks at it from above and in front', () => {
    expect(PORTRAIT_YAW).toBeCloseTo(Math.PI / 2, 6);
    const pitchOf = (machine: string): number => {
      const { camera } = portraitView(machine);
      expect(camera.position[1]).toBeGreaterThan(camera.lookAt[1] + 0.5); // well above the bench
      expect(camera.position[2]).toBeGreaterThan(camera.lookAt[2]); // in front of it: the camera is on the player's side
      expect(camera.lookAt).toEqual([0.265, 0.68, -0.9]); // the middle of the tray and the machine once the stage is turned: stage-local (-0.05, 0.08, 0.265)
      return (Math.atan2(camera.position[1] - camera.lookAt[1], camera.position[2] - camera.lookAt[2]) * 180) / Math.PI;
    };
    expect(pitchOf('music_box')).toBeCloseTo(62, 0); // steeper than the preview's 33 degrees: the mechanism and the tray are seen from above
    expect(pitchOf('belfry')).toBeCloseTo(55, 0); // a tower keeps its height on screen
    expect(portraitView('well').camera).not.toBe(PORTRAIT_CAMERA);
    expect(portraitView('music_box').camera).toBe(PORTRAIT_CAMERA);
    expect(portraitView('music_box').yaw).toBe(PORTRAIT_YAW);
  });

  it('knows the height of every machine that can be raced', () => {
    for (const machine of Object.keys(XRAY_SHELL)) expect(MACHINE_TOP_M[machine], machine).toBeGreaterThan(0);
  });

  it('leaves the thumb zone at the bottom of a portrait window empty of the bench, and the hint slip band at the top', () => {
    const insets = benchInsets(390, 844);
    expect(insets.bottom).toBeCloseTo(844 * (1 - PORTRAIT_BENCH_BAND), 0);
    expect(insets.left + insets.right).toBe(0);
    expect(insets.top).toBeCloseTo(844 * PORTRAIT_HINT_BAND, 0);
  });

  it('keeps the authored view on a landscape window and still fits the box', () => {
    const [w, h] = [1280, 800];
    expect(benchPortrait(w, h)).toBe(false);
    expect(benchView(w, h)).toBe(PREVIEW_VIEW);
    const insets = benchInsets(w, h);
    expect(insets.bottom).toBeLessThan(0.2 * h);
    const at = projector(w, h, benchFrame(w, h));
    const e = extent(cornersOf(BENCH_BOX).map((c) => at(...c)));
    expect(e.bottom).toBeLessThanOrEqual(h - insets.bottom + 0.5);
    expect(e.top).toBeGreaterThanOrEqual(insets.top - 0.5);
  });

  it('frames a smaller box (the part of the bench a race shows) larger than the whole bench', () => {
    const small: StageBox = { min: [-0.1, 0, 0.2], max: [0.1, 0.17, 0.35] };
    expect(benchFrame(1280, 800, small).zoom).toBeGreaterThan(benchFrame(1280, 800).zoom);
    expect(benchFrame(390, 844, small).zoom).toBeGreaterThan(benchFrame(390, 844).zoom * 0.99);
  });
});

describe('townFrame (See Tockton)', () => {
  for (const [w, h] of PHONES) {
    it(`shows the street upright and close on a phone at ${w}x${h}: the stage is not turned, the camera is in front and above, the houses fill the width`, () => {
      const view = townView(w, h, PLOTS.plot_music_box.x);
      expect(view.yaw).toBe(0); // the stage unturned: the houses are upright, as on a desktop
      expect(view.camera.position[2]).toBeGreaterThan(view.camera.lookAt[2]); // in front of the street
      expect(view.camera.position[1]).toBeGreaterThan(view.camera.lookAt[1]); // above it
      const frame = townFrame(w, h, PLOTS.plot_music_box.x);
      const at = projector(w, h, frame, undefined, view);
      const e = extent(cornersOf(townCrop(PLOTS.plot_music_box.x)).map((c) => at(...c)));
      const free = townInsets(w, h);
      expect(e.right - e.left, 'the crop fills most of the width').toBeGreaterThan(0.9 * w);
      expect(e.left).toBeGreaterThanOrEqual(0.005 * w);
      expect(e.right).toBeLessThanOrEqual(0.995 * w);
      expect(e.top).toBeGreaterThanOrEqual(free.top - 1);
      expect(e.bottom).toBeLessThanOrEqual(h - free.bottom + 1);
    });

    it(`has every district's pad in the crop when it is the day's, and the square always, at ${w}x${h}`, () => {
      for (const plot of Object.values(PLOTS)) {
        const view = townView(w, h, plot.x);
        const crop = townCrop(plot.x);
        expect(plot.x - plot.halfW, plot.id).toBeGreaterThanOrEqual(crop.min[0] - 1e-9);
        expect(plot.x + plot.halfW, plot.id).toBeLessThanOrEqual(crop.max[0] + 1e-9);
        expect(crop.min[0] <= 0 && crop.max[0] >= 0, `${plot.id}: the square (x = 0) is in view`).toBe(true);
        const at = projector(w, h, townFrame(w, h, plot.x), undefined, view);
        for (const c of [-plot.halfW, plot.halfW]) expect(at(plot.x + c, 0.05, plot.z).x, plot.id).toBeGreaterThan(0);
        expect(at(plot.x + plot.halfW, 0.05, plot.z).x, plot.id).toBeLessThan(w);
        expect(at(plot.x - plot.halfW, 0.05, plot.z).x, plot.id).toBeGreaterThan(0);
      }
      expect(TOWN_CROP_M).toBeLessThan(TOWN_BOX.max[0] - TOWN_BOX.min[0]);
    });
  }

  it('keeps the whole street and the authored camera on a wide window', () => {
    expect(townView(1280, 800)).toBe(PREVIEW_VIEW);
    expect(townFrame(1280, 800)).toEqual(benchFrame(1280, 800, TOWN_BOX));
  });
});
