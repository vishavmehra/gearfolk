import { Box3, Mesh } from 'three';
import type { BufferAttribute, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { drawn, FLAGS } from '../../src/client/world/town/ambience';
import { bakeTown } from '../../src/client/world/town/bake';
import { DRESSING } from '../../src/client/world/town/dressing-table';
import { BURSTS, buildGreatClock, SPARKS_PER_BURST, strandsFor, swagAt } from '../../src/client/world/town/great-clock';
import { DRESS_Y_M } from '../../src/client/world/town/layout';
import { TownRuntime } from '../../src/client/world/town/runtime';
import { buildSaltwind, loadSaltwind, SALTWIND_DRESSING } from '../../src/client/world/town/saltwind';
import { loadTown } from '../../src/client/world/town/scene';
import type { Town } from '../../src/client/world/town/scene';
import type { Milestone } from '../../src/shared/great-clock';
import { dressingModels, libraryRegistry, recorder, syntheticTown, townModels } from './helpers';
import { createWakeUniforms } from '../../src/client/world/town/wake-shader';
import { modelsPresent, realSource } from './real-source';

const FRAME = 1 / 60;
const sprite = (g: ReturnType<typeof buildGreatClock>, name: string): Float32Array => (g.meshes[2].geometry.getAttribute(name) as BufferAttribute).array as Float32Array;
const meshesDrawn = (root: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  root.traverse((o) => (o as Mesh).isMesh === true && (o as Mesh).visible && drawn(o as Mesh) && out.push(o as Mesh));
  return out;
};
const drawnIn = (g: ReturnType<typeof buildGreatClock>): boolean[] => g.meshes.map((m) => drawn(m));

describe('the swags: where the cords are made fast', () => {
  it('runs a swag between each pair of neighbouring lamps and one from each roof finial down to the lamp nearest it', () => {
    for (const items of [DRESSING, SALTWIND_DRESSING]) {
      const lamps = items.filter((i) => i.node === 'LampPost');
      expect(lamps).toHaveLength(4);
      const strands = strandsFor(items);
      expect(strands).toHaveLength(lamps.length - 1 + FLAGS.length);
      const xs = lamps.map((l) => l.x / 100).sort((a, b) => a - b);
      for (let i = 0; i < xs.length - 1; i++) {
        expect(strands[i].a[0]).toBeCloseTo(xs[i], 6);
        expect(strands[i].b[0]).toBeCloseTo(xs[i + 1], 6);
        expect(strands[i].a[1]).toBeGreaterThan(DRESS_Y_M + 0.05); // up on the cap of the post, not on the paving
      }
      FLAGS.forEach((flag, f) => {
        const s = strands[xs.length - 1 + f];
        expect(s.b[0]).toBe(flag.x);
        expect(s.b[1]).toBeGreaterThan(flag.y); // made fast on the pole of the finial
        expect(xs.map((x) => x * 1).some((x) => Math.abs(x - s.a[0]) < 1e-9)).toBe(true);
      });
    }
  });

  it('hangs each swag by a parabola, ends on the posts, at most a centimetre and a bit down in the middle', () => {
    for (const s of strandsFor()) {
      const start = swagAt(s, 0);
      const end = swagAt(s, 1);
      start.forEach((v, i) => expect(v).toBeCloseTo(s.a[i]!, 9));
      end.forEach((v, i) => expect(v).toBeCloseTo(s.b[i]!, 9));
      const mid = swagAt(s, 0.5);
      expect((s.a[1] + s.b[1]) / 2 - mid[1]).toBeCloseTo(s.sag, 9);
      expect(s.sag).toBeLessThanOrEqual(0.012);
      expect(s.sag).toBeGreaterThan(0.002);
    }
  });

  it('has none, and so no dressing to show, in a town with no lamp', () => {
    const g = buildGreatClock({ items: DRESSING.filter((i) => i.node !== 'LampPost') });
    expect(g.strands).toHaveLength(0);
    g.set(3);
    expect(() => g.update(FRAME, 1, 0.5)).not.toThrow();
  });
});

describe('the dressing of each milestone', () => {
  it('is three draw calls with a material each, and none until a milestone is reached', () => {
    const g = buildGreatClock();
    expect(g.meshes).toHaveLength(3);
    expect(new Set(g.meshes.map((m) => m.material)).size).toBe(3);
    expect(g.group.children).toEqual(g.meshes);
    expect(drawnIn(g)).toEqual([false, false, false]);
    expect(g.meshes.every((m) => m.visible)).toBe(true); // present, so the programs are set up with the rest of the town
    expect(g.milestone).toBe(0);
  });

  it.each<[Milestone, boolean[], string]>([
    [0, [false, false, false], 'nothing'],
    [1, [true, false, false], 'bunting'],
    [2, [true, true, true], 'bunting and lanterns, and the halos of the lanterns'],
    [3, [true, true, true], 'bunting, lanterns and fireworks'],
  ])('milestone %i shows %s', (milestone, expected) => {
    const g = buildGreatClock();
    g.set(milestone);
    expect(drawnIn(g)).toEqual(expected);
    expect(g.milestone).toBe(milestone);
  });

  it('shows only the halos of the lanterns at milestone 2, the sparks as well at 3, and nothing again when the milestone falls', () => {
    const g = buildGreatClock();
    const sprites = g.meshes[2];
    g.set(2);
    expect(sprites.geometry.drawRange.count).toBe(g.lanterns.length * 6);
    g.set(3);
    expect(sprites.geometry.drawRange.count).toBe(Infinity);
    g.set(0);
    expect(drawnIn(g)).toEqual([false, false, false]);
  });

  it('hangs lanterns on every swag long enough for one, and keeps the bunting off their places', () => {
    const g = buildGreatClock();
    expect(g.lanterns.length).toBeGreaterThanOrEqual(g.strands.length);
    expect(g.lanterns.length).toBeLessThanOrEqual(g.strands.length * 3);
    // the lanterns hang from points on the cords: each lies on its swag (within a hair of the parabola between the ends)
    for (const l of g.lanterns) {
      const onSome = g.strands.some((s) => {
        const t = Math.hypot(l.x - s.a[0], l.z - s.a[2]) / Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]);
        const p = swagAt(s, t);
        return t > 0 && t < 1 && Math.abs(p[1] - l.y) < 1e-6 && Math.abs(p[0] - l.x) < 1e-6;
      });
      expect(onSome).toBe(true);
    }
  });

  it('lights the lanterns with the night: no halo by day, a full one at night, and the paper brightens', () => {
    const g = buildGreatClock();
    g.set(2);
    g.update(FRAME, 1, 0);
    const alpha = sprite(g, 'aAlpha');
    const halos = g.lanterns.length * 4;
    expect(Math.max(...alpha.slice(0, halos))).toBe(0);
    const day = (g.meshes[1].material as unknown as { color: { r: number } }).color.r;
    g.update(FRAME, 1, 1);
    expect(Math.min(...alpha.slice(0, halos))).toBeGreaterThan(0.4);
    expect((g.meshes[1].material as unknown as { color: { r: number } }).color.r).toBeGreaterThan(day);
  });

  it('paints the bunting flat (unlit, so the cream stays cream in a dim street) and dims it at night', () => {
    const g = buildGreatClock();
    g.set(1);
    g.update(FRAME, 1, 0);
    const bunting = g.meshes[0].material as unknown as { color: { r: number }; isMeshBasicMaterial?: boolean };
    expect(bunting.isMeshBasicMaterial).toBe(true);
    const day = bunting.color.r;
    g.update(FRAME, 1, 1);
    expect(bunting.color.r).toBeLessThan(day);
    expect(bunting.color.r).toBeGreaterThan(0.4);
  });
});

describe('the fireworks', () => {
  it('play on a loop while the motion is allowed: the sparks move, and the picture keeps being asked for', () => {
    const g = buildGreatClock();
    g.set(3);
    const pos = sprite(g, 'position');
    expect(g.update(FRAME, 0.9, 0)).toBe(true);
    const first = Array.from(pos);
    expect(g.update(FRAME, 2.1, 0)).toBe(true);
    expect(Array.from(pos)).not.toEqual(first);
    // the loop repeats: a whole period later the burst stands where it did
    g.update(FRAME, 0.9 + 3.8, 0);
    expect(Array.from(pos).map((v) => Math.round(v * 1e5))).toEqual(first.map((v) => Math.round(v * 1e5)));
  });

  it('are held still under reduced motion: one frame written once, nothing moves, nothing asks for more frames', () => {
    const g = buildGreatClock();
    g.set(3, true);
    expect(g.update(FRAME, 0.5, 0)).toBe(false);
    const pos = Array.from(sprite(g, 'position'));
    const alpha = Array.from(sprite(g, 'aAlpha'));
    expect(g.update(FRAME, 1.5, 0)).toBe(false);
    expect(g.update(FRAME, 9.5, 0)).toBe(false);
    expect(Array.from(sprite(g, 'position'))).toEqual(pos);
    expect(Array.from(sprite(g, 'aAlpha'))).toEqual(alpha);
    // and the held frame has every shell open and lit, so the festival still reads
    const base = g.lanterns.length;
    for (let b = 0; b < BURSTS.length; b++) {
      const lit = alpha.slice((base + b * (SPARKS_PER_BURST + 1) + 1) * 4, (base + (b + 1) * (SPARKS_PER_BURST + 1)) * 4);
      expect(Math.max(...lit), `burst ${b}`).toBeGreaterThan(0.9);
    }
  });

  it('go up over the roofs: above the highest ridge of the town and inside its width', () => {
    for (const b of BURSTS) {
      expect(b.y - 0.05).toBeGreaterThan(0.2); // the shell opens clear of the Bakery's 19 cm roof
      expect(Math.abs(b.x) + 0.05).toBeLessThan(0.3);
    }
  });
});

describe('the town runtime with the Great Clock', () => {
  function boot(reduced = false, milestone: Milestone = 3) {
    const { town, uniforms } = syntheticTown(true, true);
    const runtime = new TownRuntime(town, uniforms, recorder(), {});
    runtime.setGreatClock(milestone, reduced);
    let clock = 0;
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += FRAME) runtime.update(FRAME, (clock += FRAME));
    };
    return { town, runtime, run };
  }

  it('keeps the page redrawing while the fireworks play, and lets it rest under reduced motion or below the third milestone', () => {
    const playing = boot(false, 3);
    playing.run(1);
    expect(playing.runtime.busy).toBe(true);
    const held = boot(true, 3);
    held.run(1);
    expect(held.runtime.busy).toBe(false);
    const lanterns = boot(false, 2);
    lanterns.run(1);
    expect(lanterns.runtime.busy).toBe(false);
  });

  it('follows the night the runtime eases to: the halos come up with it', () => {
    const { town, runtime, run } = boot(false, 2);
    runtime.setNight(true);
    expect(runtime.busy).toBe(true);
    run(4);
    const alpha = (town.greatClock!.meshes[2].geometry.getAttribute('aAlpha') as BufferAttribute).array as Float32Array;
    expect(alpha[0]).toBeGreaterThan(0.5);
    runtime.setNight(false);
    run(4);
    expect(alpha[0]).toBeLessThan(0.01);
  });

  it('is untouched by a town with no great clock to dress (no dressing, no lamps)', () => {
    const { town, uniforms } = syntheticTown(true, false);
    expect(town.greatClock).toBeNull();
    const runtime = new TownRuntime(town, uniforms, recorder(), {});
    expect(() => {
      runtime.setGreatClock(3);
      runtime.update(FRAME, 1);
    }).not.toThrow();
    expect(runtime.busy).toBe(false);
  });
});

describe('both towns', () => {
  const tockton = (): Town => syntheticTown(true, true).town;
  const saltwind = (): Town => buildSaltwind({ bakery: townModels().bakery, theatre: townModels().theatre, dressing: dressingModels() }, libraryRegistry());

  it.each([
    ['Tockton', tockton],
    ['Saltwind', saltwind],
  ])('%s carries the dressing in its own group, built from its own lamps', (_name, make) => {
    const town = make();
    expect(town.greatClock).not.toBeNull();
    expect(town.group.children).toContain(town.greatClock!.group);
    expect(town.greatClock!.strands).toHaveLength(6);
  });

  it('puts Saltwind\'s swags on its quay lamps, not on Tockton\'s street', () => {
    const t = tockton().greatClock!;
    const s = saltwind().greatClock!;
    expect(t.strands[0].a[2]).toBeCloseTo(-0.026, 6);
    expect(s.strands[0].a[2]).toBeCloseTo(0.046, 6);
    expect(s.strands[0].a[0]).toBeCloseTo(-0.145, 6);
  });

  it('adds three draw calls at most to a town, and the bake leaves them alone', () => {
    for (const town of [tockton(), saltwind()]) {
      const g = town.greatClock!;
      bakeTown(town);
      expect(town.group.children).toContain(g.group);
      expect(g.meshes.every((m) => m.parent === g.group)).toBe(true); // not merged into the baked street
      const before = meshesDrawn(town.group).length;
      g.set(3);
      expect(meshesDrawn(town.group).length - before).toBeLessThanOrEqual(3);
      expect(meshesDrawn(town.group).length - before).toBe(3);
      g.set(1);
      expect(meshesDrawn(town.group).length - before).toBe(1);
    }
  });

  it('keeps the bunting and lanterns on the board', () => {
    for (const town of [tockton(), saltwind()]) {
      town.greatClock!.set(2);
      const box = new Box3().setFromObject(town.greatClock!.meshes[0]).union(new Box3().setFromObject(town.greatClock!.meshes[1]));
      expect(box.min.x).toBeGreaterThan(-0.3);
      expect(box.max.x).toBeLessThan(0.3);
      expect(box.min.z).toBeGreaterThan(-0.15);
      expect(box.max.z).toBeLessThan(0.15);
      expect(box.min.y).toBeGreaterThan(0.03); // above the passers-by, below nothing: it hangs between the posts and the roofs
      expect(box.max.y).toBeLessThan(0.21);
    }
  });
});

describe.skipIf(!modelsPresent)('the real towns', () => {
  it('Tockton and Saltwind at the third milestone stay inside the scenery\'s draw-call budget (three calls over what they cost without it)', async () => {
    const registry = libraryRegistry();
    const rows: Array<[string, Town]> = [
      ['Tockton', await loadTown(realSource, registry)],
      ['Saltwind', await loadSaltwind(realSource, registry)],
    ];
    for (const [name, town] of rows) {
      bakeTown(town);
      const base = meshesDrawn(town.group).length;
      const uniforms = createWakeUniforms();
      const runtime = new TownRuntime(town, uniforms, recorder(), {});
      runtime.restore(['plot_windmill', 'plot_clock_tower']);
      for (let t = 0; t < 4; t += FRAME) runtime.update(FRAME, t); // the ambience comes up too
      const awake = meshesDrawn(town.group).length;
      runtime.setGreatClock(3);
      runtime.update(FRAME, 5);
      const festival = meshesDrawn(town.group).length;
      expect(festival - awake, `${name}: what the great clock adds`).toBe(3);
      expect(festival, `${name}: the awake town's scenery at milestone 3`).toBeLessThanOrEqual(base + 3 + 3 + 2);
      expect(festival, `${name}: well inside the 200 draw-call ceiling, which also holds four machines`).toBeLessThan(60);
    }
  });
});
