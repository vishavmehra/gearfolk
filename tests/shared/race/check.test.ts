import { describe, expect, it } from 'vitest';
import { checkBuild, startAssembly } from '../../../src/shared/race';
import { blueprintOf, pinned } from './helpers';

// The Music Box with its spring pinion worn: three unlocked sockets (the spring, the cylinder wheel, the pinion), and a tray of one of each part.
const c = pinned('music_box', 'spring_pinion');
const fix = blueprintOf(c).intended.spring_pinion; // gear_spur_10_m1_brass
const wheel = blueprintOf(c).intended.cylinder_wheel; // gear_spur_20_m1_brass

describe('checkBuild', () => {
  it('accepts the intended fix and gives the solver verdict for it', () => {
    const r = checkBuild(c, { spring_pinion: fix });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.solve.status).toBe('runs');
      expect(Math.abs(r.solve.angularVelocity.cylinder)).toBeCloseTo(0.4, 12);
    }
  });

  it('a socket the build leaves out stays as it was, so the whole unlocked state is fine too', () => {
    expect(checkBuild(c, { spring_pinion: fix, cylinder_wheel: wheel, main_spring: startAssembly(c).main_spring }).ok).toBe(true);
  });

  it('refuses a build that does not run: the faulty part left in, or a wrong part from the tray', () => {
    expect(checkBuild(c, {})).toEqual({ ok: false, reason: 'not_running' });
    expect(checkBuild(c, { spring_pinion: c.faultyPartId })).toEqual({ ok: false, reason: 'not_running' });
    const decoy = c.tray.find((t) => t.partId !== fix && blueprintOf(c).sockets.find((s) => s.id === 'spring_pinion')?.acceptedPartIds?.includes(t.partId));
    expect(decoy, 'the tray should hold a decoy that fits the socket').toBeDefined();
    expect(checkBuild(c, { spring_pinion: decoy!.partId })).toEqual({ ok: false, reason: 'not_running' });
  });

  it('refuses a socket that is not unlocked, or not on the machine', () => {
    expect(checkBuild(c, { bracket_left: 'bracket_support_brass' })).toEqual({ ok: false, reason: 'socket' });
    expect(checkBuild(c, { spring_pinion: fix, arbor: 'shaft_short_brass' })).toEqual({ ok: false, reason: 'socket' });
    expect(checkBuild(c, { nowhere: fix })).toEqual({ ok: false, reason: 'socket' });
    expect(checkBuild(c, JSON.parse('{"__proto__": "x"}'))).toEqual({ ok: false, reason: 'socket' });
    expect(checkBuild(c, null as never)).toEqual({ ok: false, reason: 'socket' });
    expect(checkBuild(c, [] as never)).toEqual({ ok: false, reason: 'socket' });
  });

  it('refuses a part that is not in the tray, an unknown part id, and a part the socket does not take', () => {
    expect(checkBuild(c, { spring_pinion: 'comb_music_box_polished_brass' })).toEqual({ ok: false, reason: 'part' }); // a real part, not on hand
    expect(checkBuild(c, { spring_pinion: 'gear_spur_99_m1_brass' })).toEqual({ ok: false, reason: 'part' });
    expect(checkBuild(c, { spring_pinion: 42 as never })).toEqual({ ok: false, reason: 'part' });
    const strange = c.tray.find((t) => !blueprintOf(c).sockets.find((s) => s.id === 'main_spring')?.acceptedPartIds?.includes(t.partId));
    expect(checkBuild(c, { main_spring: strange!.partId })).toEqual({ ok: false, reason: 'part' }); // on the tray, but not a spring
  });

  it('refuses more of a part than the tray holds, counting the parts already seated', () => {
    const lean = { ...c, tray: [{ partId: fix, quantity: 1 }] };
    expect(checkBuild(lean, { spring_pinion: fix, cylinder_wheel: fix })).toEqual({ ok: false, reason: 'quantity' }); // one fix, two seats
    expect(checkBuild(lean, { spring_pinion: wheel })).toEqual({ ok: false, reason: 'quantity' }); // the wheel's own gear is still on the wheel
    const stocked = { ...c, tray: [{ partId: fix, quantity: 2 }] };
    expect(checkBuild(stocked, { spring_pinion: fix, cylinder_wheel: fix })).toEqual({ ok: false, reason: 'not_running' }); // enough parts, wrong ratio
  });

  it('is pure: the same build gives the same answer and the challenge is not touched', () => {
    const before = JSON.stringify(c);
    expect(checkBuild(c, { spring_pinion: fix })).toEqual(checkBuild(c, { spring_pinion: fix }));
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe('startAssembly', () => {
  it('is the intended build with the faulty part in its socket, hardware included', () => {
    const start = startAssembly(c);
    expect(start.spring_pinion).toBe(c.faultyPartId);
    expect(start.pin_spring_pinion).toBe(blueprintOf(c).intended.pin_spring_pinion);
    expect(Object.keys(start)).toEqual(Object.keys(blueprintOf(c).intended));
  });
});
