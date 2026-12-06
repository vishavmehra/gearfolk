// Request and response types shared by the client and the server (contract C-API). Types only: no runtime code, no DOM.
// The server routes (`/api/*`) and the client fetch wrappers both import from here, so a field is never described twice.
// Frozen for P0: add optional fields if you must, never rename or remove one without telling the integrator.

import type { MachineId, RepairSymptom } from './game/content';

/** A UTC calendar day, `YYYY-MM-DD`. */
export type DayKey = string;

/** The four optional guilds, named after the palette (P1.4). Joining is never required. */
export type Guild = 'brass' | 'walnut' | 'teal' | 'lamplight';

/** Why a build was refused: a socket that is not unlocked, a part not in the tray, an over-quantity, or a machine that does not run. */
export type BuildRejection = 'socket' | 'part' | 'quantity' | 'not_running';

// ---- What the player did (contract C-CMD, defined here because the finish request carries it) -----------------------------

/** One player action. `t` is the milliseconds since the race began on the client; the server never trusts it for timing. */
export type Command = { t: number } & (
  | { kind: 'pull'; partId: string; socket: string } // took a seated part off a socket
  | { kind: 'seat'; partId: string; socket: string } // seated a part on a socket
  | { kind: 'wind'; units: number } // wound the key by this many units
  | { kind: 'run' } // pressed the Run plaque
  | { kind: 'xray'; on: boolean } // switched the X-ray lens
  | { kind: 'helper' } // asked the Helper for a hint
);

// ---- Today's challenge ---------------------------------------------------------------------------------------------------

/** One tray entry: a part the player may seat, and how many of it the tray holds. */
export interface TrayEntry {
  /** Catalogue part id, e.g. `gear_spur_24_m1_brass`. */
  partId: string;
  /** How many of this part the tray holds. */
  quantity: number;
}

/** Today's repair, identical for every player. The answer is not in it: the client works the fault out from the symptom. */
export interface Challenge {
  /** The UTC day this challenge belongs to. */
  day: DayKey;
  /** Days since the season began, starting at 1. */
  seasonDay: number;
  /** The machine to repair. */
  machine: MachineId;
  /** The townsperson's letter that introduces the fault (authored text, never user input). */
  letter: { sender: string; message: string };
  /** The socket that holds the faulty part when the race begins. */
  faultySocket: string;
  /** The part id that sits in `faultySocket` when the race begins. */
  faultyPartId: string;
  /** The sockets the player may change (the reachable repair sockets); the finish payload may name only these. */
  unlocked: string[];
  /** The tray: the working fix, in-band alternatives and decoys, shuffled by the seed. */
  tray: TrayEntry[];
  /** What the player sees while the fault is present. */
  symptom: RepairSymptom;
}

// ---- Score and board -----------------------------------------------------------------------------------------------------

/** One line of a leaderboard. */
export interface BoardRow {
  /** 1 for the top score. */
  rank: number;
  /** Reddit username, as stored for display. */
  name: string;
  /** Total points. */
  total: number;
  /** Elapsed milliseconds, measured by the server. */
  ms: number;
  /** The player's guild, when they joined one. */
  guild?: Guild;
}

/** The live line shown on the splash and the board. */
export interface Live {
  /** How many players have finished a ranked run today. */
  racers: number;
  /** The fastest ranked finish today, in milliseconds, or null when nobody has finished. */
  bestMs: number | null;
  /** The guild leading today, once guilds exist. */
  leadingGuild?: Guild;
}

/** The result of one run. At P0 the maximum is 800: fix 300, speed 250, precision 150, thrift 100. */
export interface ScoreCard {
  /** 0 unless the build runs; 300 when it does. */
  fix: number;
  /** 250 at 45 s or less, falling to 0 at 600 s. */
  speed: number;
  /** Up to 150: how close the driven speed is to the target. */
  precision: number;
  /** Up to 100: fewer swaps, test runs and no Helper keep it high. */
  thrift: number;
  /** The sum of every part that applies. */
  total: number;
  /** Elapsed milliseconds (server-measured when ranked). */
  ms: number;
  /** True only for the first accepted run of the post's day, when that day is today (UTC). */
  ranked: boolean;
  /** True for any run that is not ranked: a replay of the day, a past day, or a logged-out player. */
  practice: boolean;
  /** The place on today's board, ranked runs only. */
  rank?: number;
  /** 0-100, how rare the build is (P1.1). */
  originality?: number;
  /** Bonus points for decor flourishes (P1.2). */
  flourish?: number;
  /** Bonus points from the crowd's ribbons (P1.3). */
  ribbons?: number;
}

// ---- Endpoints -----------------------------------------------------------------------------------------------------------

/** The player's own standing, or null in the response when logged out. */
export interface UserState {
  /** Reddit username. */
  name: string;
  /** True once the player has a ranked run for today. */
  rankedDone: boolean;
  /** Consecutive days with a ranked run, ending today or yesterday. */
  streak: number;
  /** The best total the player has had. */
  best: number;
  /** True when the player opted in to a score flair. */
  flairOn: boolean;
  /** The player's guild, when they joined one. */
  guild?: Guild;
}

/** GET /api/init: everything the first paint needs. */
export interface InitResponse {
  /** The current UTC day. */
  today: DayKey;
  /** The day this post is pinned to (`postData.day`); it can be earlier than `today`. */
  postDay: DayKey;
  /** Which kind of post this is. */
  postKind: 'race' | 'gazette';
  /** The challenge for `postDay`. */
  challenge: Challenge;
  /** The viewer, or null when logged out (a logged-out player may only practise). */
  user: UserState | null;
  /** The live line for `postDay`. */
  live: Live;
  /** The top of the board for `postDay`. */
  board: BoardRow[];
}

/** POST /api/race/start (no body): stamps the server start time; repeating it keeps the first stamp. */
export interface StartResponse {
  /** True when this run can be ranked (logged in, `postDay` is today, no earlier ranked run). */
  ranked: boolean;
  /** The server's start stamp in epoch milliseconds, when one was written. */
  startedAt?: number;
}

/** POST /api/race/finish (body at most 16 KB): the finished build and the counters, which the server clamps. */
export interface FinishRequest {
  /** The day the player raced; must match the post's day. */
  day: DayKey;
  /** The final build: socket id to part id, unlocked sockets only. */
  build: Record<string, string>;
  /** How many times a part was swapped on an unlocked socket. */
  swaps: number;
  /** How many test runs were made. */
  runs: number;
  /** True when the Helper was used. */
  helper: boolean;
  /** The recorded actions, kept for replay and ribbons (P1.12). */
  actions?: Command[];
  /** Decor choices: slot id to decor id (P1.2). */
  decor?: Record<string, string>;
  /**
   * The client's own measure of the run, in milliseconds. The server uses it only to time a practice or logged-out run, clamped to
   * 1 s to 1 h; a ranked run is timed from the server's two stamps and ignores it.
   */
  clientMs?: number;
}

/** POST /api/race/finish. */
export interface FinishResponse {
  /** This run's score card. */
  card: ScoreCard;
  /** The top of the board after this run. */
  board: BoardRow[];
  /** The live line after this run. */
  live: Live;
}

/** GET /api/board?day=YYYY-MM-DD (day defaults to today). */
export interface BoardResponse {
  /** The day this board is for. */
  day: DayKey;
  /** The top rows, best first. */
  board: BoardRow[];
  /** The live line for that day. */
  live: Live;
  /** The viewer's own row, when they are logged in and have a ranked run that day (a player outside the top rows still sees their place). */
  me?: BoardRow;
}

/** POST /api/share (no body): replies to the day's sticky comment as the player, once per day. A second share answers 409. */
export interface ShareResponse {
  /** Always true; failure is an HTTP error with an `ErrorResponse` body. */
  ok: true;
}

/** POST /api/flair: turns the score flair on or off. */
export interface FlairRequest {
  /** True to opt in to the flair (it replaces the player's own flair in this subreddit). */
  on: boolean;
}

/** POST /api/flair. */
export interface FlairResponse {
  /** The stored opt-in state after the call. */
  on: boolean;
  /** The flair text that was or would be written, for the preview line. */
  preview: string;
}

/** One name on the Gazette with the figure that put it there. */
export interface GazetteHonour {
  /** Reddit username. */
  name: string;
  /** The figure shown beside the name: points, milliseconds or a streak length. */
  value: number;
}

/** The Gazette: the day's results, written at rollover. Plain data; the post's markdown fallback is built from it. */
export interface GazetteData {
  /** The day the Gazette reports on (yesterday, when it is posted). */
  day: DayKey;
  /** The machine that was repaired that day. */
  machine: MachineId;
  /** How many players finished a ranked run. */
  racers: number;
  /** The top three by total. */
  podium: BoardRow[];
  /** The fastest ranked hands. */
  fastestHands: GazetteHonour | null;
  /** The truest tick: the highest precision score. */
  truestTick: GazetteHonour | null;
  /** The longest running streaks, longest first. */
  streaks: GazetteHonour[];
  /** A line teasing the town's next awakening. */
  townTeaser: string;
  /** The rarest build and who found it (P1.1). */
  rareBuild?: GazetteHonour;
  /** How the subreddit solved it: part id to share of players, 0 to 1 (P1.13). */
  solutions?: { partId: string; share: number }[];
  /** Guild standings for the day (P1.4). */
  guilds?: { guild: Guild; score: number }[];
}

/** GET /api/gazette?day=YYYY-MM-DD. */
export interface GazetteResponse {
  /** The Gazette for that day, or null when it has not been written yet. */
  gazette: GazetteData | null;
}

/** GET /api/replay?day=YYYY-MM-DD (P1.12): the actions of a finisher, for the gallery. */
export interface ReplayResponse {
  /** The day replayed. */
  day: DayKey;
  /** The finisher's name. */
  name: string;
  /** Their recorded actions, in order. */
  actions: Command[];
}

/** POST /api/guild (P1.4). */
export interface GuildRequest {
  /** The guild to join, or null to leave. */
  guild: Guild | null;
}

/** POST /api/guild. */
export interface GuildResponse {
  /** The stored guild after the call. */
  guild: Guild | null;
}

/** GET /api/stats (P1.10): the player's season so far. */
export interface StatsResponse {
  /** Season number. */
  season: number;
  /** Ranked days this season. */
  daysRaced: number;
  /** Season total points. */
  seasonTotal: number;
  /** Best total this season. */
  best: number;
  /** Longest streak this season. */
  longestStreak: number;
  /** One flag per day of the last 14, oldest first: true when the player raced that day. */
  last14: boolean[];
}

/** The body of every non-2xx answer. */
export interface ErrorResponse {
  /** A short human-readable message. */
  error: string;
  /** Why a finish was refused, on 422. */
  reason?: BuildRejection;
}

// ---- Realtime and post data ----------------------------------------------------------------------------------------------

/** Realtime channel name for a day: `race_YYYY_MM_DD`. Only letters, digits and underscores (`connectRealtime` throws on anything else); build it with `raceChannel` in `shared/channel.ts`. */
export type RaceChannel = `race_${string}`;

/** The message sent on the day's channel after a finish, at most once a second and under 2 KB. */
export interface FinishMessage {
  /** Message discriminator. */
  type: 'finish';
  /** The new live line. */
  live: Live;
  /** The top 10 of the board. */
  top: BoardRow[];
}

/** The `postData` of every post the app creates (2 KB limit). */
export type PostData =
  { kind: 'race'; day: DayKey } | { kind: 'gazette'; day: DayKey };

// ---- The endpoint table, for typed fetch wrappers -----------------------------------------------------------------------

/** Every client endpoint: `'METHOD /path'` to its request body or query, and its response body. `void` means none. */
export interface ApiEndpoints {
  'GET /api/init': { req: void; res: InitResponse };
  'POST /api/race/start': { req: void; res: StartResponse };
  'POST /api/race/finish': { req: FinishRequest; res: FinishResponse };
  'GET /api/board': { req: { day?: DayKey }; res: BoardResponse };
  'POST /api/share': { req: void; res: ShareResponse };
  'POST /api/flair': { req: FlairRequest; res: FlairResponse };
  'GET /api/gazette': { req: { day?: DayKey }; res: GazetteResponse };
  'GET /api/replay': { req: { day: DayKey }; res: ReplayResponse };
  'POST /api/guild': { req: GuildRequest; res: GuildResponse };
  'GET /api/stats': { req: void; res: StatsResponse };
}
