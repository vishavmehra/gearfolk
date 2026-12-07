// Request and response types shared by the client and the server (contract C-API). Types only: no runtime code, no DOM.
// The server routes (`/api/*`) and the client fetch wrappers both import from here, so a field is never described twice.
// Frozen for P0: add optional fields if you must, never rename or remove one without telling the integrator.

import type { MachineId, RepairSymptom } from './game/content';
import type { CabinetBadgeId, CabinetEarned } from './badges';
import type { BadgeId } from './lists';
import type { TownId } from './content/towns';
import type { EncoreBoardResponse, EncoreStageRequest, EncoreStageResponse, EncoreStartResponse } from './encore-api';
import type { ShowResponse } from './show';
import type { ConditionId } from './race/conditions';
import type { SharpEyeRequest, SharpEyeResponse, SharpEyeResult } from './sharp-eye';
import type { GreatClock } from './great-clock';

/** A UTC calendar day, `YYYY-MM-DD`. */
export type DayKey = string;

/** The four optional guilds, named after the palette (P1.4). Joining is never required. */
export type Guild = 'brass' | 'walnut' | 'teal' | 'lamplight';

/** How a tray part relates to the fix (P1.1): the intended part (`exact`), an in-band alternative that also runs well (`near`), or anything else (`wrong`). */
export type PartClass = 'exact' | 'near' | 'wrong';

/** The medal a finish earns against the day's par time: Gold at or under par, Silver within 1.5 times par, Bronze for any finish (`shared/race/medals.ts`). */
export type Medal = 'gold' | 'silver' | 'bronze';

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
  /** Set on a Sunday Grand Build (P2): the whole machine is built from the tray in this many stages; `faultySocket` and `faultyPartId` are then not read. */
  grand?: { stages: number };
  /** The day's workshop condition (`shared/race/conditions.ts`), or none: a Grand Build never has one, every repair day does (Monday's is the gentle Fair weather). Derived by the day, so a client cannot pick it. */
  condition?: ConditionId;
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
  /** Style points for decor flourishes, 0-50 (P1.2); the "style" row of the card. Counted in `total` from the finish. */
  flourish?: number;
  /** Bonus points from the crowd's ribbons (P1.3), 0-50. Added to `total` at the day's close. */
  ribbons?: number;
  /** Points from the day's workshop condition, counted in `total` from the finish (`conditionBonus`); absent when the day had none. */
  workshop?: number;
  /** Whether the part on the repaired socket is the intended fix or an in-band alternative; absent when the build does not run (P1.1). */
  fixClass?: Exclude<PartClass, 'wrong'>;
  /** True when the build is among the day's rarest (P1.1). Provisional at finish (from the fingerprints counted so far), final after close. */
  rareBuild?: boolean;
  /** The day's par time in milliseconds (`parFor`), the same for every player; with `ms` it makes `medal`. */
  par?: number;
  /** Gold, Silver or Bronze for this run's `ms` against `par`. Practice runs earn one too; only ranked runs score and reach the board. */
  medal?: Medal;
  /** The Clean Repair bonus (points, already in `total`): present only when the run used no X-ray, no Helper and made one Run. Its presence is the Clean Repair seal. */
  clean?: number;
  /** Sharp Eye (round 4): the player's call on which part was at fault, with its bonus (already in `total`). Only for a ranked finisher who guessed. */
  sharpEye?: SharpEyeResult;
  /** The Great Clock after this ranked finish wound it (lane GC). Not stored with the run: the server attaches the week's current state when it answers. */
  greatClock?: GreatClock;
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
  /** Today's one-day category badge, when the player won one at the last rollover and opted in to the flair (P1.6). */
  badge?: BadgeId;
  /** True when the player's guild won last week's cup and the crown shows in the flair (P1.5). */
  crowned?: boolean;
  /** True when the player asked for a push reminder when the next race is up (P2). */
  remind?: boolean;
  /** True when Reddit refused push reminders for this app: the toggle stays hidden (P2). */
  remindUnavailable?: boolean;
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
  /** Guild standings for `postDay`, best first, for the live line and the picker (P1.4). */
  guilds?: GuildStanding[];
  /** The mod-set values the client may show (P2). */
  settings?: ModSettings;
  /** True when `postDay` is a Saboteur Saturday whose challenge is the community's chosen design (P2). */
  isSaboteurDay?: boolean;
  /** The designer's name on a Saboteur Saturday, for the credit line (P2). */
  saboteurCredit?: string;
  /** True when `postDay` is a Sunday Grand Build (P2); the challenge then carries `grand`. */
  isGrandBuildDay?: boolean;
  /** True on a moderator's Grand Build preview post: practice only, no board, streak, badge, league or Great Clock write. The splash and the HUD say "Preview". */
  preview?: boolean;
  /** The town at a glance, for the "See Tockton" button and the wake ripple (P1.8). */
  town?: TownResponse;
  /** This week's Great Clock: the turns every ranked finish has wound, its goals and the milestone reached (lane GC). */
  greatClock?: GreatClock;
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
  /**
   * How many times the X-ray lens was switched on. Optional: a request that leaves it out cannot earn the Clean Repair bonus (no report, no bonus). With `runs` (a Clean
   * Repair is one Run, the true one) and `helper` it decides the bonus; the server checks them against `actions` when those survive, and caps the bonus (`CLEAN_BONUS`).
   */
  xrays?: number;
  /** The recorded actions, kept for replay and ribbons (P1.12). The server keeps them only while their JSON is at most `REPLAY_MAX_BYTES` (4 KB) and drops them otherwise. */
  actions?: Command[];
  /** Decor choices: a flourish anchor id (`flourishAnchors(machine)`) to a decor id (`DECOR_ITEMS`); other ids are refused (P1.2). */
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
  /** The Tinkerer's cabinet badges this finish earned for the first time (ranked runs only); absent when there are none. */
  newBadges?: CabinetBadgeId[];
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

/** One guild's line in a standings table (P1.4). */
export interface GuildStanding {
  /** The guild. */
  guild: Guild;
  /** The day's guild score: the average of its top 10 totals plus a participation bonus. */
  score: number;
  /** How many of its members finished a ranked run that day. */
  members?: number;
  /** 1 for the leading guild. */
  rank?: number;
}

/** The weekly Guild Cup (P1.5). */
export interface GuildCup {
  /** The ISO week the table is for, `YYYY-Www`. */
  week: string;
  /** The weekly totals, best first. */
  standings: { guild: Guild; total: number }[];
  /** The guild that won the previous week and wears the crown this week, once there is one. */
  crowned?: Guild;
}

/** A weekend duel between two guilds: the guild table framed as a head-to-head over Saturday and Sunday (P2). */
export interface GuildDuel {
  /** The Saturday the weekend began. */
  weekend: DayKey;
  /** The two guilds, paired by the server. */
  a: Guild;
  b: Guild;
  /** Each side's weekend score so far. */
  scoreA: number;
  scoreB: number;
  /** The winner, once the weekend has closed. */
  winner?: Guild;
}

/** The mod-controlled settings the client may show (P2). The mod sets them in the app settings; there is no endpoint to change them. */
export interface ModSettings {
  /** The UTC hour (0-23) the daily race post goes up. */
  postHourUtc: number;
  /** The town this subreddit hosts (P2 "more towns"): absent means Tockton. Copy that names the town reads it (`townName` in content/towns.ts). */
  town?: TownId;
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
  /** How the subreddit solved it: part id to share of players, 0 to 1, with how near that part is to the intended fix (P1.13). */
  solutions?: { partId: string; share: number; class?: PartClass }[];
  /** Guild standings for the day, best first (P1.4). */
  guilds?: GuildStanding[];
  /** The names of the players who found the rarest builds (P1.13). */
  rareFinders?: string[];
  /** The crowd's top ribbon winners, most ribbons first; `value` is the ribbon count (P1.3). */
  ribbonsPodium?: GazetteHonour[];
  /** The category badges won at this rollover (P1.6). */
  badges?: { badge: BadgeId; name: string }[];
  /** The weekly Guild Cup table, with the previous week's crown (P1.5). */
  cup?: GuildCup;
  /** The weekend duel, on a Saturday or Sunday Gazette (P2). */
  duel?: GuildDuel;
  /** Snoovatar image URL by username, for the podium and the ribbons podium (P1.7). A missing or null entry means "draw the monogram medallion"; so does an image that fails to load. */
  snoovatars?: Record<string, string | null>;
  /** The Saboteur Saturday credit: who designed the fault and how many votes picked it (P2). */
  saboteur?: { credit: string; machine: MachineId; votes: number };
  /** The cross-subreddit Town League for the week of `day`, read from global Redis at the close (P2). Absent when nobody has scored or global Redis was unreachable. */
  league?: LeagueData;
  /** The Great Clock of the week of `day`, as it stood at the close; absent when nobody wound it that week (lane GC). */
  greatClock?: GreatClock;
}

/** The town a subreddit's installation hosts (P2). */
export type LeagueTown = 'tockton' | 'saltwind';

/** One subreddit's line in the Town League (P2). */
export interface LeagueRow {
  /** 1 for the leading subreddit. */
  rank: number;
  /** The subreddit's name, without the `r/`. */
  subreddit: string;
  town: LeagueTown;
  /** The week's total of the daily scores (the guild day-score formula: average of the top 10 plus a participation bonus). */
  score: number;
  /** Finishers this week. */
  finishers: number;
}

/** The Town League table (P2): the top ten subreddits of the week, and where this one stands. */
export interface LeagueData {
  /** The ISO week, `YYYY-Www` (the week the Guild Cup uses). */
  week: string;
  /** The subreddit this Gazette was written in. */
  subreddit: string;
  /** How many subreddits have scored this week. */
  towns: number;
  /** The top ten, best first. */
  rows: LeagueRow[];
  /** This subreddit's rank this week, when it has scored. */
  rank?: number;
  /** This subreddit's own row when it is below the top ten. */
  you?: LeagueRow;
}

/** POST /api/remind (P2): asks for a push reminder when the next race is up, or stops it. */
export interface RemindRequest {
  on: boolean;
}

/** POST /api/remind. `available: false` means Reddit refused push reminders for this app (the client hides the toggle). */
export interface RemindResponse {
  available: boolean;
  /** The stored state after the call, when available. */
  on?: boolean;
}

/** GET /api/gazette?day=YYYY-MM-DD. */
export interface GazetteResponse {
  /** The Gazette for that day, or null when it has not been written yet. */
  gazette: GazetteData | null;
  /** The town this subreddit hosts, for the masthead: absent means Tockton. */
  town?: TownId;
}

/** GET /api/replay?day=YYYY-MM-DD (P1.12): the actions of a finisher, for the gallery. */
export interface ReplayResponse {
  /** The day replayed. */
  day: DayKey;
  /** The finisher's name. */
  name: string;
  /** Their recorded actions, in order (at most 4 KB of JSON). */
  actions: Command[];
  /** The top run's elapsed milliseconds, to show beside the viewer's own time. */
  ms?: number;
  /** The top run's total points. */
  total?: number;
  /** The viewer's own elapsed milliseconds for that day, when they have a finished run. */
  yourMs?: number;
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

/** GET /api/guild?day=YYYY-MM-DD (P1.4): the guild table for a day (default today), the viewer's guild, the cup and the weekend duel. */
export interface GuildStateResponse {
  /** The day the table is for. */
  day: DayKey;
  /** The viewer's guild, or null when they have not joined one (or are logged out). */
  guild: Guild | null;
  /** The day's guild standings, best first. */
  standings: GuildStanding[];
  /** This week's cup table, once a guild has scored. */
  cup?: GuildCup;
  /** The weekend duel, on a Saturday or Sunday. */
  duel?: GuildDuel;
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
  /** The player's average total over `daysRaced`, rounded. */
  average?: number;
  /** The player's place on the season table (1 is best), when they have raced this season. */
  seasonRank?: number;
  /** The top of the season table, best first. */
  seasonBoard?: BoardRow[];
  /** The Tinkerer's cabinet: each badge the player holds, with the day it was earned. */
  badges?: CabinetEarned;
}

/** One build on the ribbons gallery (P1.3): enough to show a card and to re-seat the build on the viewer's bench. */
export interface RibbonCard {
  /** An opaque card id the server resolves to the finisher; send it back in `RibbonRequest`. */
  id: string;
  /** Reddit username of the finisher. */
  name: string;
  /** Their total points. */
  total: number;
  /** Their elapsed milliseconds. */
  ms: number;
  /** Their build: socket id to part id, unlocked sockets only. */
  build: Record<string, string>;
  /** Their flourishes: anchor id to decor id. */
  decor?: Record<string, string>;
  /** How many ribbons the card holds so far. */
  ribbons: number;
  /** True when the viewer has given it a ribbon. */
  given: boolean;
  /** True when it is the viewer's own card (a player cannot ribbon themselves). */
  mine: boolean;
}

/** GET /api/ribbons?day=YYYY-MM-DD (P1.3). Answers 403 until the viewer has finished that day (the cards show answers). */
export interface RibbonsResponse {
  /** The day of the gallery. */
  day: DayKey;
  /** A sample of the day's finishers' builds, the ones with most ribbons first. */
  cards: RibbonCard[];
  /** Ribbons the viewer still has to give that day, of `RIBBONS_PER_DAY`. */
  left: number;
  /** False once the day has closed: the ribbons are final and cannot be given or taken back. */
  open: boolean;
}

/** POST /api/ribbon (P1.3): gives a ribbon to a card, or takes it back. A finisher only, not to themselves, at most 3 a day; otherwise 4xx. */
export interface RibbonRequest {
  /** The day of the gallery. */
  day: DayKey;
  /** The card's id from `RibbonCard.id`. */
  id: string;
  /** True to give the ribbon, false to take it back. */
  on: boolean;
}

/** POST /api/ribbon. */
export interface RibbonResponse {
  /** The card's ribbon count after the call. */
  ribbons: number;
  /** Ribbons the viewer still has to give. */
  left: number;
}

/** GET /api/tip (P1.9): the townsfolk's tip for a day, or null. `text` and `author` are plain text: the client sets them with `textContent`, never as HTML. */
export interface TipResponse {
  tip: { text: string; author: string } | null;
}

/** GET /api/town (P1.8): which districts of Tockton are awake. */
export interface TownResponse {
  /** The UTC day the answer is for. */
  day: DayKey;
  /** District (one per machine plot) to the day it woke; a district still asleep is missing. */
  awake: Partial<Record<MachineId, DayKey>>;
  /** The machine of today's challenge: the plot whose wake ripple plays after a finish. */
  todayMachine: MachineId;
  /** This week's Great Clock: its milestone dresses the town (bunting, lanterns, fireworks) (lane GC). */
  greatClock?: GreatClock;
}

/** A fault a player designs on Saboteur Saturday (P2): all three are ids from the fixed lists in `SaboteurOption`, so there is no free text. */
export interface SaboteurDesign {
  /** The machine to break. */
  machine: MachineId;
  /** The repairable socket to put the wrong part in. */
  socket: string;
  /** The wrong part that sits in the socket when the race begins. */
  partId: string;
}

/** What the designer may choose on one machine: its repairable sockets and the parts each one accepts. Built from the content, never typed. */
export interface SaboteurOption {
  /** The machine. */
  machine: MachineId;
  /** Its repairable sockets, each with the part ids a designer may seat there. */
  sockets: { socket: string; partIds: string[] }[];
}

/** Why a design was refused: not on the fixed lists, a socket a hand cannot repair, a part that does not break the machine, or a break with no fix in the tray. */
export type SaboteurRejection = 'unknown' | 'unreachable' | 'runs_fine' | 'no_fix';

/** One submitted design on the Saboteur list. */
export interface SaboteurEntry {
  /** An opaque entry id; send it back to vote. */
  id: string;
  /** Reddit username of the designer. */
  name: string;
  /** The design. */
  design: SaboteurDesign;
  /** Votes so far. */
  votes: number;
  /** True when the viewer has voted for it. */
  voted: boolean;
  /** True when it is the viewer's own design (a player cannot vote for it). */
  mine: boolean;
}

/** GET /api/saboteur?day=YYYY-MM-DD (P2): the designer's lists, the submitted designs and the pick. `day` is the Saturday the designs are for; default is the next one. */
export interface SaboteurStateResponse {
  /** The Saturday the designs are for. */
  day: DayKey;
  /** `open` while designs are taken and voted on; `chosen` once the server has picked the winner. */
  phase: 'open' | 'chosen';
  /** The fixed lists a designer picks from. */
  options: SaboteurOption[];
  /** Submitted designs, most votes first. */
  entries: SaboteurEntry[];
  /** Votes the viewer still has, of `SABOTEUR_VOTES`. */
  votesLeft: number;
  /** The viewer's own submitted design, when they have one (a second submission replaces it). */
  mine?: SaboteurEntry;
  /** The winning design and its credit, once `phase` is `chosen`. */
  chosen?: { design: SaboteurDesign; credit: string; votes: number };
}

/** POST /api/saboteur (P2): submits a design; the server proves it with the solver. 422 with `ErrorResponse.saboteurReason` when it is refused. */
export interface SaboteurSubmitRequest {
  /** The design. */
  design: SaboteurDesign;
}

/** POST /api/saboteur. */
export interface SaboteurSubmitResponse {
  /** The stored entry. */
  entry: SaboteurEntry;
}

/** POST /api/saboteur/vote (P2): votes for a design, or takes the vote back; not for your own. */
export interface SaboteurVoteRequest {
  /** The entry's id from `SaboteurEntry.id`. */
  id: string;
  /** True to vote, false to take the vote back. */
  on: boolean;
}

/** POST /api/saboteur/vote. */
export interface SaboteurVoteResponse {
  /** The entry's votes after the call. */
  votes: number;
  /** Votes the viewer still has. */
  votesLeft: number;
}

/** The body of every non-2xx answer. */
export interface ErrorResponse {
  /** A short human-readable message. */
  error: string;
  /** Why a finish was refused, on 422. */
  reason?: BuildRejection;
  /** Why a Saboteur design was refused, on 422 (P2). */
  saboteurReason?: SaboteurRejection;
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

/** The `postData` of every post the app creates (2 KB limit). `preview` marks a moderator's Grand Build preview post: practice only, pinned to a past Sunday that never has real data. */
export type PostData = { kind: 'race'; day: DayKey; preview?: boolean } | { kind: 'gazette'; day: DayKey };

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
  'GET /api/guild': { req: { day?: DayKey }; res: GuildStateResponse };
  'GET /api/ribbons': { req: { day: DayKey }; res: RibbonsResponse };
  'POST /api/ribbon': { req: RibbonRequest; res: RibbonResponse };
  'GET /api/town': { req: void; res: TownResponse };
  'GET /api/saboteur': { req: { day?: DayKey }; res: SaboteurStateResponse };
  'POST /api/saboteur': { req: SaboteurSubmitRequest; res: SaboteurSubmitResponse };
  'POST /api/saboteur/vote': { req: SaboteurVoteRequest; res: SaboteurVoteResponse };
  'GET /api/tip': { req: { day?: DayKey }; res: TipResponse };
  'GET /api/show': { req: void; res: ShowResponse };
  'POST /api/remind': { req: RemindRequest; res: RemindResponse };
  /** `/api/init` for the inline card: the same answer without the faulty part, the repair sockets and the tray (Sharp Eye, round 4). */
  'GET /api/init/inline': { req: void; res: InitResponse };
  'GET /api/sharp-eye': { req: void; res: SharpEyeResponse };
  'POST /api/sharp-eye': { req: SharpEyeRequest; res: SharpEyeResponse };
  'POST /api/encore/start': { req: void; res: EncoreStartResponse };
  'POST /api/encore/stage': { req: EncoreStageRequest; res: EncoreStageResponse };
  'GET /api/encore/board': { req: { day?: DayKey }; res: EncoreBoardResponse };
}
