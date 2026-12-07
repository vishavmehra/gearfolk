// What a pointer landing on the bench means. Pure data in, a decision out: `pick.ts` makes the hits from the scene, `controller.ts` carries the decision out.

import type { Command, CommandBody } from './commands';

/**
 * What is under the pointer, nearest first or not (the resolver sorts). `distPx` is the distance from the pointer to the thing's tap target (0 inside it).
 * Of the things the pointer is inside (distance 0), the winner is the one the pointer is actually on (`rayM`: how far along the pointer's ray its mesh is, so
 * the nearest to the camera of those the ray meets), then the one whose box has its middle nearest the pointer (`centrePx`).
 */
export type Hit =
  | { kind: 'plaque'; name: string; distPx: number; centrePx?: number; rayM?: number }
  /** The seated winding key: a drag circles it, a tap winds one unit. */
  | { kind: 'key'; partId: string; socket: string; distPx: number; centrePx?: number; rayM?: number; ref?: number }
  /** A part: `socket` is the socket it is seated in, or null while it lies in the tray. `ref` tells apart two parts with one id (an entity index). */
  | { kind: 'part'; partId: string; socket: string | null; distPx: number; centrePx?: number; rayM?: number; ref?: number }
  /** `fits`: the chosen part can go in this socket right now (the controller fills it in; unknown when absent). Machines are small on a phone, so their sockets overlap and this is what tells them apart. */
  | { kind: 'socket'; socket: string; distPx: number; centrePx?: number; rayM?: number; fits?: boolean };

/** What a tap does. `press` clicks the plaque by name; the rest are the bench's own actions. */
export type Action =
  | { type: 'press'; name: string }
  | { type: 'pull'; partId: string; socket: string }
  | { type: 'seat'; partId: string; socket: string }
  | { type: 'wind'; units: number }
  | { type: 'select'; partId: string; ref?: number }
  | { type: 'clear' };

/**
 * The bench's scroll (the checklist) is a plaque that lies flat on the paper at the machine's side, under the winding key's reach: it opens only from a tap on bare paper
 * (nothing else is under the pointer), and a press that starts on it may still become a drag of the key or a part.
 */
const SCROLL = 'UI_Checklist';
const isScroll = (h: Hit): boolean => h.kind === 'plaque' && h.name === SCROLL;

/** When a part is chosen the sockets are what it is looking for, so they beat a part this much nearer; one that takes the part counts double, which sorts out sockets that overlap. */
const SOCKET_BIAS_PX = 8;

/**
 * Resolves a tap. `selected` is the tray part the player has chosen, or null.
 * 1. A plaque wins whatever is behind it (it floats over the bench).
 * 2. Otherwise the nearest of part, key and socket: a tray part is chosen (tapping the chosen one lets go of it), a seated part is pulled,
 *    the key winds one unit, and a socket takes the chosen part. A socket does nothing when no part is chosen.
 * 3. Nothing under the pointer lets go of the chosen part.
 */
export function resolvePointer(hits: readonly Hit[], selected: string | null): Action {
  const plaque = nearest(
    hits.filter((h): h is Extract<Hit, { kind: 'plaque' }> => h.kind === 'plaque' && !isScroll(h)),
    () => 0,
  );
  if (plaque) return { type: 'press', name: plaque.name };

  const candidates = hits.filter((h) => h.kind !== 'plaque' && (h.kind !== 'socket' || selected !== null));
  const best = nearest(candidates, (h) => (h.kind === 'socket' && selected !== null ? (h.fits === true ? -2 * SOCKET_BIAS_PX : -SOCKET_BIAS_PX) : 0));
  if (!best) return hits.some((h) => isScroll(h) && h.distPx === 0) ? { type: 'press', name: SCROLL } : { type: 'clear' };
  switch (best.kind) {
    case 'key':
      return { type: 'wind', units: 1 };
    case 'part':
      if (best.socket !== null) return { type: 'pull', partId: best.partId, socket: best.socket };
      return best.partId === selected ? { type: 'clear' } : { type: 'select', partId: best.partId, ref: best.ref };
    case 'socket':
      return selected !== null ? { type: 'seat', partId: selected, socket: best.socket } : { type: 'clear' };
    default:
      return { type: 'clear' };
  }
}

/**
 * The lowest `distPx + bias`. On a tie: the thing the pointer is on (its mesh meets the ray; the nearest to the camera), then the one whose middle is nearer the
 * pointer, then the earlier hit (`pick.ts` lists the hits nearest the camera first).
 */
function nearest<T extends Hit>(hits: readonly T[], bias: (h: T) => number): T | undefined {
  let best: T | undefined;
  let bestScore = Infinity;
  let bestRay = Infinity;
  let bestCentre = Infinity;
  for (const h of hits) {
    const score = h.distPx + bias(h);
    const ray = h.rayM ?? Infinity;
    const centre = h.centrePx ?? Infinity;
    if (score < bestScore || (score === bestScore && (ray < bestRay || (ray === bestRay && centre < bestCentre)))) {
      best = h;
      bestScore = score;
      bestRay = ray;
      bestCentre = centre;
    }
  }
  return best;
}

/** What the pointer went down on, for a press that may become a drag. */
export type DownTarget = { type: 'key'; partId: string; socket: string; ref?: number } | { type: 'part'; partId: string; socket: string | null; ref?: number } | null;

/** The part or key a press that turns into a drag takes: the nearest part, a plaque or a socket alone takes nothing. */
export function resolveDown(hits: readonly Hit[]): DownTarget {
  if (hits.some((h) => h.kind === 'plaque' && h.distPx === 0 && !isScroll(h))) return null;
  const best = nearest(
    hits.filter((h): h is Extract<Hit, { kind: 'part' | 'key' }> => h.kind === 'part' || h.kind === 'key'),
    () => 0,
  );
  if (!best) return null;
  return best.kind === 'key' ? { type: 'key', partId: best.partId, socket: best.socket, ref: best.ref } : { type: 'part', partId: best.partId, socket: best.socket, ref: best.ref };
}

/** The player action a plaque tap stands for, when it is one the race counts (the others are clicks only). `lensOn` is the lens right now. */
export function plaqueCommand(name: string, lensOn: boolean): CommandBody | null {
  switch (name) {
    case 'UI_Run':
      return { kind: 'run' };
    case 'UI_Lens':
      return { kind: 'xray', on: !lensOn };
    case 'UI_Helper':
      return { kind: 'helper' };
    default:
      return null;
  }
}

/** The command an action stands for, or null when it is not one the race records (a plaque click is handled by `plaqueCommand`). */
export function commandOf(action: Action): CommandBody | null {
  switch (action.type) {
    case 'pull':
      return { kind: 'pull', partId: action.partId, socket: action.socket };
    case 'seat':
      return { kind: 'seat', partId: action.partId, socket: action.socket };
    case 'wind':
      return { kind: 'wind', units: action.units };
    default:
      return null;
  }
}

export type { Command };
