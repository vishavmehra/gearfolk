import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Grabbed } from '@iwsdk/core';
import { installTouch } from '../../src/client/touch/controller.js';
import { commands } from '../../src/client/touch/commands.js';
import type { Command } from '../../src/client/touch/commands.js';
import { SnappedTo, WindKey } from '../../src/client/world/interaction/components.js';
import { setXRayLens } from '../../src/client/world/interaction/xray-state.js';
import { record, run } from '../interaction/world.js';
import { bench, FakeCanvas } from './rig.js';

let rec = record();
let seen: Command[] = [];
let off = (): void => undefined;
beforeEach(() => {
  rec = record();
  seen = [];
  off = commands.subscribe((c) => seen.push(c));
});
afterEach(() => {
  rec.stop();
  off();
  setXRayLens(false);
});

const count = (type: string): number => rec.intents.filter((i) => i.type === type).length;
const kinds = (): string[] => seen.map((c) => c.kind);

function setup() {
  const b = bench();
  const canvas = new FakeCanvas();
  const touch = installTouch(b.world, b.view, { canvas: canvas as unknown as HTMLElement, reducedMotion: true });
  let now = 1000;
  const tap = (p: { x: number; y: number }, extra = {}): void => {
    canvas.fire('pointerdown', p.x, p.y, now, extra);
    now += 80;
    canvas.fire('pointerup', p.x, p.y, now, extra);
    now += 200;
    run(b.world, 3);
  };
  /** Presses at `from`, moves to `to` in `steps` moves (a frame between each), and lifts. */
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }, steps = 8): void => {
    canvas.fire('pointerdown', from.x, from.y, now);
    for (let i = 1; i <= steps; i++) {
      now += 16;
      canvas.fire('pointermove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, now);
      run(b.world, 1);
    }
    now += 16;
    canvas.fire('pointerup', to.x, to.y, now);
    run(b.world, 30);
  };
  return { ...b, canvas, touch, tap, drag, clock: () => now };
}

describe('touch controller: the repair by taps (tap the faulty part, a tray part, then its socket)', () => {
  it('pulls the faulty part, chooses the fix, seats it: the snapped count goes up', () => {
    const s = setup();
    const snappedBefore = count('snapped');
    s.tap(s.px(s.faulty)); // seated in `drive`
    expect(s.faulty.hasComponent(SnappedTo)).toBe(false);
    expect(count('unsnapped')).toBe(1);
    s.tap(s.px(s.fix)); // a tray part
    expect(s.touch.selected()).toBe('gear_a');
    s.tap(s.px(s.socketNode.Drive)); // its socket
    expect(s.fix.hasComponent(SnappedTo)).toBe(true);
    expect(count('snapped')).toBe(snappedBefore + 1);
    expect(s.touch.selected()).toBeNull();
    expect(seen.map((c) => c.kind)).toEqual(['pull', 'seat']);
    expect(seen[0]).toMatchObject({ kind: 'pull', partId: 'gear_b', socket: 'drive' });
    expect(seen[1]).toMatchObject({ kind: 'seat', partId: 'gear_a', socket: 'drive' });
    expect(seen[1].t).toBeGreaterThanOrEqual(seen[0].t);
  });

  it('sockets that overlap on a small screen: the tap goes to the one that takes the chosen part, not the one nearer the camera', () => {
    const s = setup();
    s.tap(s.px(s.faulty)); // free `drive`
    const at = s.socketNode.Drive.getWorldPosition(s.socketNode.Drive.position.clone());
    s.socketNode.Spring.position.set(at.x, at.y, at.z + 0.01); // the spring seat sits on the drive, a little nearer the camera
    s.socketNode.Spring.updateMatrixWorld(true);
    s.tap(s.px(s.fix));
    s.tap(s.px(s.socketNode.Drive));
    expect(count('rejected')).toBe(0);
    expect(s.fix.hasComponent(SnappedTo)).toBe(true);
    expect(seen[1]).toMatchObject({ kind: 'seat', partId: 'gear_a', socket: 'drive' });
  });

  it('shows a ring at each socket that takes the chosen part, and takes them away when it is let go', () => {
    const s = setup();
    s.tap(s.px(s.faulty)); // free the drive socket
    s.tap(s.px(s.fix));
    const rings = (): number => s.scene.children.filter((o) => o.name === 'TouchRing').length;
    expect(rings()).toBe(1); // `drive` takes the gear; the spring and key seats do not
    s.tap(s.px(s.fix)); // tapping the chosen part again
    expect(s.touch.selected()).toBeNull();
    expect(rings()).toBe(0);
  });

  it('a socket that cannot take the chosen part is `rejected`, nothing is recorded, and the part stays chosen', () => {
    const s = setup();
    s.tap(s.px(s.fix));
    s.tap(s.px(s.socketNode.Spring)); // the spring seat is empty and takes only the spring
    expect(count('rejected')).toBe(1);
    expect(s.fix.hasComponent(SnappedTo)).toBe(false);
    expect(seen).toEqual([]);
    expect(s.touch.selected()).toBe('gear_a');
  });

  it('a socket with a part in it is not a target: with a part chosen, a tap on a seated part still pulls it', () => {
    const s = setup();
    s.tap(s.px(s.fix));
    s.tap(s.px(s.faulty)); // seated in `drive`, which is occupied
    expect(count('rejected')).toBe(0);
    expect(s.faulty.hasComponent(SnappedTo)).toBe(false);
    expect(kinds()).toEqual(['pull']);
  });

  it('a tap on nothing lets go of the chosen part', () => {
    const s = setup();
    s.tap(s.px(s.fix));
    expect(s.touch.selected()).toBe('gear_a');
    s.tap({ x: 20, y: 20 });
    expect(s.touch.selected()).toBeNull();
  });

  it('a tap on the 3D Run plaque clicks it and records `run`; the key winds one unit on a tap', () => {
    const s = setup();
    s.tap(s.px(s.plaque));
    expect(s.clicks).toEqual(['UI_Run']);
    s.tap(s.px(s.key));
    expect(s.key.getValue(WindKey, 'units')).toBe(1);
    expect(kinds()).toEqual(['run', 'wind']);
  });
});

describe('touch controller: drags', () => {
  it('carries a tray part to a socket that takes it, and seats it on release', () => {
    const s = setup();
    s.tap(s.px(s.faulty));
    const before = count('snapped');
    s.drag(s.px(s.fix), s.px(s.socketNode.Drive));
    expect(s.fix.hasComponent(SnappedTo)).toBe(true);
    expect(count('snapped')).toBe(before + 1);
    expect(s.fix.hasComponent(Grabbed)).toBe(false);
    expect(kinds()).toEqual(['pull', 'seat']);
  });

  it('a part let go in the open goes home and nothing is recorded', () => {
    const s = setup();
    s.drag(s.px(s.fix), { x: 300, y: 600 });
    expect(s.fix.hasComponent(SnappedTo)).toBe(false);
    expect(seen).toEqual([]);
    expect((s.fix.object3D as NonNullable<typeof s.fix.object3D>).position.x).toBeCloseTo(-0.1, 3);
  });

  it('dragging a seated part pulls it first, then carries it', () => {
    const s = setup();
    s.drag(s.px(s.faulty), { x: 330, y: 700 });
    expect(kinds()).toEqual(['pull']);
    expect(s.faulty.hasComponent(SnappedTo)).toBe(false);
    expect(count('unsnapped')).toBe(1);
  });

  it('circling the key winds one unit a quarter turn, and records one `wind` command with the total', () => {
    const s = setup();
    const c = s.px(s.key);
    s.canvas.fire('pointerdown', c.x, c.y, 5000); // on the key
    let t = 5000;
    s.canvas.fire('pointermove', c.x + 60, c.y, (t += 16)); // out to a circle round it
    for (let deg = 5; deg <= 360; deg += 5) {
      t += 16;
      s.canvas.fire('pointermove', c.x + 60 * Math.cos((deg * Math.PI) / 180), c.y + 60 * Math.sin((deg * Math.PI) / 180), t);
    }
    s.canvas.fire('pointerup', c.x + 60, c.y, t + 16);
    expect(s.key.getValue(WindKey, 'units')).toBe(4);
    expect(count('wind')).toBe(4);
    expect(count('windEnd')).toBe(1);
    expect(rec.intents.find((i) => i.type === 'windEnd')).toMatchObject({ units: 4, gained: 4 });
    expect(seen).toMatchObject([{ kind: 'wind', units: 4 }]);
  });

  it('turning the key back adds nothing', () => {
    const s = setup();
    const c = s.px(s.key);
    s.canvas.fire('pointerdown', c.x, c.y, 0);
    let t = 16;
    s.canvas.fire('pointermove', c.x + 60, c.y, t);
    const around = (deg: number): void => {
      t += 16;
      s.canvas.fire('pointermove', c.x + 60 * Math.cos((deg * Math.PI) / 180), c.y + 60 * Math.sin((deg * Math.PI) / 180), t);
    };
    for (let d = 5; d <= 180; d += 5) around(d);
    for (let d = 175; d >= 0; d -= 5) around(d);
    s.canvas.fire('pointerup', c.x + 60, c.y, t + 16);
    expect(s.key.getValue(WindKey, 'units')).toBe(2);
  });
});

describe('touch controller: pointers', () => {
  it('a mouse acts through the same path; a right button, a second finger and a resting thumb do not', () => {
    const s = setup();
    const p = s.px(s.faulty);
    s.tap(p, { pointerType: 'mouse', button: 2 });
    expect(s.faulty.hasComponent(SnappedTo)).toBe(true);
    s.canvas.fire('pointerdown', p.x, p.y, 0);
    s.canvas.fire('pointerdown', p.x, p.y, 1, { pointerId: 2, isPrimary: false });
    s.canvas.fire('pointerup', p.x, p.y, 2, { pointerId: 2, isPrimary: false });
    s.canvas.fire('pointerup', p.x, p.y, 3000); // held 3 s: a hold, not a tap
    expect(s.faulty.hasComponent(SnappedTo)).toBe(true);
    s.tap(p, { pointerType: 'mouse' });
    expect(s.faulty.hasComponent(SnappedTo)).toBe(false);
  });

  it('a cancelled pointer lets a carried part go home without a tap', () => {
    const s = setup();
    const from = s.px(s.fix);
    s.canvas.fire('pointerdown', from.x, from.y, 0);
    s.canvas.fire('pointermove', from.x + 80, from.y + 80, 20);
    expect(s.fix.hasComponent(Grabbed)).toBe(true);
    s.canvas.fire('pointercancel', from.x + 80, from.y + 80, 40);
    expect(s.fix.hasComponent(Grabbed)).toBe(false);
    expect(s.touch.selected()).toBeNull();
  });

  it('dispose takes the listeners away', () => {
    const s = setup();
    expect(s.canvas.count('pointerdown')).toBe(1);
    s.touch.dispose();
    expect(s.canvas.count('pointerdown')).toBe(0);
    expect(s.canvas.count('pointermove')).toBe(0);
  });

  it('perform applies a command and puts it on the bus; a command that fails is not recorded', () => {
    const s = setup();
    expect(s.touch.perform({ kind: 'xray', on: true })).toBe(true);
    expect(s.touch.perform({ kind: 'seat', partId: 'gear_a', socket: 'drive' })).toBe(false); // occupied by the faulty gear
    expect(kinds()).toEqual(['xray']);
  });
});

describe('touch controller: the machine\'s own parts (userData.gfLocked)', () => {
  it('a tap on a locked part pulls nothing and records nothing; the same tap on an unlocked one pulls it', () => {
    const s = setup();
    (s.faulty.object3D as { userData: Record<string, unknown> }).userData.gfLocked = true;
    s.tap(s.px(s.faulty));
    expect(s.faulty.hasComponent(SnappedTo)).toBe(true);
    expect(count('unsnapped')).toBe(0);
    expect(seen).toEqual([]);
    (s.faulty.object3D as { userData: Record<string, unknown> }).userData.gfLocked = false;
    s.tap(s.px(s.faulty));
    expect(s.faulty.hasComponent(SnappedTo)).toBe(false);
    expect(kinds()).toEqual(['pull']);
  });

  it('a drag on a locked part does not pull it either', () => {
    const s = setup();
    (s.faulty.object3D as { userData: Record<string, unknown> }).userData.gfLocked = true;
    s.drag(s.px(s.faulty), { x: 330, y: 700 });
    expect(s.faulty.hasComponent(SnappedTo)).toBe(true);
    expect(seen).toEqual([]);
  });

  it('a locked winding key still winds on a tap (the machine\'s own key is the one thing a hand does to it), and is never pulled', () => {
    const s = setup();
    (s.key.object3D as { userData: Record<string, unknown> }).userData.gfLocked = true;
    s.tap(s.px(s.key));
    expect(s.key.getValue(WindKey, 'units')).toBe(1);
    expect(s.key.hasComponent(SnappedTo)).toBe(true);
    expect(kinds()).toEqual(['wind']);
  });

  it('a Run tap reaches the bus once as far as the counters go: the loop and the touch layer both report it, and the controller counts one', async () => {
    const { reduceCounters, noCounts } = await import('../../src/client/game/counters.js');
    const s = setup();
    // The game's own `run` (flow UI -> Gameplay) lands with t = 0 on the bus before the touch layer stamps its own: both are the same press.
    const off2 = commands.subscribe(() => undefined);
    s.plaque.addEventListener('click', () => commands.emit({ t: 0, kind: 'run' }));
    s.tap(s.px(s.plaque));
    off2();
    expect(kinds()).toEqual(['run', 'run']);
    const rules = { unlocked: new Set<string>(), trayParts: new Set<string>() };
    const counted = seen.reduce((c, cmd) => reduceCounters(c, { ...cmd, t: 5000 }, rules), noCounts());
    expect(counted.runs).toBe(1);
  });
});
