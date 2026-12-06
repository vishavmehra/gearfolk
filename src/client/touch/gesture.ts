// Pointer gestures, pure maths (no DOM, no three.js): the tap-versus-drag classifier and the circular drag that winds the key.

import { MAX_WIND_UNITS, WindTracker, wrapPi } from '../world/interaction/wind';

/** A finger or mouse that moves this far (CSS pixels) from where it went down is dragging, not tapping. A fingertip rolls a few pixels on a tap. */
export const TAP_SLOP_PX = 10;
/** A press held longer than this without moving is neither a tap nor a drag: it does nothing, so a resting thumb never acts on lift. */
export const TAP_MAX_MS = 450;

export type Release = 'tap' | 'drag' | 'hold';

/** One pointer from down to up. `move` says when the press has turned into a drag (the move that crosses the slop, once); `end` says what the gesture was. */
export class PointerGesture {
  private dragging = false;
  private x: number;
  private y: number;

  constructor(
    readonly startX: number,
    readonly startY: number,
    readonly startMs: number,
  ) {
    this.x = startX;
    this.y = startY;
  }

  get isDrag(): boolean {
    return this.dragging;
  }

  /** True on the move that makes it a drag. Once a drag, always a drag: coming back to the start is not a tap. */
  move(x: number, y: number): boolean {
    this.x = x;
    this.y = y;
    if (this.dragging || Math.hypot(x - this.startX, y - this.startY) < TAP_SLOP_PX) return false;
    this.dragging = true;
    return true;
  }

  end(ms: number): Release {
    if (this.dragging) return 'drag';
    return ms - this.startMs > TAP_MAX_MS ? 'hold' : 'tap';
  }
}

/** Inside this radius (CSS pixels) of the key's centre the angle is too jumpy to read: moves there are ignored. */
export const WIND_DEAD_ZONE_PX = 14;
/** A move turns the finger by at most this much per reading fed to the tracker, so a quick swipe is never dropped as a tracking jump (`WIND_JUMP_RAD` is 60 degrees). */
const STEP_RAD = (40 * Math.PI) / 180;

/**
 * The circular drag on the winding key. The finger circles the key's centre on the screen; the turn since the first reading is fed to the same
 * `WindTracker` the hand's wrist twist uses, so the rate (90 degrees a unit, at most 8, `windUnitsFromAngle`), the direction lock and "turning
 * back earns nothing, turning forward again over the same span earns nothing" are the same. Either direction winds.
 */
export class CircleWind {
  private readonly tracker: WindTracker;
  private start: number | null = null;
  private previous = 0;

  constructor(
    private readonly cx: number,
    private readonly cy: number,
    startUnits: number,
    maxUnits: number = MAX_WIND_UNITS,
  ) {
    this.tracker = new WindTracker(startUnits, maxUnits);
  }

  /** Units gained so far in this drag. */
  get gained(): number {
    return this.tracker.gained;
  }

  /** Total units on the key, counting those banked before the drag. */
  get units(): number {
    return this.tracker.units;
  }

  /** Feeds the pointer's position; returns the units this move gained (usually 0 or 1). */
  update(x: number, y: number): number {
    const dx = x - this.cx;
    const dy = y - this.cy;
    if (Math.hypot(dx, dy) < WIND_DEAD_ZONE_PX) return 0;
    const angle = Math.atan2(dy, dx);
    if (this.start === null) {
      this.start = angle;
      this.previous = 0;
      return 0;
    }
    const twist = wrapPi(angle - this.start); // radians since the first reading, within [-PI, PI]
    const delta = wrapPi(twist - this.previous);
    const steps = Math.max(1, Math.ceil(Math.abs(delta) / STEP_RAD));
    let gained = 0;
    for (let i = 1; i <= steps; i++) gained += this.tracker.update(this.previous + (delta * i) / steps);
    this.previous = twist;
    return gained;
  }
}
