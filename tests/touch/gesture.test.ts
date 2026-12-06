import { describe, expect, it } from 'vitest';
import { windUnitsFromAngle } from '../../src/shared/sim';
import { CircleWind, PointerGesture, TAP_MAX_MS, TAP_SLOP_PX, WIND_DEAD_ZONE_PX } from '../../src/client/touch/gesture';

describe('PointerGesture (tap versus drag)', () => {
  it('is a tap when the pointer stays inside the slop and lifts in time', () => {
    const g = new PointerGesture(100, 100, 0);
    expect(g.move(100 + TAP_SLOP_PX - 0.5, 100)).toBe(false);
    expect(g.isDrag).toBe(false);
    expect(g.end(TAP_MAX_MS)).toBe('tap'); // exactly at the limit still counts
  });

  it('becomes a drag on the move that reaches the slop, once', () => {
    const g = new PointerGesture(0, 0, 0);
    expect(g.move(TAP_SLOP_PX, 0)).toBe(true);
    expect(g.move(TAP_SLOP_PX + 20, 5)).toBe(false); // already a drag: no second start
    expect(g.isDrag).toBe(true);
    expect(g.end(50)).toBe('drag');
  });

  it('stays a drag when the pointer comes back to where it started', () => {
    const g = new PointerGesture(40, 40, 0);
    g.move(80, 40);
    g.move(40, 40);
    expect(g.end(100)).toBe('drag');
  });

  it('measures the slop in a straight line, not per axis', () => {
    const g = new PointerGesture(0, 0, 0);
    expect(g.move(TAP_SLOP_PX * 0.75, TAP_SLOP_PX * 0.75)).toBe(true); // 7.5 per axis, 10.6 px apart
    const h = new PointerGesture(0, 0, 0);
    expect(h.move(TAP_SLOP_PX * 0.6, TAP_SLOP_PX * 0.6)).toBe(false); // 8.5 px
  });

  it('is a hold, which does nothing, when the press rests longer than the tap limit', () => {
    const g = new PointerGesture(5, 5, 1000);
    expect(g.end(1000 + TAP_MAX_MS + 1)).toBe('hold');
  });
});

/** The pointer at `deg` degrees round a centre at (200, 300), `r` pixels out, y down like the screen. */
const at = (deg: number, r = 60): [number, number] => [200 + r * Math.cos((deg * Math.PI) / 180), 300 + r * Math.sin((deg * Math.PI) / 180)];

/** Circles from `from` to `to` degrees in 5-degree moves and returns the units gained. */
function circle(w: CircleWind, from: number, to: number, step = 5): number {
  let gained = 0;
  const dir = Math.sign(to - from);
  for (let a = from + dir * step; dir > 0 ? a <= to + 1e-9 : a >= to - 1e-9; a += dir * step) gained += w.update(...at(a));
  return gained;
}

describe('CircleWind (the circular drag on the key)', () => {
  it('earns one unit per quarter turn, through windUnitsFromAngle', () => {
    const w = new CircleWind(200, 300, 0);
    w.update(...at(0));
    expect(circle(w, 0, 360)).toBe(windUnitsFromAngle(2 * Math.PI));
    expect(w.gained).toBe(4);
    expect(w.units).toBe(4);
  });

  it('winds either way round', () => {
    const w = new CircleWind(200, 300, 0);
    w.update(...at(0));
    expect(circle(w, 0, -270)).toBe(3);
  });

  it('earns nothing for turning back, and nothing for turning forward again over the same span', () => {
    const w = new CircleWind(200, 300, 0);
    w.update(...at(0));
    expect(circle(w, 0, 180)).toBe(2);
    expect(circle(w, 180, 0)).toBe(0); // reverse
    expect(circle(w, 0, 180)).toBe(0); // the same span again
    expect(circle(w, 180, 270)).toBe(1); // new ground
  });

  it('never goes beyond the key: eight units, or the room that is left', () => {
    const full = new CircleWind(200, 300, 0);
    full.update(...at(0));
    expect(circle(full, 0, 360 * 3)).toBe(8);
    const part = new CircleWind(200, 300, 6);
    part.update(...at(0));
    expect(circle(part, 0, 360 * 2)).toBe(2);
    expect(part.units).toBe(8);
  });

  it('does not drop a quick swipe as a tracking jump', () => {
    const w = new CircleWind(200, 300, 0);
    w.update(...at(0));
    expect(w.update(...at(170))).toBe(1); // one move of 170 degrees: earned as 1 unit (a 90 degree quarter plus the rest short of two)
  });

  it('ignores the dead zone round the centre, and starts from the first reading outside it', () => {
    const w = new CircleWind(200, 300, 0);
    expect(w.update(200 + WIND_DEAD_ZONE_PX - 1, 300)).toBe(0);
    w.update(...at(90)); // first real reading: the start angle
    expect(circle(w, 90, 360)).toBe(3);
  });
});
