import { PokeInteractable, RayInteractable, World } from '@iwsdk/core';
import type { Entity } from '@iwsdk/core';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { LETTERS, MACHINE_PLOT } from '../../src/shared/game/content';
import { dailyRepairFor, drawablePool } from '../../src/shared/game/daily';
import { dateKey } from '../../src/shared/game/date';
import { SETTING_ROWS } from '../../src/client/world/ui/copy';
import { BENCH } from '../../src/client/world/ui/layout';
import { SAVE_KEY, parseSave } from '../../src/shared/game/save';
import { GameSession } from '../../src/client/world/game/session';
import { Socket } from '../../src/client/world/interaction/components';
import { isGazeModeOn, isRayModeOn, setGazeModeFlag, setRayModeFlag } from '../../src/client/world/interaction/gaze-state';
import { isXRayLensOn, setXRayLens, writeXRayFlag } from '../../src/client/world/interaction/xray-state';
import { installFlowUi } from '../../src/client/world/ui';
import { FlowUi, type FlowEvent } from '../../src/client/world/ui/flow-ui';
import type { GiftHost } from '../../src/client/world/ui/gift-flow';
import { FakeStorage } from '../shared/game/helpers';
import { canvasFactory } from './fake-canvas';

/**
 * The whole flow against a real IWSDK World (no renderer) with hand-built stand-ins for the six GLBs that carry the same
 * `PIV_`, `COL_` and `SOCKET_` empties as the real files. Clicks are dispatched on the objects the way pointer-events would.
 */

const hinge = (axis: string, openDeg: number): object => ({ type: 'pivot', kind: 'hinge', axis, closedDeg: 0, openDeg });
const empty = (name: string, gf: object, at: [number, number, number] = [0, 0, 0]): Object3D => {
  const o = new Object3D();
  o.name = name;
  o.userData.gf = gf;
  o.position.set(...at);
  return o;
};
const slab = (w: number, h: number, d: number): Mesh => new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial());

function props(): Record<string, Object3D> {
  const trunk = new Group();
  trunk.name = 'trunk_main';
  trunk.add(slab(0.3, 0.14, 0.24), empty('PIV_Lid', hinge('+X', -95), [0, 0.14, -0.12]), empty('COL_Latch', { type: 'collider', shape: 'sphere', purpose: 'latch' }, [0, 0.138, 0.125]));
  const envelope = new Group();
  envelope.name = 'letter_envelope';
  envelope.add(slab(0.1, 0.004, 0.08), empty('PIV_Flap', hinge('+X', -160)), empty('COL_Pinch', { type: 'collider', shape: 'box', purpose: 'pinch' }));
  const parcel = new Group();
  parcel.name = 'parcel';
  parcel.add(slab(0.1, 0.05, 0.08), empty('PIV_Flap', hinge('+X', -105)), empty('COL_Open', { type: 'collider', shape: 'box', purpose: 'open' }));
  const tray = new Group();
  tray.name = 'parts_tray';
  for (let i = 1; i <= 8; i++) tray.add(empty(`SOCKET_Slot0${i}`, { type: 'socket', accepts: ['part'] }, [0.03 * (i % 2), 0.006, -0.08 + 0.02 * i]));
  const sheet = new Group();
  sheet.name = 'blueprint_sheet';
  sheet.add(slab(0.108, 0.004, 0.188));
  const bench = new Group();
  bench.name = 'workbench';
  bench.add(slab(0.45, 0.03, 0.25));
  return { trunk, envelope, parcel, tray, sheet, bench };
}

const propKey = (path: string): string => (path.includes('trunk') ? 'trunk' : path.includes('envelope') ? 'envelope' : path.includes('parcel') ? 'parcel' : path.includes('tray') ? 'tray' : path.includes('sheet') ? 'sheet' : 'bench');

interface Rig {
  world: World;
  ui: FlowUi;
  game: GameSession;
  storage: FakeStorage;
  events: FlowEvent[];
  stage: Entity;
  scene: Scene;
  canvases: ReturnType<typeof canvasFactory>;
  link: { delivered: string[] };
}

const GIFT_HOST: GiftHost = {
  build: () => null,
  options: { catalogue: { blueprint: () => undefined, hasPart: () => false }, verify: () => false },
  pageUrl: () => 'https://example.test/',
};

async function rig(prepare?: (game: GameSession) => void, gift: GiftHost = GIFT_HOST, storage = new FakeStorage()): Promise<Rig> {
  const world = new World();
  // Components are module singletons: register them in a fixed order so this World's ids are consistent (see systems.test.ts).
  for (const component of [RayInteractable, PokeInteractable, Socket]) world.registerComponent(component);
  const scene = new Scene();
  // No XR runtime here: the pause menu's gaze toggle only needs the input manager's `gazeEnabled` switch to exist.
  Object.assign(world, { scene, input: { xr: { gazeEnabled: false } } });
  const stage = world.createTransformEntity(new Group());
  scene.add(stage.object3D as Object3D);
  const game = new GameSession({ storage });
  prepare?.(game);
  const events: FlowEvent[] = [];
  const canvases = canvasFactory();
  const link = { delivered: [] as string[] };
  const files = props();
  const ui = new FlowUi(world, {
    session: game,
    stage,
    townScale: () => 1,
    loadGlb: async (path) => files[propKey(path)],
    onEvent: (e) => events.push(e),
    gift,
    share: { writeText: async (t) => void link.delivered.push(t) },
    createCanvas: canvases.make,
    head: (out) => out.set(0, 0.4, 0.55),
  });
  await ui.init();
  return { world, ui, game, storage, events, stage, scene, canvases, link };
}

const FRAME = 1 / 72;
/** Waits for an asynchronous result (the codec compresses) without a fixed sleep that a busy machine can outrun. */
const until = async (done: () => boolean, ms = 5000): Promise<void> => {
  for (let waited = 0; !done() && waited < ms; waited += 10) await new Promise((r) => setTimeout(r, 10));
};
const run = (r: Rig, seconds: number): void => {
  for (let t = 0; t < seconds; t += FRAME) r.ui.update(FRAME);
};
const find = (r: Rig, name: string) => {
  const p = r.ui.pressables().find((x) => x.name === name);
  if (!p) throw new Error(`no pressable ${name}`);
  return p;
};
/** A ray or poke click on `name`: it does nothing unless the target is live. Returns whether it was live. */
const click = (r: Rig, name: string, hit?: Object3D): boolean => {
  const p = find(r, name);
  p.object.dispatchEvent({ type: 'click', object: hit ?? p.object } as never);
  return p.active;
};
const live = (r: Rig): string[] => r.ui.pressables().filter((p) => p.active).map((p) => p.name).sort();
/** The events the integrator acts on; `cue` events are sound cues and have their own helper. */
const real = (r: Rig): FlowEvent[] => r.events.filter((e) => e.type !== 'cue');
const last = (r: Rig): FlowEvent => real(r)[real(r).length - 1];
const types = (r: Rig): string[] => real(r).map((e) => e.type);
const cues = (r: Rig): string[] => r.events.flatMap((e) => (e.type === 'cue' ? [e.cue] : []));
const visible = (r: Rig, name: string): boolean => {
  let on = false;
  r.scene.traverse((o) => {
    if (o.name !== name) return;
    let v = true;
    for (let n: Object3D | null = o; n; n = n.parent) v = v && n.visible;
    on = on || v;
  });
  return on;
};

const toTown = async (r: Rig): Promise<void> => {
  const latch = r.scene.getObjectByName('COL_Latch_proxy') as Object3D;
  expect(click(r, 'trunk_main', latch)).toBe(true);
  run(r, 3.2);
};

describe('FlowUi: the first five minutes', () => {
  it('opens the trunk by its latch, sinks it, and brings the first letter', async () => {
    const r = await rig();
    expect(r.game.mode).toBe('intro');
    expect(visible(r, 'trunk_main')).toBe(true);
    expect(visible(r, 'workbench')).toBe(false);
    expect(live(r)).toEqual(['UI_Pause', 'trunk_main']);

    // Anything but the latch does nothing.
    const body = r.scene.getObjectByName('trunk_main')!.children[0];
    click(r, 'trunk_main', body);
    run(r, 0.2);
    expect(r.game.mode).toBe('intro');
    expect(r.ui.localFlow.trunk).toBe('closed');

    // The brass plate under the 1.8 cm collider counts too: a ray that lands on it must not be lost.
    const plate = new Mesh(new BoxGeometry(0.05, 0.05, 0.004), new MeshBasicMaterial());
    plate.name = 'Trunk_Latch';
    expect(cues(r)).toEqual([]);

    const latch = r.scene.getObjectByName('COL_Latch_proxy') as Object3D;
    expect(latch.userData.gfProxy.purpose).toBe('latch');
    click(r, 'trunk_main', plate);
    expect(r.ui.localFlow.trunk).toBe('opening');
    expect(cues(r)).toEqual(['latch']);
    expect(find(r, 'trunk_main').active).toBe(false); // one pinch only
    expect(r.game.mode).toBe('intro');
    run(r, 0.7); // the lid is past half open
    expect(r.game.mode).toBe('town');
    expect(types(r)).toEqual(['trunk-opened']);
    expect(r.ui.localFlow.trunk).toBe('withdrawing');
    const lid = r.scene.getObjectByName('PIV_Lid') as Object3D;
    expect(lid.rotation.x).toBeLessThan(-0.7);

    run(r, 3);
    expect(r.ui.localFlow.trunk).toBe('gone');
    expect(visible(r, 'trunk_main')).toBe(false);
    expect(visible(r, 'letter_envelope')).toBe(true);
    expect(live(r)).toEqual(['UI_Pause', 'letter_envelope']);
  });

  it('opens the letter, shows its words on paper, and accepts it with a pinch', async () => {
    const r = await rig();
    await toTown(r);
    const letter = LETTERS.letter_1;
    // The words are painted on the paper (the Accept plaque and others are separate canvases).
    const painted = r.canvases.made.flatMap((c) => c.calls.map((t) => t.text)).join(' ');
    expect(painted).toContain(letter.message.split(' ').slice(0, 3).join(' '));
    expect(painted).toContain(`— ${letter.sender}`);

    expect(find(r, 'UI_Accept').active).toBe(false); // not before the letter is open
    expect(click(r, 'letter_envelope')).toBe(true);
    expect(r.ui.localFlow.envelope).toBe('open');
    expect(find(r, 'UI_Accept').active).toBe(false); // the card is still rising
    run(r, 1);
    expect(find(r, 'UI_Accept').active).toBe(true);
    expect(visible(r, 'UI_Accept')).toBe(true);
    expect(find(r, 'letter_envelope').active).toBe(false);

    const card = (find(r, 'UI_Accept').object.parent as Object3D).position;
    expect(card.y).toBeGreaterThan(0.1); // raised to reading height
    expect(r.game.mode).toBe('town');
    click(r, 'UI_Accept');
    expect(r.game.mode).toBe('build');
    expect(types(r)).toEqual(['trunk-opened', 'letter-accepted']);
    expect(real(r)[1]).toMatchObject({ type: 'letter-accepted', letter: { id: 'letter_1' } });
    expect(visible(r, 'UI_Accept')).toBe(false);
    expect(visible(r, 'letter_envelope')).toBe(false);
    expect(visible(r, 'workbench')).toBe(true);
    expect(live(r)).toEqual(['UI_Lens', 'UI_Pause', 'parcel']);
  });

  it('opens the parcel, shows the blueprint and parts in the tray', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 1.2);
    expect(visible(r, 'parts_tray')).toBe(false);
    expect(visible(r, 'blueprint_sheet')).toBe(false);

    expect(click(r, 'parcel')).toBe(true);
    expect(last(r)).toMatchObject({ type: 'parcel-opened', letter: { id: 'letter_1' } });
    expect(visible(r, 'parts_tray')).toBe(true);
    expect(visible(r, 'blueprint_sheet')).toBe(true);
    expect(live(r)).toEqual(['UI_Lens', 'UI_Pause']);
    r.ui.showBlueprint({ title: 'Music Box', slots: [{ id: 'case', label: 'Case' }, { id: 'key', label: 'Winding key' }] });
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text))).toEqual(expect.arrayContaining(['Music Box', 'Case', 'Winding key']));

    const slots = r.ui.traySlots();
    expect(slots).toHaveLength(8);
    const tray = r.scene.getObjectByName('parts_tray') as Object3D;
    expect(tray.position.y).toBeLessThan(BENCH.tray.y - 0.015); // the tray is still sunk: it rises as the parcel opens
    const parts = [0, 1, 2].map(() => new Mesh(new BoxGeometry(0.01, 0.01, 0.01), new MeshBasicMaterial()));
    for (const p of parts) r.scene.add(p);
    r.ui.revealParts(parts);
    expect(parts[0].scale.x).toBeLessThan(0.01); // popping in
    run(r, 1.5);
    expect(tray.position.y).toBeCloseTo(BENCH.tray.y, 6);
    const rest = r.ui.traySlots();
    parts.forEach((p, i) => {
      expect(p.scale.x).toBe(1);
      // Parts are seated for the tray's final pose, not for where it started: they sit in the compartments, never inside the tray.
      expect(p.getWorldPosition(new Vector3()).distanceTo(rest[i])).toBeLessThan(1e-6);
      expect(rest[i].y - slots[i].y).toBeCloseTo(0, 6);
    });
    r.ui.setSlotFilled('case', true);
    r.ui.setSlotFilled('case', true); // idempotent
  });
});

describe('FlowUi: parts seated for where the bench ends up', () => {
  it('gives the same compartments whether the parcel is pinched at once or after the bench has settled', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 0.1); // the bench is still sliding in
    click(r, 'parcel');
    const early = r.ui.traySlots();
    run(r, 3);
    const settled = r.ui.traySlots();
    early.forEach((p, i) => expect(p.distanceTo(settled[i])).toBeLessThan(1e-9));
    // And those are where the compartments really are once everything has settled.
    const tray = r.scene.getObjectByName('parts_tray') as Object3D;
    for (const n of ['SOCKET_Slot01', 'SOCKET_Slot08']) {
      const node = tray.getObjectByName(n) as Object3D;
      node.updateWorldMatrix(true, false);
      expect(node.getWorldPosition(new Vector3()).distanceTo(settled[n === 'SOCKET_Slot01' ? 0 : 7])).toBeLessThan(1e-9);
    }
  });
});

describe('FlowUi: winding, running and the result', () => {
  const toWind = async (r: Rig): Promise<void> => {
    await toTown(r);
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 1.2);
    click(r, 'parcel');
    run(r, 1);
    expect(r.game.assemblyComplete()).toBe(true);
    r.ui.onModeChange('wind');
  };

  it('offers Run only once the machine is wound, and reports each verdict on the sign', async () => {
    const r = await rig();
    await toWind(r);
    expect(visible(r, 'UI_Run')).toBe(true);
    expect(find(r, 'UI_Run').active).toBe(false); // nothing wound yet
    r.ui.setWind(0, 8);
    expect(find(r, 'UI_Run').active).toBe(false);
    r.ui.setWind(3, 8);
    expect(find(r, 'UI_Run').active).toBe(true);
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text))).toContain('Wound 3 of 8');

    expect(click(r, 'UI_Run')).toBe(true);
    expect(last(r)).toEqual({ type: 'run' });

    r.ui.showResult({ status: 'jams', jamReason: 'module_mismatch' });
    expect(visible(r, 'UI_Adjust')).toBe(true);
    expect(find(r, 'UI_Adjust').active).toBe(true);
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text))).toContain('The gears jam.');

    expect(click(r, 'UI_Adjust')).toBe(true);
    expect(r.game.mode).toBe('build');
    expect(last(r)).toEqual({ type: 'adjust' });
    expect(visible(r, 'UI_Run')).toBe(false);
    expect(find(r, 'UI_Run').active).toBe(false);
    expect(find(r, 'UI_Adjust').active).toBe(false);
    expect(r.ui.localFlow.result).toBeNull();
  });

  it('hides the whole sign on a rolled bench, but its Run plaque still answers the Run medallion of the page', async () => {
    const r = await rig();
    await toWind(r);
    r.ui.setWind(3, 8);
    expect(visible(r, 'UI_Run')).toBe(true);
    r.ui.setSignHidden(true);
    expect(visible(r, 'UI_Run')).toBe(false); // not drawn: nothing sits under the clock chip
    expect(find(r, 'UI_Run').active).toBe(true); // still live: pressPlaque('UI_Run') clicks it
    expect(click(r, 'UI_Run')).toBe(true);
    expect(last(r)).toEqual({ type: 'run' });
    r.ui.setSignHidden(false);
    expect(visible(r, 'UI_Run')).toBe(true);
  });

  it('keeps the "It works!" label through Place and drops the Run controls', async () => {
    const r = await rig();
    await toWind(r);
    r.ui.setWind(4, 8);
    r.ui.showResult({ status: 'runs' });
    expect(visible(r, 'UI_Adjust')).toBe(false); // a good run needs no Adjust
    expect(r.game.machineRanCorrectly('music_box')).toBe(true);
    r.ui.onModeChange('place');
    expect(r.game.mode).toBe('place');
    expect(r.ui.currentView?.runSign).toBe(true);
    expect(visible(r, 'UI_Run')).toBe(false);
    expect(find(r, 'UI_Run').active).toBe(false);
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text))).toContain('It works!');
  });
});

afterEach(() => {
  // The X-ray flag and the gaze flag are module state: one test's toggle must not reach the next.
  setXRayLens(false);
  writeXRayFlag(false, null);
  setGazeModeFlag(false);
  setRayModeFlag(false);
});

describe('FlowUi: the lens and the X-ray hint', () => {
  const surface = (r: Rig, name: string): { key: string } => (r.ui as unknown as Record<string, { key: string }>)[name];
  const texts = (r: Rig): string[] => r.canvases.made.flatMap((c) => c.calls.map((t) => t.text));
  const toBench = async (r: Rig): Promise<void> => {
    await toTown(r);
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 1.2);
    click(r, 'parcel');
    run(r, 1);
    expect(r.game.assemblyComplete()).toBe(true); // the session moves to Wind, as when the last part is seated
  };

  it('puts the lens beside the bench while a machine is built, and nowhere else', async () => {
    const r = await rig();
    expect(visible(r, 'UI_Lens')).toBe(false); // the introduction
    await toTown(r);
    expect(visible(r, 'UI_Lens')).toBe(false); // the town: no machine on the table
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 1.2);
    click(r, 'parcel');
    run(r, 1);
    expect(visible(r, 'UI_Lens')).toBe(true);
    expect(find(r, 'UI_Lens').active).toBe(true);
    click(r, 'UI_Pause');
    expect(visible(r, 'UI_Lens')).toBe(false); // a paused game shows its panel, nothing else answers
    expect(find(r, 'UI_Lens').active).toBe(false);
  });

  it('presses through to setXRayLens, and the medallion shows the real flag, from the lens or from the palm', async () => {
    const r = await rig();
    await toBench(r);
    expect(isXRayLensOn()).toBe(false);
    expect(surface(r, 'lensMed').key).toBe('lens|false|false');
    expect(click(r, 'UI_Lens')).toBe(true);
    expect(isXRayLensOn()).toBe(true);
    expect(cues(r)[cues(r).length - 1]).toBe('button');
    writeXRayFlag(true, null); // XRaySystem: the lens switches X-ray on
    run(r, 0.05);
    expect(surface(r, 'lensMed').key).toBe('lens|true|false');
    click(r, 'UI_Lens');
    expect(isXRayLensOn()).toBe(false);
    writeXRayFlag(false, null);
    run(r, 0.05);
    expect(surface(r, 'lensMed').key).toBe('lens|false|false');
    writeXRayFlag(true, null); // the palm gesture: no lens press, the medallion still tells the truth
    run(r, 0.05);
    expect(surface(r, 'lensMed').key).toBe('lens|true|false');
  });

  it('hints at looking inside only after a run that failed, and only while the setting is on', async () => {
    const r = await rig();
    await toBench(r);
    r.ui.onModeChange('wind');
    expect(visible(r, 'UI_XrayHint')).toBe(false);
    r.ui.showResult({ status: 'jams', jamReason: 'module_mismatch' });
    expect(visible(r, 'UI_XrayHint')).toBe(true);
    expect(texts(r)).toContain('Look inside');
    expect(texts(r).join(' ')).toContain('Press the lens to look inside.'); // the slip wraps long text over lines

    click(r, 'UI_Adjust'); // back to Build: the result is gone, so is the hint
    expect(visible(r, 'UI_XrayHint')).toBe(false);
    r.ui.onModeChange('wind');
    r.ui.showResult({ status: 'incomplete', missingSockets: ['gear'] });
    expect(visible(r, 'UI_XrayHint')).toBe(true);

    click(r, 'UI_Pause');
    expect(visible(r, 'UI_XrayHint')).toBe(false); // the panel is up
    click(r, 'UI_Toggle_xrayHint');
    expect(r.game.save.settings.xrayHint).toBe(false);
    click(r, 'UI_PanelLeft'); // Resume
    expect(visible(r, 'UI_XrayHint')).toBe(false); // switched off by the player
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_xrayHint');
    click(r, 'UI_PanelLeft');
    expect(visible(r, 'UI_XrayHint')).toBe(true);
  });

  it('says nothing about X-ray after a good run, and words the hint for gaze mode when that is on', async () => {
    const r = await rig();
    await toBench(r);
    r.ui.onModeChange('wind');
    r.ui.showResult({ status: 'runs' });
    expect(visible(r, 'UI_XrayHint')).toBe(false);
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_gazeMode');
    click(r, 'UI_PanelLeft');
    r.ui.onModeChange('wind');
    r.ui.showResult({ status: 'jams', jamReason: 'module_mismatch' });
    expect(visible(r, 'UI_XrayHint')).toBe(true);
    expect(texts(r).join(' ')).toContain('Look at the lens, then tap.');
  });

  it('words the hint for ray mode with the lens, not the palm (a player who points does not owe the palm gesture)', async () => {
    const r = await rig();
    await toBench(r);
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_rayMode');
    click(r, 'UI_PanelLeft');
    r.ui.onModeChange('wind');
    r.ui.showResult({ status: 'jams', jamReason: 'module_mismatch' });
    expect(visible(r, 'UI_XrayHint')).toBe(true);
    expect(texts(r).join(' ')).toContain('Point at the lens, then tap.');
    expect(texts(r).join(' ')).not.toContain('Press the lens');
  });
});

describe('FlowUi: gaze mode from the pause menu', () => {
  const inputOf = (r: Rig): { xr: { gazeEnabled: boolean } } => (r.world as unknown as { input: { xr: { gazeEnabled: boolean } } }).input;

  it('turns gaze-and-pinch on and off with the toggle, and starts from the save', async () => {
    const r = await rig();
    await toTown(r);
    expect(isGazeModeOn()).toBe(false);
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_gazeMode');
    expect(r.game.save.settings.gazeMode).toBe(true);
    expect(isGazeModeOn()).toBe(true);
    expect(inputOf(r).xr.gazeEnabled).toBe(true);
    click(r, 'UI_Toggle_gazeMode');
    expect(isGazeModeOn()).toBe(false);
    expect(inputOf(r).xr.gazeEnabled).toBe(false);

    // A player who saved gaze mode starts in it: the UI applies the save before the first frame.
    const storage = new FakeStorage();
    const first = await rig(undefined, undefined, storage);
    await toTown(first);
    click(first, 'UI_Pause');
    click(first, 'UI_Toggle_gazeMode');
    setGazeModeFlag(false); // a new page load starts with the flag off
    const second = await rig(undefined, undefined, storage);
    expect(second.game.save.settings.gazeMode).toBe(true);
    expect(isGazeModeOn()).toBe(true);
    expect(inputOf(second).xr.gazeEnabled).toBe(true);
  });
});

describe('FlowUi: ray mode from the pause menu', () => {
  const gazePointerOn = (r: Rig): boolean => (r.world as unknown as { input: { xr: { gazeEnabled: boolean } } }).input.xr.gazeEnabled;

  it('has a Ray mode row next to Easy Snap and Gaze and pinch, and saves it', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'UI_Pause');
    expect(live(r)).toContain('UI_Toggle_rayMode');
    expect(isRayModeOn()).toBe(false);
    click(r, 'UI_Toggle_rayMode');
    expect(r.game.save.settings.rayMode).toBe(true);
    expect(last(r)).toEqual({ type: 'setting', key: 'rayMode', value: true });
    expect(isRayModeOn()).toBe(true);
    expect(isGazeModeOn()).toBe(true); // parts now answer to rays (GrabModeSystem listens to this flag)
    expect(gazePointerOn(r)).toBe(false); // the hands' own rays aim, not the head
    expect(parseSave(r.storage.data.get(SAVE_KEY) ?? null).save.settings.rayMode).toBe(true);
    click(r, 'UI_Toggle_rayMode');
    expect(isRayModeOn()).toBe(false);
    expect(isGazeModeOn()).toBe(false);
  });

  it('is exclusive with gaze and pinch: turning one on turns the other off, in the save and in the pointer', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_gazeMode');
    expect(gazePointerOn(r)).toBe(true);
    click(r, 'UI_Toggle_rayMode');
    expect(r.game.save.settings).toMatchObject({ gazeMode: false, rayMode: true });
    expect(gazePointerOn(r)).toBe(false);
    expect(isRayModeOn()).toBe(true);
    click(r, 'UI_Toggle_gazeMode');
    expect(r.game.save.settings).toMatchObject({ gazeMode: true, rayMode: false });
    expect(gazePointerOn(r)).toBe(true);
    expect(isRayModeOn()).toBe(false);
  });

  it('starts from the save: a player who saved ray mode begins in it', async () => {
    const storage = new FakeStorage();
    const first = await rig(undefined, undefined, storage);
    await toTown(first);
    click(first, 'UI_Pause');
    click(first, 'UI_Toggle_rayMode');
    setRayModeFlag(false); // a new page load starts with the flag off
    const second = await rig(undefined, undefined, storage);
    expect(second.game.save.settings.rayMode).toBe(true);
    expect(isRayModeOn()).toBe(true);
    expect(gazePointerOn(second)).toBe(false);
  });
});

describe('FlowUi: the pause menu', () => {
  it('pauses, toggles accessibility settings into the save, and resumes', async () => {
    const r = await rig();
    await toTown(r);
    expect(click(r, 'UI_Pause')).toBe(true);
    expect(r.game.mode).toBe('pause');
    expect(r.ui.currentView?.panel).toBe('pause');
    expect(live(r)).toEqual(['UI_PanelLeft', 'UI_PanelRight', 'UI_Toggle_easySnap', 'UI_Toggle_gazeMode', 'UI_Toggle_night', 'UI_Toggle_rayMode', 'UI_Toggle_xrayHint']);
    expect(find(r, 'UI_Pause').active).toBe(false);
    expect(visible(r, 'letter_envelope')).toBe(true); // the paused scene stays as it was

    expect(r.game.save.settings.easySnap).toBe(false);
    click(r, 'UI_Toggle_easySnap');
    expect(r.game.save.settings.easySnap).toBe(true);
    expect(last(r)).toEqual({ type: 'setting', key: 'easySnap', value: true });
    expect(parseSave(r.storage.data.get(SAVE_KEY) ?? null).save.settings.easySnap).toBe(true); // persisted
    click(r, 'UI_Toggle_gazeMode');
    click(r, 'UI_Toggle_easySnap');
    expect(r.game.save.settings).toMatchObject({ easySnap: false, gazeMode: true });

    click(r, 'UI_PanelLeft'); // Resume
    expect(r.game.mode).toBe('town');
    expect(live(r)).toEqual(['UI_Pause', 'letter_envelope']);
  });

  it('asks before it deletes progress, keeps the settings, and starts the trunk over', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'UI_Pause');
    click(r, 'UI_Toggle_xrayHint');
    const hint = r.game.save.settings.xrayHint;
    click(r, 'UI_PanelRight'); // Restart chapter: only asks
    expect(r.ui.currentView?.panel).toBe('restart');
    expect(r.game.save.letters.letter_1).not.toBe('locked');
    expect(live(r)).toEqual(['UI_PanelLeft', 'UI_PanelRight']);

    click(r, 'UI_PanelLeft'); // Keep playing
    expect(r.ui.currentView?.panel).toBe('pause');
    expect(r.game.save.letters.letter_1).not.toBe('locked');
    click(r, 'UI_PanelRight');
    click(r, 'UI_PanelRight'); // Restart, confirmed
    expect(r.game.mode).toBe('intro');
    expect(r.game.save.letters.letter_1).toBe('locked');
    expect(r.game.save.settings.xrayHint).toBe(hint);
    expect(last(r)).toEqual({ type: 'restarted' });
    expect(r.ui.localFlow.trunk).toBe('closed');
    expect(visible(r, 'trunk_main')).toBe(true);
    expect(visible(r, 'letter_envelope')).toBe(false);
    expect(live(r)).toEqual(['UI_Pause', 'trunk_main']);
    expect(Math.abs((r.scene.getObjectByName('PIV_Lid') as Object3D).rotation.x)).toBeLessThan(1e-9); // the lid is shut again

    // And the whole introduction plays again.
    await toTown(r);
    expect(r.game.mode).toBe('town');
  });
});

describe('FlowUi: a returning player', () => {
  it('skips the introduction and finds the letter waiting', async () => {
    const first = await rig();
    await toTown(first);
    const r = await rig(undefined, GIFT_HOST, first.storage);
    expect(r.game.mode).toBe('town');
    expect(r.ui.localFlow.trunk).toBe('gone');
    expect(visible(r, 'trunk_main')).toBe(false);
    run(r, 2);
    expect(visible(r, 'letter_envelope')).toBe(true);
    expect(live(r)).toEqual(['UI_Pause', 'letter_envelope']);
  });
});

describe('FlowUi: the gift panel', () => {
  const story = (game: GameSession): void => {
    game.openTrunk();
    for (const [n, machine, plot] of [[1, 'music_box', 'plot_music_box']] as const) {
      game.acceptLetter(`letter_${n}` as 'letter_1');
      game.assemblyComplete();
      game.machineRanCorrectly(machine);
      game.machinePlaced(machine, plot);
    }
    game.acceptLetter('letter_2');
    game.assemblyComplete();
    game.repairVerified('worn_spring');
    game.machineRanCorrectly('music_box');
    game.machinePlaced('music_box', 'plot_music_box');
  };

  it('shows the ribbon only when gifting is unlocked, then makes and delivers a link', async () => {
    const fresh = await rig();
    await toTown(fresh);
    expect(visible(fresh, 'UI_Gift')).toBe(false);

    const host: GiftHost = {
      build: (machineId, engraving) => ({ blueprintId: machineId, blueprintVersion: 1, placements: [{ socketId: 's', partId: 'p' }], engraving }),
      options: {
        catalogue: { blueprint: () => ({ version: 1, sockets: [{ id: 's', required: true }], accepts: () => true }), hasPart: () => true },
        verify: () => true,
      },
      pageUrl: () => 'https://example.test/',
    };
    const r = await rig(story, host);
    expect(r.game.mode).toBe('town');
    expect(r.game.giftAvailable).toBe(true);
    expect(visible(r, 'UI_Gift')).toBe(true);
    expect(find(r, 'UI_Gift').active).toBe(true);

    click(r, 'UI_Gift');
    expect(r.game.mode).toBe('gift');
    expect(r.ui.currentView?.panel).toBe('gift');
    expect(live(r)).toEqual(expect.arrayContaining(['UI_PanelLeft', 'UI_PanelRight']));
    expect(live(r).filter((n) => n.startsWith('UI_Engraving_'))).toHaveLength(8);
    expect(find(r, 'UI_Pause').active).toBe(false);

    click(r, 'UI_Engraving_thank_you');
    click(r, 'UI_PanelLeft'); // Make link
    expect(r.link.delivered).toHaveLength(0); // it is asynchronous: the codec compresses
    await until(() => r.link.delivered.length > 0);
    expect(r.link.delivered).toHaveLength(1);
    expect(r.link.delivered[0].startsWith('https://example.test/#g=')).toBe(true);
    expect(last(r)).toMatchObject({ type: 'gift-link', machineId: 'music_box', delivered: 'copied' });
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text)).join(' ')).toContain('Link copied.');

    click(r, 'UI_PanelRight'); // Close
    expect(r.game.mode).toBe('town');
    run(r, 2);
    expect(live(r)).toEqual(['UI_Gift', 'UI_Pause', 'letter_envelope']);
  });

  it('says so, and makes no link, when the machine cannot be built', async () => {
    const r = await rig(story, GIFT_HOST);
    click(r, 'UI_Gift');
    click(r, 'UI_PanelLeft');
    await new Promise((done) => setTimeout(done, 100)); // long enough for a link to have arrived if one were coming
    expect(r.link.delivered).toHaveLength(0);
    expect(types(r)).not.toContain('gift-link');
    expect(r.canvases.made.flatMap((c) => c.calls.map((t) => t.text)).join(' ')).toContain('not on the table');
  });
});

describe('installFlowUi', () => {
  it('registers a system that steps the UI every frame', async () => {
    const world = new World();
    for (const component of [RayInteractable, PokeInteractable, Socket]) world.registerComponent(component);
    const scene = new Scene();
    Object.assign(world, { scene, input: { xr: { gazeEnabled: false } } });
    const stage = world.createTransformEntity(new Group());
    scene.add(stage.object3D as Object3D);
    const game = new GameSession({ storage: new FakeStorage() });
    const files = props();
    const ui = await installFlowUi(world, {
      session: game,
      stage,
      loadGlb: async (path) => files[propKey(path)],
      createCanvas: canvasFactory().make,
      head: (out) => out.set(0, 0.4, 0.55),
    });
    const trunk = ui.pressables().find((p) => p.name === 'trunk_main')!;
    trunk.object.dispatchEvent({ type: 'click', object: scene.getObjectByName('COL_Latch_proxy') } as never);
    for (let t = 0; t < 0.8; t += FRAME) world.update(FRAME, t); // no ui.update call: only the system can open the lid
    expect(game.mode).toBe('town');
  });
});

describe('FlowUi: pause freezes the scene', () => {
  it('does not let the lid finish opening, or the story move, while the game is paused', async () => {
    const r = await rig();
    const latch = r.scene.getObjectByName('COL_Latch_proxy') as Object3D;
    click(r, 'trunk_main', latch);
    run(r, 0.3); // the lid is open less than halfway
    expect(click(r, 'UI_Pause')).toBe(true);
    run(r, 3);
    expect(r.game.mode).toBe('pause');
    expect(r.ui.localFlow.trunk).toBe('opening');
    expect(types(r)).toEqual([]); // no trunk-opened while paused
    click(r, 'UI_PanelLeft'); // Resume
    expect(r.game.mode).toBe('intro');
    run(r, 4);
    expect(r.game.mode).toBe('town');
    expect(r.ui.localFlow.trunk).toBe('gone');
    expect(types(r)).toEqual(['trunk-opened']);
  });

  it('explains each setting in a plain sentence on the panel', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'UI_Pause');
    const painted = r.canvases.made.flatMap((c) => c.calls.map((t) => t.text));
    for (const row of SETTING_ROWS) expect(painted).toContain(row.hint);
  });
});

describe('FlowUi: billboards follow the stage', () => {
  it('turns the pause and gift buttons to the player again when the stage is turned', async () => {
    const r = await rig();
    await toTown(r);
    const head = new Vector3(0, 0.4, 0.55);
    const med = r.scene.getObjectByName('UI_Pause') as Object3D;
    const facing = (): number => {
      med.updateWorldMatrix(true, false);
      const to = head.clone().sub(med.getWorldPosition(new Vector3())).normalize();
      return med.getWorldDirection(new Vector3()).dot(to);
    };
    expect(facing()).toBeGreaterThan(0.999);
    (r.stage.object3D as Object3D).rotation.y = 1.2; // the table anchor settled, or the player recentred
    (r.stage.object3D as Object3D).updateMatrixWorld(true);
    expect(facing()).toBeLessThan(0.9); // turned away with the stage
    r.ui.update(FRAME);
    expect(facing()).toBeGreaterThan(0.999);
  });
});

describe('FlowUi: a build without a letter (the daily repair)', () => {
  it('still tells the integrator the parcel is open, with no letter', async () => {
    const r = await rig();
    await toTown(r);
    click(r, 'letter_envelope');
    run(r, 1);
    click(r, 'UI_Accept');
    run(r, 1.2);
    expect(r.game.mode).toBe('build');
    Object.defineProperty(r.game, 'letter', { get: () => null }); // every letter is done: the build comes from the daily repair
    click(r, 'parcel');
    expect(last(r)).toEqual({ type: 'parcel-opened', letter: null });
  });
});

/** Letters 1 to 5 done through the real commands: the town of a player for whom the daily repair is unlocked (Letter 6 is waiting). */
function playToLetter5(game: GameSession): void {
  const step = (ok: boolean, what: string): void => expect(ok, what).toBe(true);
  step(game.openTrunk(), 'trunk');
  for (const [n, machine, repair] of [
    [1, 'music_box', null],
    [2, 'music_box', 'worn_spring'],
    [3, 'carousel', null],
    [4, 'windmill', null],
    [5, 'windmill', 'wrong_gear'],
  ] as const) {
    step(game.acceptLetter(`letter_${n}`), `accept ${n}`);
    step(game.assemblyComplete(), `assemble ${n}`);
    if (repair) step(game.repairVerified(repair), `repair ${n}`);
    step(game.machineRanCorrectly(machine), `run ${n}`);
    step(game.machinePlaced(machine, MACHINE_PLOT[machine]), `place ${n}`);
  }
}

describe('FlowUi: the daily repair entry (ADR-027)', () => {
  it('shows the Repair medallion in the town only once Letter 5 is done, and not while paused', async () => {
    const early = await rig();
    await toTown(early);
    expect(live(early)).not.toContain('UI_Daily'); // Letter 1 is waiting: nothing to repair yet
    expect(visible(early, 'UI_Daily')).toBe(false);

    const r = await rig(playToLetter5);
    run(r, 2); // the letter arrives
    expect(r.game.letter?.id).toBe('letter_6'); // the story is not finished: the repair does not wait for it
    expect(live(r)).toEqual(['UI_Daily', 'UI_Gift', 'UI_Pause', 'letter_envelope']);
    expect(visible(r, 'UI_Daily')).toBe(true);
    click(r, 'UI_Pause');
    expect(find(r, 'UI_Daily').active).toBe(false);
    expect(visible(r, 'UI_Daily')).toBe(false);
    click(r, 'UI_PanelLeft'); // Resume
    expect(find(r, 'UI_Daily').active).toBe(true);
  });

  it("starts today's repair from the medallion: Build opens on the bench, the integrator is told which repair and on what date, and it is done once for the date", async () => {
    const r = await rig(playToLetter5);
    run(r, 1);
    const pool = drawablePool(r.game.save); // only repairs of machines that stand in the town are drawn (the Well's and the Belfry's wait for theirs)
    const before = dateKey(new Date());
    expect(click(r, 'UI_Daily')).toBe(true);
    const after = dateKey(new Date());
    expect(r.game.mode).toBe('build');
    const event = real(r).find((e) => e.type === 'daily-repair');
    if (event?.type !== 'daily-repair') throw new Error('no daily-repair event');
    expect([before, after]).toContain(event.date);
    expect(event.repair).toBe(dailyRepairFor(event.date, pool)); // deterministic by date
    expect(r.ui.currentView).toMatchObject({ bench: true, parcel: 'closed', envelope: 'hidden', dailyButton: false });
    expect(live(r)).toEqual(['UI_Lens', 'UI_Pause', 'parcel']); // the lens (X-ray) shows wherever a machine is on the bench

    click(r, 'parcel'); // the parcel opens as for a letter; the integrator ignores the letter that is waiting
    expect(types(r)).toContain('parcel-opened');

    // The repair ran correctly and the machine went back to its plot (the integrator's `finish` and `commitPlacement`).
    expect(r.game.assemblyComplete()).toBe(true);
    expect(r.game.dailyRepairVerified(event.date)).toBe(true);
    expect(r.game.machineRanCorrectly(event.repair.blueprintId)).toBe(true);
    expect(r.game.machinePlaced(event.repair.blueprintId, MACHINE_PLOT[event.repair.blueprintId])).toBe(true);
    r.ui.onModeChange();
    expect(r.game.save.dailyDone).toBe(event.date);
    run(r, 1);
    expect(live(r)).toEqual(['UI_Gift', 'UI_Pause', 'letter_envelope']);
    expect(click(r, 'UI_Daily')).toBe(false); // done for today
    expect(visible(r, 'UI_Daily')).toBe(false);
  });
});

describe('FlowUi: returning to the gift panel', () => {
  it('lists the machines standing in the town each time, not the ones from the first visit', async () => {
    const r = await rig((game) => {
      game.openTrunk();
      game.acceptLetter('letter_1');
      game.assemblyComplete();
      game.machineRanCorrectly('music_box');
      game.machinePlaced('music_box', 'plot_music_box');
      game.acceptLetter('letter_2');
      game.assemblyComplete();
      game.repairVerified('worn_spring');
      game.machineRanCorrectly('music_box');
      game.machinePlaced('music_box', 'plot_music_box');
    });
    const painted = (): string[] => r.canvases.made.flatMap((c) => c.calls.map((t) => t.text));
    click(r, 'UI_Gift');
    expect(painted()).toContain('Machine: Music Box');
    expect(painted()).not.toContain('Machine: Carousel');
    click(r, 'UI_PanelRight'); // Close
    // The carousel is built and placed in the meantime.
    expect(r.game.acceptLetter('letter_3')).toBe(true);
    r.game.assemblyComplete();
    expect(r.game.machineRanCorrectly('carousel')).toBe(true);
    expect(r.game.machinePlaced('carousel', 'plot_carousel')).toBe(true);
    r.ui.onModeChange();
    run(r, 1);
    click(r, 'UI_Gift');
    click(r, 'UI_Machine'); // with the first visit's list this would still be one machine, and the button would do nothing
    expect(painted()).toContain('Machine: Carousel');
  });
});

describe('FlowUi: the town is not in yet', () => {
  const painted = (r: Rig): string => r.canvases.made.flatMap((c) => c.calls.map((t) => t.text)).join('|');

  it('shows nothing while the trunk is closed, "Waking Tockton…" once it has opened, and nothing again when the town is in', async () => {
    const r = await rig();
    r.ui.setTownLoad('loading');
    expect(visible(r, 'UI_TownWait')).toBe(false); // the town is hidden until the trunk opens, there is nothing to wait for yet
    await toTown(r);
    expect(visible(r, 'UI_TownWait')).toBe(true);
    expect(painted(r)).toContain('Waking Tockton…');
    expect(visible(r, 'UI_TownRetry')).toBe(false);
    expect(find(r, 'UI_TownRetry').active).toBe(false); // no retry while it is loading: that would load it twice

    r.ui.setTownLoad('ready');
    expect(visible(r, 'UI_TownWait')).toBe(false);
    expect(visible(r, 'UI_TownRetry')).toBe(false);
  });

  it('turns to a calm message with a working "Try again" when the town could not be loaded, and the retry asks the integrator once', async () => {
    const r = await rig();
    r.ui.setTownLoad('loading');
    await toTown(r);
    r.ui.setTownLoad('failed');
    expect(visible(r, 'UI_TownWait')).toBe(true);
    expect(visible(r, 'UI_TownRetry')).toBe(true);
    expect(painted(r)).toContain('Tockton would not wake.');
    expect(painted(r)).toContain('Try again');
    expect(find(r, 'UI_TownRetry').active).toBe(true);

    expect(click(r, 'UI_TownRetry')).toBe(true);
    expect(types(r)).toEqual(['trunk-opened', 'town-retry']);
    expect(cues(r)).toContain('button');

    // The integrator starts the load again: the plaque goes (a second press would load the town twice), the message waits.
    r.ui.setTownLoad('loading');
    expect(visible(r, 'UI_TownRetry')).toBe(false);
    expect(click(r, 'UI_TownRetry')).toBe(false);
    expect(types(r).filter((t) => t === 'town-retry')).toHaveLength(1);
    expect(painted(r)).toContain('Waking Tockton…');
  });

  it('keeps the cue off a game whose town is never deferred, and under a panel', async () => {
    const r = await rig();
    await toTown(r);
    expect(visible(r, 'UI_TownWait')).toBe(false); // the integrator never said the town is missing
    r.ui.setTownLoad('failed');
    expect(visible(r, 'UI_TownWait')).toBe(true);
    click(r, 'UI_Pause');
    expect(visible(r, 'UI_TownWait')).toBe(false);
    expect(find(r, 'UI_TownRetry').active).toBe(false);
  });
});

describe('FlowUi: housekeeping', () => {
  it('releases every canvas texture on dispose', async () => {
    const r = await rig();
    const accept = r.scene.getObjectByName('UI_Accept') as Mesh;
    let freed = 0;
    accept.geometry.addEventListener('dispose', () => freed++);
    r.ui.dispose();
    expect(freed).toBe(1);
  });

  it('does nothing before init and releases every target on dispose', async () => {
    const r = await rig();
    expect(live(r).length).toBeGreaterThan(0);
    r.ui.dispose();
    expect(live(r)).toEqual([]);
    r.ui.update(0.1); // harmless after dispose
  });
});
