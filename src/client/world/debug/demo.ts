/**
 * Desktop demo view (debug only): `/?debug&demo=music_box` (or `carousel`, `windmill`, `well`, `belfry`, `clock_tower`) skips the flow and
 * shows that finished machine running, so the way its parts work together can be watched in a plain browser window. `demo=town` puts all
 * six machines on their plots, awake and running, which is how the awake town's draw calls are measured (`window.__world.renderer.info`).
 * `demo=saltwind` shows the harbour town (P2) with both of its districts awake; `&night` lights its lamps and `&asleep` leaves it frozen.
 *
 * It is not an animation of its own. The machine is the one the game builds (`buildMachine`), the speeds are the solver's
 * (`solveAssembly` at eight wind units), and the rig is stepped by the town runtime exactly as in play (`stepRig`). All this file
 * adds is what a headset does for the player: it winds the spring, winds it again when it has run down, and moves the camera.
 *
 * `&fault=<repair id>` (`worn_spring`, `racing_platter`, `hurried_hands`, ...) breaks the machine the way the daily race does: the challenge for that
 * repair is built (`challengeFrom`), and the solver is given the machine as the race starts it (`startAssembly`: the faulty part in its socket),
 * so the rotors turn at the faulty speeds and a short-runtime spring runs down early. The finished-machine rigs take no parts, so the faulty gear
 * itself is not drawn; the symptom is the solver's. The Clock Tower keeps the clock of the page whatever the solver says, so its fault shows in the readout only.
 *
 * Without `?debug` nothing here is reached (`demoRequest` returns null). It never creates a GameSession, so it reads and writes no
 * save. The Music Box stands on the workbench where the game puts the machine it has just finished; the Carousel, the Windmill, the
 * Well and the Belfry stand on their plots, awake (the Well's basin starts empty so the fill can be watched), and so does the Clock Tower,
 * which keeps time by the clock of the page (its pendulum, escapement, hands and the hour that rings as it appears); its train is turned
 * by the tower's own system, not by the town's rotors.
 */
import { Box3, createSystem, Vector3 } from '@iwsdk/core';
import type { Object3D, World } from '@iwsdk/core';
import { AudioEngine, bindClockTowerAudio } from '../audio';
import type { Challenge } from '../../../shared/api';
import { getBlueprint, repairStart, solveAssembly } from '../../../shared/content/blueprints';
import { plotOfMachine } from '../../../shared/content/towns';
import { plotOf, PLOT_IDS, TOCKTON_MACHINE_IDS } from '../../../shared/game/content';
import type { MachineId } from '../../../shared/game/content';
import { clockTowerEvents, startClockTower } from '../machines/clock-tower';
import type { MaterialRegistry } from '../materials';
import { applyLibraryMaterials } from '../materials';
import type { RenderBudget } from '../render-budget';
import { allFaults, challengeFrom, startAssembly, townOfMachine } from '../../../shared/race';
import { faultPool } from '../../../shared/race/pool';
import { MAX_WIND_UNITS } from '../../../shared/sim';
import type { SolveResult } from '../../../shared/sim';
import { STAGE_NODE_ID } from '../stage';
import { BLUEPRINT_SOCKET_IDS, buildMachine, installTown, loadModel } from '../town';
import type { MachineRig, TownRuntime } from '../town';
import { stepRig } from '../town/motion';
import { BENCH, benchPoint, benchZ } from '../ui/layout';

/** The finished machines `buildMachine` makes. */
export const DEMO_MACHINES = ['music_box', 'carousel', 'windmill', 'well', 'belfry', 'clock_tower', 'winch', 'lighthouse'] as const;
export type DemoMachine = (typeof DEMO_MACHINES)[number];
/** `?debug&demo=town`: every machine of the game on its own plot. */
export const DEMO_TOWN = 'town';
/** `?debug&demo=saltwind`: the harbour town, built in code, with no machine on show. */
export const DEMO_SALTWIND = 'saltwind';
export type DemoRequest = DemoMachine | typeof DEMO_TOWN | typeof DEMO_SALTWIND;

export const DEMO_HINT = 'Debug demo: the real solver is turning this machine. Drag to look around, scroll to zoom.';

/** The machine `?debug&demo=<machine>` asks for, or null. Without `debug` the demo does not exist. */
export function demoRequest(search: string): DemoRequest | null {
  const params = new URLSearchParams(search);
  const wanted = params.get('demo');
  if (!params.has('debug') || wanted === null) return null;
  if (wanted === DEMO_TOWN || wanted === DEMO_SALTWIND || (DEMO_MACHINES as readonly string[]).includes(wanted)) return wanted as DemoRequest;
  console.warn(`[gearfolk] demo "${wanted}" has no finished machine in this build (try ${DEMO_MACHINES.join(', ')}, ${DEMO_TOWN}, ${DEMO_SALTWIND}); starting the game.`);
  return null;
}

// ---- Fault -------------------------------------------------------------------------------------------------------------

/** Any real day will do: the demo reads the machine, the faulty part and the symptom from the challenge, never the day, the tray or the letter. */
const FAULT_DAY = '2026-12-08';

/** The race challenge for the authored repair `id`, or null when there is no such repair or the generator does not use it. */
export function faultChallenge(id: string): Challenge | null {
  const repair = faultPool().find((r) => r.id === id);
  const socket = repair && repairStart(repair)?.faultySocket;
  const fault = repair && allFaults().find((f) => f.machine === repair.blueprintId && f.socket === socket && f.faultyPartId === repair.faultyPartId);
  return fault ? challengeFrom(FAULT_DAY, FAULT_DAY, [fault], { town: townOfMachine(fault.machine) }) : null; // the machine's own town hosts the day (a Saltwind fault is no Tockton day)
}

/** The repair `&fault=<repair id>` asks for, as the race's challenge, or null (with a warning when the id is wrong). */
export function faultRequest(search: string): Challenge | null {
  const id = new URLSearchParams(search).get('fault');
  if (id === null) return null;
  const challenge = faultChallenge(id);
  if (!challenge) console.warn(`[gearfolk] fault "${id}" is not a repair the daily race uses; showing the machine whole. Try: ${faultPool().map((r) => r.id).join(', ')}.`);
  return challenge;
}

/** A line for the readout: which part is wrong and what it does. */
const faultLine = (c: Challenge): string =>
  `fault: ${c.faultyPartId} in ${c.faultySocket}, ` + (c.symptom.kind === 'short_runtime' ? `runs ${c.symptom.seconds} s then stops` : `${c.symptom.ratio.toFixed(2)}x the proper speed`);

// ---- Winding ------------------------------------------------------------------------------------------------------------

/** The machine counts as stopped (and is wound again) once its eased speed is below this fraction of full speed. */
const STOPPED_SPEED = 0.02;

/**
 * The spring's run, as Gameplay does it for a finished machine: the machine runs for the solver's `runSeconds` (all of them for
 * a wind-driven one), then `running` goes false and the rig eases to a stop. Here it is then wound again, for ever.
 */
export class Winding {
  /** Seconds of spring left; Infinity for a machine that has the wind. */
  left = 0;
  /** How many times it has been wound. */
  windings = 0;

  constructor(
    readonly rig: MachineRig,
    readonly result: SolveResult,
  ) {
    rig.result = result;
    this.windUp();
  }

  windUp(): void {
    this.rig.running = true;
    this.left = this.result.continuous ? Infinity : this.result.runSeconds;
    this.windings += 1;
  }

  update(dt: number): void {
    if (this.rig.running) {
      this.left -= dt;
      if (this.left <= 0) {
        this.left = 0;
        this.rig.running = false;
      }
    } else if (this.rig.speed < STOPPED_SPEED) {
      this.windUp();
    }
  }
}

// ---- Camera -------------------------------------------------------------------------------------------------------------

const _eye = new Vector3();

/** A point `distance` from `target`, `azimuth` radians round it (0 is straight in front, on +Z) and `elevation` above the ground plane. */
export function orbitPosition(out: Vector3, target: Vector3, distance: number, azimuth: number, elevation: number): Vector3 {
  const flat = distance * Math.cos(elevation);
  return out.set(target.x + flat * Math.sin(azimuth), target.y + distance * Math.sin(elevation), target.z + flat * Math.cos(azimuth));
}

/** Slow turn of the auto-orbit, radians per second. */
const AUTO_ORBIT_RAD_S = 0.18;

/** A machine seen only from its front: the camera swings to and fro within `half` radians of `centre` instead of circling it. */
export interface Swing {
  readonly centre: number;
  readonly half: number;
}

/** The way the auto-orbit goes next (+1 or -1): it turns round at the edge of the swing and, if the camera was dragged outside it, heads back in. */
export const swingDirection = (azimuth: number, direction: 1 | -1, swing: Swing): 1 | -1 =>
  Math.abs(azimuth - swing.centre) > swing.half ? (azimuth > swing.centre ? -1 : 1) : direction;
const MIN_ELEVATION = (5 * Math.PI) / 180;
const MAX_ELEVATION = (80 * Math.PI) / 180;
const DRAG_RAD_PER_PX = 0.007;
const ZOOM_PER_WHEEL = 0.0012;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.2;
/** A frame longer than this (a hidden tab, a hitch) is cut. */
const MAX_FRAME_S = 0.1;

class OrbitView {
  azimuth: number;
  private zoom = 1;
  private dragging = false;
  private direction: 1 | -1 = 1;

  constructor(
    private readonly world: World,
    private readonly target: Vector3,
    private readonly radius: number,
    private elevation: number,
    private readonly swing: Swing | null = null,
  ) {
    this.azimuth = swing ? swing.centre : 0.35;
    const el = window;
    el.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element | null)?.closest('button, a, input, select, textarea')) this.dragging = true;
    });
    const stop = (): void => void (this.dragging = false);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('blur', stop);
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.azimuth -= e.movementX * DRAG_RAD_PER_PX;
      this.elevation = Math.min(MAX_ELEVATION, Math.max(MIN_ELEVATION, this.elevation + e.movementY * DRAG_RAD_PER_PX));
    });
    el.addEventListener(
      'wheel',
      (e) => {
        this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * (1 + e.deltaY * ZOOM_PER_WHEEL)));
      },
      { passive: true },
    );
  }

  /** Distance at which a sphere of the machine's radius fills the narrower of the two fields of view. */
  private distance(): number {
    const camera = this.world.camera;
    const vertical = (camera.fov * Math.PI) / 180;
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
    return (this.radius / Math.sin(Math.min(vertical, horizontal) / 2)) * this.zoom;
  }

  update(dt: number): void {
    if (!this.dragging) {
      if (this.swing) this.direction = swingDirection(this.azimuth, this.direction, this.swing);
      this.azimuth += AUTO_ORBIT_RAD_S * this.direction * dt;
    }
    const camera = this.world.camera;
    orbitPosition(_eye, this.target, this.distance(), this.azimuth, this.elevation);
    camera.parent?.worldToLocal(_eye);
    camera.position.copy(_eye);
    camera.updateWorldMatrix(true, false);
    camera.lookAt(this.target);
  }
}

// ---- The demo -----------------------------------------------------------------------------------------------------------

const HUD_PERIOD_S = 0.25;

interface DemoLook {
  /** Camera height above the ground plane, degrees. */
  elevationDeg: number;
  /** How much of the field of view the machine fills; below 1 is closer. */
  closeness: number;
  /** Set for a machine with a front (the Clock Tower's dial, on +Z): the camera stays on that side. Left out: it circles the machine. */
  swing?: Swing;
}
/**
 * The stage is lit for a player sitting on its +Z side (the key light at x -0.5, z +0.4, the cool ground colour below), so the back of the
 * tower and of the town is nearly black in a 2D view; it is not a missing light or an unswapped material. The tower therefore shows its
 * dial side, swinging 35 degrees either way so the dial, hands, bell and balcony are seen from a little to each side.
 */
const LOOKS: Readonly<Record<DemoRequest, DemoLook>> = {
  town: { elevationDeg: 30, closeness: 0.8 },
  saltwind: { elevationDeg: 26, closeness: 0.8 },
  music_box: { elevationDeg: 38, closeness: 0.8 },
  carousel: { elevationDeg: 18, closeness: 0.95 },
  windmill: { elevationDeg: 14, closeness: 0.95 },
  // Tall and narrow: the framing sphere must be at least as tall as the machine, or the basin and jet (Well, 23 cm) and the bell and weathervane
  // (Belfry, 30.7 cm) are out of the picture, which is the whole payoff. Scroll to come closer.
  well: { elevationDeg: 24, closeness: 1.1 },
  belfry: { elevationDeg: 14, closeness: 1.12 },
  clock_tower: { elevationDeg: 8, closeness: 0.95, swing: { centre: 0, half: (35 * Math.PI) / 180 } },
  // Saltwind: the Winch is wide and low, the Lighthouse a tower like the Belfry (the lantern and its beams are the payoff).
  winch: { elevationDeg: 16, closeness: 0.95 },
  lighthouse: { elevationDeg: 12, closeness: 1.1 },
};

class Demo {
  private hudClock = HUD_PERIOD_S;

  constructor(
    readonly machine: DemoRequest,
    readonly rig: MachineRig,
    readonly winding: Winding,
    private readonly view: OrbitView,
    private readonly hud: HTMLElement,
    private readonly budget: RenderBudget,
    /** The other machines of the town demo, wound with the first. */
    private readonly others: readonly Winding[] = [],
    /** The race challenge this machine is broken by (`&fault=`), or null. */
    private readonly fault: Challenge | null = null,
  ) {}

  update(rawDt: number): void {
    const dt = rawDt < MAX_FRAME_S ? rawDt : MAX_FRAME_S;
    this.winding.update(dt);
    for (const w of this.others) w.update(dt);
    this.view.update(dt);
    this.budget.wake(); // the camera moves every frame, so the 2D page draws every frame
    this.hudClock += dt;
    if (this.hudClock >= HUD_PERIOD_S) {
      this.hudClock = 0;
      this.hud.textContent = this.text();
    }
  }

  /** Solver values only: what the machine is being driven with right now. */
  private text(): string {
    const { result, rig } = this.winding;
    const wound = !result.continuous && rig.running ? `, wound to ${MAX_WIND_UNITS}/${MAX_WIND_UNITS}` : ''; // not claimed once the spring is spent
    const lines = [`${this.machine}: solver says "${result.status}"${wound}`];
    if (this.fault) lines.push(faultLine(this.fault));
    if (this.machine === 'clock_tower') return [...lines, 'keeps time: the pendulum steps the train, the hands show the clock of this page'].join('\n');
    lines.push(result.continuous ? 'driven by the wind' : `spring: ${this.winding.left.toFixed(1)} of ${result.runSeconds.toFixed(1)} s left${rig.running ? '' : ' (run down)'}`);
    for (const [socket, omega] of Object.entries(result.angularVelocity)) {
      if (rig.rotors.some((r) => r.socketId === socket)) lines.push(`${socket}: ${(omega * rig.speed).toFixed(2)} rad/s`);
    }
    return lines.join('\n');
  }

  /** What `window.__gfDemo` shows (QA): the machine, the winding and each rotor's unwrapped angle. */
  state() {
    return {
      machine: this.machine,
      fault: this.fault?.faultyPartId ?? null,
      status: this.winding.result.status,
      running: this.rig.running,
      speed: this.rig.speed,
      left: this.winding.left,
      windings: this.winding.windings,
      lidAngle: this.rig.lid?.angle ?? null,
      rotors: this.rig.rotors.map((r) => ({ socketId: r.socketId, theta: r.theta })),
      horses: this.rig.bobbers.map((b) => b.node.position.y),
    };
  }
}

const running = new WeakMap<World, { update(dt: number): void }>();

/** Steps the demo every frame, after the town (11) has stepped the machine. */
export class DemoSystem extends createSystem({}) {
  update(dt: number): void {
    running.get(this.world)?.update(dt);
  }
}

function makeHud(): HTMLElement {
  const hud = document.createElement('pre');
  hud.id = 'gf-demo-hud';
  hud.setAttribute('aria-hidden', 'true');
  hud.style.cssText =
    'position:fixed;left:12px;top:64px;margin:0;padding:8px 10px;max-width:70vw;z-index:50;pointer-events:none;' + // under the Back button, clear of the hint pill
    'font:12px/1.35 ui-monospace,Consolas,monospace;color:#f2e6cf;background:rgba(43,26,15,0.72);border-radius:4px;white-space:pre-wrap';
  document.body.append(hud);
  return hud;
}

/** Sits the finished machine where the game would, and returns the point the camera looks at and how big the machine is. */
async function place(world: World, town: TownRuntime, materials: MaterialRegistry, rig: MachineRig, machine: MachineId, onBench: boolean): Promise<Object3D> {
  const stage = world.getSceneObject(STAGE_NODE_ID);
  if (!stage) throw new Error(`Scene node "${STAGE_NODE_ID}" is missing.`);
  if (onBench) {
    const bench = (await loadModel('tockton/workshop/workbench.glb')).scene;
    applyLibraryMaterials(bench, materials);
    bench.position.set(0, 0, benchZ(town.townScale));
    stage.add(bench);
    const at = benchPoint(town.townScale, BENCH.build);
    rig.root.position.set(at.x, at.y, at.z);
    stage.add(rig.root);
    town.addRig(rig);
  } else {
    const plot = plotOf(machine);
    if (plot === undefined) {
      // Saltwind's machines have no plot in Tockton: the demo stands one on the stage's own origin, where the camera looks.
      town.restore(PLOT_IDS); // the backdrop is Tockton, awake, as behind the other machines' loops
      stage.add(rig.root);
      town.addRig(rig);
      return rig.root;
    }
    if (!town.placeRig(rig)) throw new Error(`The town has no plot for the ${machine}.`);
    town.restore([plot]);
    rig.restored = false; // placeRig says "a saved game put it here": the demo wants to see the Well's basin fill, so it starts empty
  }
  return rig.root;
}

/** The harbour town on its own: both districts woken (the machines' plots), night if asked, and the camera orbiting the quay. */
function installSaltwindDemo(world: World, town: TownRuntime, budget: RenderBudget, params: URLSearchParams): void {
  if (!params.has('asleep')) town.restore(['winch', 'lighthouse'].flatMap((m) => plotOfMachine(m) ?? []));
  town.setNight(params.has('night'), true);
  world.scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(town.town.group);
  const look = LOOKS.saltwind;
  const view = new OrbitView(world, box.getCenter(new Vector3()), (box.getSize(new Vector3()).length() / 2) * look.closeness, (look.elevationDeg * Math.PI) / 180);
  running.set(world, {
    update(dt: number): void {
      view.update(dt < MAX_FRAME_S ? dt : MAX_FRAME_S);
      budget.wake();
    },
  });
  world.registerSystem(DemoSystem, { priority: 12 });
  budget.wake();
}

/**
 * Builds the finished machine, puts it where the game does, winds it with the real solver's result and starts the camera.
 * The caller (src/index.ts) switches the page to its preview mode.
 */
export async function installDemo(world: World, materials: MaterialRegistry, texturesReady: Promise<void>, budget: RenderBudget, request: DemoRequest): Promise<void> {
  const audio = new AudioEngine();
  audio.installGestureUnlock(); // the melody sounds after the first click or key press
  const params = new URLSearchParams(window.location.search);
  const town = await installTown(world, { registry: materials, audio, keepAwake: () => budget.wake(), town: request === DEMO_SALTWIND ? 'saltwind' : undefined });
  await texturesReady;
  if (request === DEMO_SALTWIND) return installSaltwindDemo(world, town, budget, params);
  // One machine, or the whole town: every machine of the game, each on its own plot.
  const ids: readonly MachineId[] = request === DEMO_TOWN ? TOCKTON_MACHINE_IDS : [request];
  const fault = faultRequest(window.location.search);
  if (fault && !ids.includes(fault.machine)) console.warn(`[gearfolk] the ${fault.machine} fault does not apply to demo "${request}"; showing it whole.`);
  const windings: Winding[] = [];
  const rigs: MachineRig[] = [];
  for (const id of ids) {
    const blueprint = getBlueprint(id);
    const rig = await buildMachine(id, loadModel, materials, BLUEPRINT_SOCKET_IDS);
    if (!blueprint || !rig) throw new Error(`There is no finished ${id} to show.`);
    const broken = fault?.machine === id ? fault : null;
    const outcome = solveAssembly(blueprint, broken ? startAssembly(broken) : blueprint.intended, MAX_WIND_UNITS);
    if (!outcome.ok) throw new Error(`The solver rejected the ${id}: ${JSON.stringify(outcome.errors)}`);
    await place(world, town, materials, rig, id, request === 'music_box');
    windings.push(new Winding(rig, outcome.result));
    if (id === 'clock_tower') {
      bindClockTowerAudio(audio, clockTowerEvents);
      startClockTower(world, rig, { strikeOnStart: true }); // a town tower does not run down: its clock runs for as long as the page does
    }
    if (rig.lid) rig.lid.angle = rig.lid.openRad; // open from the first frame: the mechanism is what there is to see
    stepRig(rig, 0, 0); // poses the open lid before the machine is measured and drawn
    rigs.push(rig);
  }
  if (request === DEMO_TOWN) town.restore(PLOT_IDS);
  const rig = rigs[0];
  world.scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(request === DEMO_TOWN ? town.town.group : rig.root);
  const look = LOOKS[request];
  const view = new OrbitView(world, box.getCenter(new Vector3()), (box.getSize(new Vector3()).length() / 2) * look.closeness, (look.elevationDeg * Math.PI) / 180, look.swing ?? null);

  const demo = new Demo(request, rig, windings[0], view, makeHud(), budget, windings.slice(1), fault && ids.includes(fault.machine) ? fault : null);
  running.set(world, demo);
  world.registerSystem(DemoSystem, { priority: 12 });
  Object.assign(window, { __gfDemo: demo });
  budget.wake();
}
