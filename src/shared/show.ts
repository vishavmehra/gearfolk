// Opening night: the show every open Gearfolk post plays on a season's last day. The types of what the server stores and sends, the timeline of the
// show and the clock maths a page needs to start it on time. Pure: no DOM, no clock; callers pass `now` in.

/** The one installation-wide realtime channel the start message travels on (letters, digits and underscores only: `connectRealtime` throws otherwise). */
export const SHOW_CHANNEL = 'gearfolk_show';
/** From the moment the server sends the message to the curtain going up on the first scene. */
export const SHOW_LEAD_MS = 15_000;
/** Seats in the audience: the season's top players. */
export const SHOW_SEATS = 8;
/** How long the server keeps a show (two days, in seconds). */
export const SHOW_TTL_S = 172_800;
/** The show's length from `startAt`. */
export const SHOW_MS = 40_000;

/** One player in the audience. `snoovatarUrl` is absent when Reddit has none to give; the page then paints the monogram. */
export interface ShowGuest {
  name: string;
  snoovatarUrl?: string;
}

/** `show:{S}` in Redis and `GET /api/show`: what the page needs to play the show. */
export interface Show {
  /** The season that is closing. */
  season: number;
  /** The town's name for the plaque. */
  town: string;
  /** Server time (epoch ms) at which the show begins. */
  startAt: number;
  /** The season's top players, best first, at most `SHOW_SEATS`. */
  top: ShowGuest[];
}

/** `GET /api/show`: the current show, or null, and the server's clock so a page can correct for its own. */
export interface ShowResponse {
  show: Show | null;
  /** Server time (epoch ms) when the answer was made. */
  now: number;
}

/** The one realtime message: the show and the server's clock when it was sent. */
export interface ShowMessage {
  type: 'show';
  show: Show;
  now: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A `Show` from untrusted JSON (the channel and the endpoint are both untrusted), or null. Over-long text is refused, extra seats are dropped. */
export function asShow(value: unknown): Show | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<Show>;
  if (!isNum(v.season) || v.season < 1 || !Number.isInteger(v.season)) return null;
  if (typeof v.town !== 'string' || v.town.trim() === '' || v.town.length > 40) return null;
  if (!isNum(v.startAt) || !Array.isArray(v.top)) return null;
  const top: ShowGuest[] = [];
  for (const g of v.top.slice(0, SHOW_SEATS) as unknown[]) {
    const guest = g as Partial<ShowGuest> | null;
    if (typeof guest?.name !== 'string' || guest.name.length > 64) return null;
    top.push({ name: guest.name, ...(typeof guest.snoovatarUrl === 'string' && guest.snoovatarUrl.length <= 512 ? { snoovatarUrl: guest.snoovatarUrl } : {}) });
  }
  return { season: v.season, town: v.town, startAt: v.startAt, top };
}

/** The show and the server clock of a realtime message, or null for anything else. */
export function showFromMessage(msg: unknown): { show: Show; now: number } | null {
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Partial<ShowMessage>;
  if (m.type !== 'show' || !isNum(m.now)) return null;
  const show = asShow(m.show);
  return show ? { show, now: m.now } : null;
}

/** The server clock minus the page's clock, in ms: add it to `Date.now()` to read server time. `sentAt` and `receivedAt` bracket the request, so the answer is placed mid-flight. */
export const clockOffset = (serverNow: number, sentAt: number, receivedAt: number): number => serverNow - (sentAt + receivedAt) / 2;

// ---- The timeline -------------------------------------------------------------------------------------------------------

/** The scenes of the show, in order. */
export type ShowPhase = 'curtain' | 'house' | 'rise' | 'bows' | 'fall' | 'card';

/** When each scene begins, in ms after `startAt`: the closed curtain and the warming footlights; the audience files in; the fanfare and the curtain rises on the town; the bows; the curtain falls; the closing card. */
export const SHOW_TIMELINE: readonly { phase: ShowPhase; at: number }[] = [
  { phase: 'curtain', at: 0 },
  { phase: 'house', at: 4_000 },
  { phase: 'rise', at: 15_000 },
  { phase: 'bows', at: 24_000 },
  { phase: 'fall', at: 32_000 },
  { phase: 'card', at: 35_000 },
];

export interface ShowClock {
  /** The scene now playing, or `waiting` before `startAt` and `over` once `SHOW_MS` has passed. */
  phase: ShowPhase | 'waiting' | 'over';
  /** Milliseconds until the next change of scene (or the end), or until the start when waiting; 0 when over. */
  next: number;
}

/** Where the show stands at server time `now`. */
export function showClock(show: Pick<Show, 'startAt'>, now: number): ShowClock {
  const t = now - show.startAt;
  if (t < 0) return { phase: 'waiting', next: -t };
  if (t >= SHOW_MS) return { phase: 'over', next: 0 };
  let i = 0;
  while (i + 1 < SHOW_TIMELINE.length && SHOW_TIMELINE[i + 1]!.at <= t) i++;
  const upcoming = SHOW_TIMELINE[i + 1]?.at ?? SHOW_MS;
  return { phase: SHOW_TIMELINE[i]!.phase, next: upcoming - t };
}
