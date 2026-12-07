import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BENCH_BOX,
  MACHINE_TOP_M,
  PHONE_PITCH_DEG,
  PHONE_YAW_DEG,
  PORTRAIT_CAMERA,
  PORTRAIT_DIAL_PX,
  PORTRAIT_DOCK_PX,
  PORTRAIT_HINT_BAND,
  PORTRAIT_YAW,
  PREVIEW_VIEW,
  STAGE_ORIGIN,
  TOWN_BOX,
  TOWN_CROP_M,
  WOUND_BY_HAND,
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
      it(`keeps the tray and the ${machine} between the hint slip and the controls with a margin all round, at ${w}x${h}`, () => {
        const at = projector(w, h, benchFrame(w, h, undefined, machine), machine);
        const e = extent(portraitBoxes(machine).flatMap((b) => cornersOf(b).map((c) => at(...c))));
        expect(e.left).toBeGreaterThanOrEqual(0.005 * w); // a margin each side (the tray's rim nearly fills the width: it is the widest thing there is)
        expect(e.right).toBeLessThanOrEqual(0.995 * w);
        expect(e.top).toBeGreaterThanOrEqual(PORTRAIT_HINT_BAND * h - 1); // clear of the timer bar and of the hint slip under it
        expect(e.bottom).toBeLessThanOrEqual(h - benchInsets(w, h, machine).bottom); // the tray is above the thumb zone: the HUD dock (and the wind dial, for a machine wound by hand) is below it
      });
    }

    it(`puts the parts tray below the machine and within the thumb's reach, at ${w}x${h}`, () => {
      const at = projector(w, h, benchFrame(w, h, undefined, 'music_box'), 'music_box');
      const tray = at(-0.155, 0.03, 0.275);
      expect(tray.y).toBeGreaterThan(at(0, 0.03, 0.275).y + 0.12 * h); // the tray is the lower one
      expect(tray.y).toBeGreaterThan(0.45 * h); // and in the lower half of the picture, just above the dock
      expect(tray.y).toBeLessThan(h - benchInsets(w, h, 'music_box').bottom);
    });

    it(`makes the machine big enough to touch the parts of at ${w}x${h}`, () => {
      const at = projector(w, h, benchFrame(w, h, undefined, 'music_box'), 'music_box');
      const cm = (from: [number, number, number], to: [number, number, number], length: number): number => Math.hypot(at(...from).x - at(...to).x, at(...from).y - at(...to).y) / length;
      const along = cm([-0.025, 0.03, 0.275], [0.025, 0.03, 0.275], 5); // CSS pixels per cm down the bench, the way the tray and the machine are lined up (foreshortened by the camera's pitch)
      const across = cm([0, 0.03, 0.235], [0, 0.03, 0.315], 8); // and across it
      expect(along).toBeGreaterThan(0.008 * h); // 6.8 at 844: this axis is foreshortened by the camera's low pitch (sin 29 degrees is 0.49), so what counts is the one across it
      expect(across).toBeGreaterThan(0.032 * w); // 12.5 at 390: a 3 cm gear is a 37 px disc, and the touch layer grows every target to 44
      expect(across).toBeGreaterThan(1.1 * along); // the machine is wider on screen than the foreshortened axis
    });
  }

  it('shifts the phone frame along the tray on a Sunday Grand Build, at the Music Box zoom, so the far bracket is on the screen', () => {
    for (const [w, h] of PHONES) {
      const daily = benchFrame(w, h, undefined, 'music_box');
      const grand = benchFrame(w, h, undefined, 'music_box', true);
      expect(grand.zoom).toBeCloseTo(daily.zoom, 3); // the height binds, so the wider box costs no zoom
      const far = (frame: StageFrame): number => projector(w, h, frame, 'music_box')(-0.155, 0.03, 0.37).x; // the second bracket's compartment, the end of the tray
      const near = (frame: StageFrame): number => projector(w, h, frame, 'music_box')(-0.155, 0.03, 0.2).x; // the first of the gears
      if (w === 390) expect(far(daily)).toBeGreaterThan(w); // the daily's frame leaves its centre past the window's edge (405 px of 390)
      expect(far(grand)).toBeLessThan(w - 0.04 * w);
      expect(near(grand)).toBeGreaterThan(0.04 * w);
    }
  });

  it('turns the stage a quarter so the key side runs away from the player, and looks at it from above and in front', () => {
    expect(PORTRAIT_YAW).toBeCloseTo(Math.PI / 2, 6);
    const pitchOf = (machine: string): number => {
      const { camera, yaw } = portraitView(machine);
      expect(camera.position[1]).toBeGreaterThan(camera.lookAt[1] + 0.5); // well above the bench
      expect(camera.position[2]).toBeGreaterThan(camera.lookAt[2]); // in front of it: the camera is on the player's side
      // the middle of the tray and the machine once the stage is turned: stage-local (-0.05, 0.08, 0.265), which is (0.265, 0.68, -0.9) at a quarter turn
      const centre = [STAGE_ORIGIN[0] - 0.05 * Math.cos(yaw) + 0.265 * Math.sin(yaw), STAGE_ORIGIN[1] + 0.08, STAGE_ORIGIN[2] + 0.05 * Math.sin(yaw) + 0.265 * Math.cos(yaw)];
      camera.lookAt.forEach((v, i) => expect(v).toBeCloseTo(centre[i], 3));
      if (yaw === PORTRAIT_YAW) expect(camera.lookAt).toEqual([0.265, 0.68, -0.9]);
      return (Math.atan2(camera.position[1] - camera.lookAt[1], camera.position[2] - camera.lookAt[2]) * 180) / Math.PI;
    };
    for (const machine of Object.keys(MACHINE_TOP_M)) expect(pitchOf(machine), machine).toBeCloseTo(PHONE_PITCH_DEG[machine] ?? 62, 0);
    expect(pitchOf('music_box')).toBeGreaterThan(26); // not far below the authored landscape view (33), which shows every socket
    expect(pitchOf('belfry')).toBeLessThan(pitchOf('music_box')); // a tower keeps its height on screen from a lower camera
    expect(pitchOf('well')).toBeLessThan(pitchOf('music_box'));
    expect(portraitView('well').camera).not.toBe(PORTRAIT_CAMERA);
    expect(portraitView('nonesuch').camera).toBe(PORTRAIT_CAMERA); // a machine that is not listed gets the plain overhead view
    expect(portraitView('windmill').camera.fovDeg).toBe(portraitView('belfry').camera.fovDeg);
    expect(portraitView('windmill').camera.fovDeg).toBeLessThan(25); // a long lens: the near tray does not swell and shrink the machine behind it
    expect(portraitView('music_box').yaw).toBe(PORTRAIT_YAW);
  });

  it("shows Saltwind's two machines front-on: wound by hand, seen from a low camera, with the stage turned less than a quarter", () => {
    for (const machine of ['winch', 'lighthouse']) {
      expect(WOUND_BY_HAND.has(machine), machine).toBe(true); // the key is turned by hand: the wind dial rises over the dock, so the tray stops above it
      expect(PHONE_PITCH_DEG[machine], machine).toBeLessThanOrEqual(32); // the Lighthouse's roof hides its works from high above
      expect(portraitView(machine).yaw, machine).toBe((PHONE_YAW_DEG[machine] * Math.PI) / 180);
      expect(portraitView(machine).yaw, machine).toBeLessThan(PORTRAIT_YAW); // the Winch's gear panel and the Lighthouse's open front face the lens, not the side
      expect(portraitView(machine).yaw, machine).toBeGreaterThan(0); // and the tray still lies beside the machine, not behind it
    }
    expect(Object.keys(PHONE_YAW_DEG).sort()).toEqual(['lighthouse', 'winch']); // every other machine keeps the quarter turn
    expect(portraitView('nonesuch').yaw).toBe(PORTRAIT_YAW);
  });

  it('knows the height of every machine that can be raced', () => {
    for (const machine of Object.keys(XRAY_SHELL)) expect(MACHINE_TOP_M[machine], machine).toBeGreaterThan(0);
  });

  it('leaves the thumb zone at the bottom of a portrait window empty of the bench, and the hint slip band at the top', () => {
    const insets = benchInsets(390, 844);
    expect(insets.bottom).toBe(PORTRAIT_DOCK_PX);
    expect(benchInsets(390, 844, 'belfry').bottom).toBe(PORTRAIT_DIAL_PX); // a machine wound by hand shows the dial over the dock: the tray stops above it
    expect(PORTRAIT_DIAL_PX).toBeGreaterThan(PORTRAIT_DOCK_PX);
    for (const machine of Object.keys(MACHINE_TOP_M)) expect(benchInsets(390, 844, machine).bottom, machine).toBe(WOUND_BY_HAND.has(machine) ? PORTRAIT_DIAL_PX : PORTRAIT_DOCK_PX);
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
