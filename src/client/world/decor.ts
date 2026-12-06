/**
 * The flourishes (P1.2): little props the player sets on three anchors of the bench after the machine has run true. `DecorBench` stands the props on the stage,
 * draws the rings that mark the anchors while an item is armed, and answers which anchor a tap on the page was meant for.
 *
 * The anchors lie in the strip of velvet in front of the machine, between the tray's front edge and the bench's, which is inside what the phone's frame shows (see
 * `portraitBoxes`). Their ids are `flourishAnchors(machine)`; the props are the GLBs named in `assets/decor.json` (an item with no prop there, or whose file does
 * not load, is drawn as a small brass token so a placed flourish is always seen).
 */
import { Box3, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry, SphereGeometry, Vector3 } from '@iwsdk/core';
import type { Camera, Object3D } from '@iwsdk/core';
import type { MachineId } from '../../shared/game/content';
import { flourishAnchors } from '../../shared/race';
import type { MaterialRegistry } from './materials';
import { applyLibraryMaterials } from './materials';
import { loadModel } from './town/scene';
import type { ModelSource } from './town/scene';
import { benchZ } from './ui/layout';

/** Where the three anchors stand, stage-local metres: the front strip of the bench (its top is 3 cm up), left to right as the player sees them in landscape. */
export const ANCHOR_SPOTS: ReadonlyArray<readonly [x: number, y: number, z: number]> = [
  [-0.045, 0.03, benchZ(1) + 0.082],
  [0.0025, 0.03, benchZ(1) + 0.082],
  [0.05, 0.03, benchZ(1) + 0.082],
];
/** The tallest side of a prop, metres: it must stand in the 2 cm strip beside a machine. */
export const PROP_SIZE_M = 0.026;
/** How near, in pixels, a tap must be to an anchor to mean it. The nearest one wins; the anchors are 40 px or more apart on every phone. */
export const ANCHOR_REACH_PX = 56;

const RING_COLOUR = 0xffc66d; // the lamp
const TOKEN_COLOUR = 0xc9a227; // the brass

/** One anchor as the screen sees it. */
export interface ScreenPoint {
  id: string;
  x: number;
  y: number;
}

/** The anchor nearest to the tap, within `reach` pixels; null when none is. Pure. */
export function pickAnchor(points: readonly ScreenPoint[], x: number, y: number, reach: number = ANCHOR_REACH_PX): string | null {
  let best: string | null = null;
  let bestD = reach * reach;
  for (const p of points) {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

export interface DecorBenchOptions {
  /** The stage root: the props and the rings are its children. */
  stage: Object3D;
  machine: MachineId;
  materials: MaterialRegistry;
  /** Draws a frame soon (the render budget's `wake`). */
  keepAwake?: () => void;
  /** Where the GLBs come from. Defaults to the app's loader. */
  source?: ModelSource;
  /** Where `decor.json` comes from. Defaults to fetching it next to the models. */
  manifest?: () => Promise<Record<string, string>>;
}

/** Structurally the controller's `DecorPort` (`show`, `marks`). */
export class DecorBench {
  private readonly root = new Group();
  private readonly rings = new Group();
  private readonly placed = new Map<string, { item: string; node: Object3D }>();
  private wanted: Readonly<Record<string, string>> = {};
  private manifest: Promise<Record<string, string>> | null = null;
  private readonly anchors: readonly string[];
  private readonly scratch = new Vector3();

  constructor(private readonly opt: DecorBenchOptions) {
    this.anchors = flourishAnchors(opt.machine);
    this.root.name = 'Flourishes';
    this.rings.name = 'FlourishMarks';
    const ring = new RingGeometry(0.0125, 0.0165, 28).rotateX(-Math.PI / 2);
    const paint = new MeshBasicMaterial({ color: RING_COLOUR, transparent: true, opacity: 0.9, depthWrite: false });
    this.anchors.forEach((id, i) => {
      const mark = new Mesh(ring, paint);
      mark.name = id;
      mark.position.set(...ANCHOR_SPOTS[i]);
      mark.position.y += 0.0008;
      this.rings.add(mark);
    });
    this.rings.visible = false;
    this.root.add(this.rings);
    opt.stage.add(this.root);
  }

  /** The rings that say where a flourish can go, shown while one is armed. */
  marks(on: boolean): void {
    this.rings.visible = on;
    this.opt.keepAwake?.();
  }

  /** Exactly these flourishes stand on the bench; an anchor not in `decor` is empty. */
  show(decor: Readonly<Record<string, string>>): void {
    this.wanted = { ...decor };
    for (const [anchor, { item, node }] of [...this.placed]) {
      if (this.wanted[anchor] === item) continue;
      node.removeFromParent();
      this.placed.delete(anchor);
    }
    for (const [anchor, item] of Object.entries(this.wanted)) {
      const i = this.anchors.indexOf(anchor);
      if (i < 0 || this.placed.has(anchor)) continue;
      const holder = new Group();
      holder.name = `${anchor}:${item}`;
      holder.position.set(...ANCHOR_SPOTS[i]);
      this.root.add(holder);
      this.placed.set(anchor, { item, node: holder });
      void this.fill(anchor, item, holder);
    }
    this.opt.keepAwake?.();
  }

  /** The anchors in pixels for a page of `width` x `height`, seen through `camera`: what `pickAnchor` reads. */
  screenPoints(camera: Camera, width: number, height: number): ScreenPoint[] {
    this.opt.stage.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    return this.anchors.map((id, i) => {
      this.scratch.set(...ANCHOR_SPOTS[i]);
      this.opt.stage.localToWorld(this.scratch).project(camera);
      return { id, x: ((this.scratch.x + 1) / 2) * width, y: ((1 - this.scratch.y) / 2) * height };
    });
  }

  /** The anchor a tap at (`x`, `y`) means, or null. */
  anchorAt(camera: Camera, width: number, height: number, x: number, y: number): string | null {
    return pickAnchor(this.screenPoints(camera, width, height), x, y);
  }

  private async fill(anchor: string, item: string, holder: Object3D): Promise<void> {
    let prop: Object3D | null = null;
    try {
      const path = (await this.paths())[item];
      if (path) prop = await this.prop(path);
    } catch (e) {
      console.warn(`[gearfolk] the flourish "${item}" did not load; a brass token stands in:`, e);
    }
    if (this.placed.get(anchor)?.node !== holder) return; // taken away or changed while it loaded
    holder.add(prop ?? this.token());
    this.opt.keepAwake?.();
  }

  private paths(): Promise<Record<string, string>> {
    this.manifest ??= (this.opt.manifest ?? defaultManifest)();
    return this.manifest;
  }

  /** A prop from its GLB, scaled so its longest side is `PROP_SIZE_M`, standing on the point it is placed at. */
  private async prop(path: string): Promise<Object3D> {
    const model = await (this.opt.source ?? loadModel)(path.replace(/^assets\/models\//, ''));
    const root = model.scene.clone(true);
    applyLibraryMaterials(root, this.opt.materials);
    const box = new Box3().setFromObject(root);
    const size = box.getSize(new Vector3());
    const scale = PROP_SIZE_M / Math.max(size.x, size.y, size.z, 1e-6);
    const centre = box.getCenter(new Vector3());
    const holder = new Group();
    root.scale.setScalar(scale);
    root.position.set(-centre.x * scale, -box.min.y * scale, -centre.z * scale);
    holder.add(root);
    return holder;
  }

  private token(): Object3D {
    const ball = new Mesh(new SphereGeometry(0.009, 16, 12), new MeshStandardMaterial({ color: TOKEN_COLOUR, metalness: 0.8, roughness: 0.35 }));
    ball.position.y = 0.009;
    return ball;
  }
}

const defaultManifest = async (): Promise<Record<string, string>> => {
  const res = await fetch(`${import.meta.env.BASE_URL}assets/decor.json`);
  if (!res.ok) throw new Error(`decor.json ${res.status}`);
  return (await res.json()) as Record<string, string>;
};
