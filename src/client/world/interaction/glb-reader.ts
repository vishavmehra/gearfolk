import { BoxGeometry, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';
import type { Object3D } from 'three';

/**
 * Reads the interaction empties a Blender asset carries (BLENDER_PRODUCTION_GUIDELINES §9, ADR-033): `SOCKET_<Name>`
 * with `userData.gf = {type:'socket', accepts:[...]}` and `COL_<Purpose>` with `{type:'collider', shape, purpose}`.
 * No IWSDK imports: it works on a loaded glTF scene graph, so Vitest can run it in node.
 */

export const SOCKET_PREFIX = 'SOCKET_';
export const COLLIDER_PREFIX = 'COL_';
/** Smallest grab collider, a 1.2 cm radius, so tiny parts stay selectable (INTERACTION_SPEC §7.2). */
export const MIN_GRAB_RADIUS_M = 0.012;
/**
 * A carrier's `COL_Grip` (the sphere over a unit's mass, INTRICATE_ASSEMBLY_DESIGN §5.3) answers to a pointer before any other collider under the
 * cursor, nearer or not: `pointerEventsOrder` of @pmndrs/pointer-events sorts higher numbers first, ahead of distance. So pinching where a seated gear
 * and the carrier's grip overlap takes the carrier. Every other collider has the default order 0.
 */
export const GRIP_POINTER_ORDER = 1;

export interface SocketDef {
  /** Node name without the `SOCKET_` prefix. */
  id: string;
  node: Object3D;
  /** Accepted part ids or families. */
  accepts: string[];
  /** `gf.orient === 'axis'`: only the mating +Z is fixed on snap, the roll stays as the player left it. Default is the exact socket orientation. */
  axisOnly: boolean;
  /** `gf.captureRadius` and `gf.captureRadiusEasy`, metres: this socket takes a held part from further than the global snap radius. 0 when the socket has none. */
  captureRadius: number;
  captureRadiusEasy: number;
}

export interface ColliderDef {
  /** Node name without the `COL_` prefix. */
  id: string;
  node: Object3D;
  shape: 'box' | 'sphere';
  /** What the collider is for, for example `grab`. */
  purpose: string;
}

export interface InteractionNodes {
  sockets: SocketDef[];
  colliders: ColliderDef[];
  /** Nodes that carry the prefix but a malformed or mismatched `gf`. They are skipped, never half-read. */
  warnings: string[];
}

export type NodeData =
  | { type: 'socket'; accepts: string[]; axisOnly: boolean; captureRadius: number; captureRadiusEasy: number }
  | { type: 'collider'; shape: 'box' | 'sphere'; purpose: string };

const MAX_ACCEPTS = 64;
const MAX_TEXT = 64;
/** Widest capture radius a socket may ask for, metres: a mis-typed radius must not make a socket take parts from across the room. */
export const MAX_CAPTURE_RADIUS_M = 0.25;

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT;

/** Validates `userData.gf` of one node. Returns the data, or a message saying what is wrong. */
export function parseNodeData(raw: unknown): { data: NodeData } | { error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'userData.gf is missing or not an object' };
  const gf = raw as Record<string, unknown>;
  if (gf.type === 'socket') {
    const accepts = gf.accepts;
    if (!Array.isArray(accepts) || accepts.length === 0 || accepts.length > MAX_ACCEPTS || !accepts.every(isText)) {
      return { error: `socket "accepts" must be a list of 1 to ${MAX_ACCEPTS} non-empty part ids or families` };
    }
    const radius = (key: 'captureRadius' | 'captureRadiusEasy'): number | null => {
      const v = gf[key];
      if (v === undefined) return 0;
      return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_CAPTURE_RADIUS_M ? v : null;
    };
    const captureRadius = radius('captureRadius');
    const captureRadiusEasy = radius('captureRadiusEasy');
    if (captureRadius === null || captureRadiusEasy === null) return { error: `socket capture radii must be numbers above 0 and up to ${MAX_CAPTURE_RADIUS_M} m` };
    return { data: { type: 'socket', accepts: [...accepts], axisOnly: gf.orient === 'axis', captureRadius, captureRadiusEasy } };
  }
  if (gf.type === 'collider') {
    if (gf.shape !== 'box' && gf.shape !== 'sphere') return { error: 'collider "shape" must be "box" or "sphere"' };
    if (!isText(gf.purpose)) return { error: 'collider "purpose" must be a non-empty string' };
    return { data: { type: 'collider', shape: gf.shape, purpose: gf.purpose } };
  }
  return { error: `unknown gf.type "${String(gf.type)}"` };
}

/** Finds every `SOCKET_` and `COL_` node under `root`. A node whose name and `gf.type` disagree is reported and skipped. */
export function readInteractionNodes(root: Object3D): InteractionNodes {
  const out: InteractionNodes = { sockets: [], colliders: [], warnings: [] };
  root.traverse((node) => {
    const isSocket = node.name.startsWith(SOCKET_PREFIX);
    const isCollider = node.name.startsWith(COLLIDER_PREFIX);
    if (!isSocket && !isCollider) return;
    const parsed = parseNodeData(node.userData.gf);
    if ('error' in parsed) {
      out.warnings.push(`${node.name}: ${parsed.error}`);
      return;
    }
    const { data } = parsed;
    if (isSocket && data.type === 'socket') {
      out.sockets.push({
        id: node.name.slice(SOCKET_PREFIX.length),
        node,
        accepts: data.accepts,
        axisOnly: data.axisOnly,
        captureRadius: data.captureRadius,
        captureRadiusEasy: data.captureRadiusEasy,
      });
    } else if (isCollider && data.type === 'collider') {
      out.colliders.push({ id: node.name.slice(COLLIDER_PREFIX.length), node, shape: data.shape, purpose: data.purpose });
    } else {
      out.warnings.push(`${node.name}: name says ${isSocket ? 'socket' : 'collider'} but gf.type is "${data.type}"`);
    }
  });
  return out;
}

const _scale = new Vector3();

/**
 * Extra scale that lifts a collider whose world half-extents fall below `min`, per axis for a box and uniformly for a
 * sphere (INTERACTION_SPEC §7.2: enlarge the invisible collider, never the visible mesh). 1 where nothing is needed.
 * `world` holds the collider node's world scale, which carries its half-extents in metres.
 */
export function colliderBoost(world: Vector3, shape: 'box' | 'sphere', min: number, out: Vector3): Vector3 {
  const x = Math.max(Math.abs(world.x), 1e-6);
  const y = Math.max(Math.abs(world.y), 1e-6);
  const z = Math.max(Math.abs(world.z), 1e-6);
  if (shape === 'sphere') return out.setScalar(Math.max(1, min / Math.max(x, y, z)));
  return out.set(Math.max(1, min / x), Math.max(1, min / y), Math.max(1, min / z));
}

// Shared by every proxy: the empty's own scale carries the half-extents, so one unit shape spanning -1..+1 fits all.
let unitBox: BoxGeometry | undefined;
let unitSphere: SphereGeometry | undefined;
let hiddenMaterial: MeshBasicMaterial | undefined;

function hidden(): MeshBasicMaterial {
  if (!hiddenMaterial) {
    hiddenMaterial = new MeshBasicMaterial();
    // Never `visible = false` on the node: IWSDK ignores an object whose ancestor is hidden (BLENDER_PRODUCTION_GUIDELINES §9).
    // A material that is not visible is skipped by the renderer but still answers to pointer rays.
    hiddenMaterial.visible = false;
  }
  return hiddenMaterial;
}

interface ProxyMark {
  purpose: string;
}

function lift(proxy: Mesh, shape: 'box' | 'sphere', purpose: string): void {
  proxy.scale.setScalar(1);
  if (purpose !== 'grab') return;
  const node = proxy.parent;
  if (!node) return;
  node.updateWorldMatrix(true, false);
  node.getWorldScale(_scale);
  colliderBoost(_scale, shape, MIN_GRAB_RADIUS_M, proxy.scale);
}

/**
 * Gives each collider empty an invisible mesh child so IWSDK's pointer rays can hit it. Grab colliders are lifted to
 * at least 1.2 cm (measured in the world, so a scaled town does not shrink them). Returns the proxies it added.
 */
export function attachColliderProxies(colliders: readonly ColliderDef[]): Mesh[] {
  unitBox ??= new BoxGeometry(2, 2, 2);
  unitSphere ??= new SphereGeometry(1, 12, 8);
  const proxies: Mesh[] = [];
  for (const def of colliders) {
    const proxy = new Mesh(def.shape === 'box' ? unitBox : unitSphere, hidden());
    proxy.name = `${def.node.name}_proxy`;
    proxy.userData.gfProxy = { purpose: def.purpose, shape: def.shape } satisfies ProxyMark & { shape: string };
    if (def.purpose === 'grip') proxy.pointerEventsOrder = GRIP_POINTER_ORDER;
    def.node.add(proxy);
    lift(proxy, def.shape, def.purpose);
    proxies.push(proxy);
  }
  return proxies;
}

/**
 * An invisible sphere under `parent` that a pointer ray can hit, `radiusM` real metres across whatever scale `parent` has (the tap-to-fasten ring,
 * seat-now.ts). The caller removes it with `removeFromParent()`; geometry and material are shared.
 */
export function createHitProxy(parent: Object3D, radiusM: number, name: string): Mesh {
  unitSphere ??= new SphereGeometry(1, 12, 8);
  const proxy = new Mesh(unitSphere, hidden());
  proxy.name = name;
  parent.add(proxy);
  parent.updateWorldMatrix(true, false);
  parent.getWorldScale(_scale);
  proxy.scale.setScalar(radiusM / Math.max(Math.abs(_scale.x), Math.abs(_scale.y), Math.abs(_scale.z), 1e-6));
  return proxy;
}

/** Recomputes the minimum size of every grab proxy under `root`. Call it after the root's scale changes, for example when a machine takes the town's scale. */
export function refreshColliderFloor(root: Object3D): void {
  root.traverse((node) => {
    const mark = node.userData.gfProxy as (ProxyMark & { shape: 'box' | 'sphere' }) | undefined;
    if (mark && (node as Mesh).isMesh) lift(node as Mesh, mark.shape, mark.purpose);
  });
}

/** Removes the proxies `attachColliderProxies` added. Their geometry and material are shared, so nothing is disposed. */
export function detachColliderProxies(proxies: readonly Mesh[]): void {
  for (const proxy of proxies) proxy.removeFromParent();
}
