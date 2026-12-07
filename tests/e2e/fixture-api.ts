import type { Page, Route } from '@playwright/test';
import type {
  ApiEndpoints,
  Command,
  BoardRow,
  Challenge,
  DayKey,
  FinishRequest,
  FinishResponse,
  GazetteData,
  InitResponse,
  Live,
  ScoreCard,
  TownResponse,
} from '../../src/shared/api';
import type { CabinetBadgeId, CabinetEarned } from '../../src/shared/badges';
import { challengeFor, checkBuild, grandChallenge } from '../../src/shared/race';
import type { ConditionId } from '../../src/shared/race';
import { ENCORE_HELPER_MS, ENCORE_STAGES, ENCORE_WRONG_RUN_MS, encorePlan } from '../../src/shared/race/encore';
import { sharpEyeOptions } from '../../src/shared/race/sharp-eye';
import { sharpEyeBonus } from '../../src/shared/sharp-eye';
import type { SharpEyeResponse } from '../../src/shared/sharp-eye';
import type { TownId } from '../../src/shared/content/towns';
import type { GreatClock } from '../../src/shared/great-clock';

// A stub for the whole `/api` surface, so the e2e tests run against `vite preview` with no server. Every key of `ApiEndpoints`
// has a typed answer below; a request for an unknown endpoint gets a 404 so a missing stub fails loudly.

export interface FixtureOptions {
  /** True: a logged-in viewer with a ranked run still to do. False: logged out (practice only). */
  loggedIn: boolean;
  /** The race day (UTC). The challenge is the real generator's for that day, so the machine, the faulty part and the tray are ones the game can build. Default `2026-12-14`: the Music Box. */
  day?: DayKey;
  /** The town the subreddit hosts (`init.settings.town`). Saltwind's day is the Winch or the Lighthouse (`saltwindChallengeOf`), its letter is one of Saltwind's, and the town view is the harbour. */
  town?: TownId;
  /** What `/api/tip` answers: the townsfolk's tip for the day, or none (the default). */
  tip?: { text: string; author: string } | null;
  /** The score card `/api/race/finish` answers with, made from the request and the fixture's default card; without it the default card is the answer whatever was sent. */
  finishCard?: (req: FinishRequest, base: ScoreCard) => ScoreCard;
  /** True: the day is a Sunday Grand Build (default day `GRAND_DAY`): the challenge is the Grand Build's and `isGrandBuildDay` is set, as the server serves it. */
  grand?: boolean;
  /** The Tinkerer's cabinet: the badges the player holds (`/api/stats`) and the ones the finish earns (`newBadges` of `/api/race/finish`). Absent: an empty cabinet and a finish that earns nothing. */
  badges?: { held?: CabinetEarned; onFinish?: CabinetBadgeId[] };
  /** Forces the day's workshop condition: an id to carry that one (only the label and the rules change, the tray stays the day's own), `null` to carry none. Absent: the generator's own. */
  condition?: ConditionId | null;
  /** Sharp Eye: `'open'` stubs the endpoints as the server serves them to a player who may still guess: a guess locks, Start shuts the guess, Finish reveals it. `'closed'` is a past day (revealed, with the crowd). Absent: the server says there is no Sharp Eye. */
  sharpEye?: 'open' | 'closed';
  /** True: a moderator's Grand Build preview post, as the server serves it on a Monday: the Grand Build pinned to `PREVIEW_DAY` (long past, so every run is practice), with `preview` and `isGrandBuildDay` set. */
  preview?: boolean;
  /** A Saboteur Saturday stamp on the card, crediting this designer (`isSaboteurDay` and `saboteurCredit` on the init). */
  saboteur?: string;
  /** The week's Great Clock (lane GC): served on init, on the town and on a ranked finish's card, as the server does. Absent: no clock, as on an older server. */
  greatClock?: GreatClock;
}

/** The day the season starts, and the default race day: the Music Box (`cylinder_wheel` is faulty, three parts in the tray). */
export const SEASON_START: DayKey = '2026-12-06';
export const DEFAULT_DAY: DayKey = '2026-12-14';
/** A Sunday (UTC): the day the daily is the Grand Build. */
export const GRAND_DAY: DayKey = '2026-12-13';
/** The Sunday a Grand Build preview post is pinned to (server `GRAND_PREVIEW_DAY`): never today, so the post is practice only. */
export const PREVIEW_DAY: DayKey = '2026-01-04';

/** The challenge `/api/init` serves for `day`: the same pure function the server and the client use. */
export const challengeOf = (day: DayKey = DEFAULT_DAY): Challenge => challengeFor(day, SEASON_START);

/** The challenge `/api/init` serves for `day` in a subreddit that hosts Saltwind: the Winch or the Lighthouse, by the same pure function. */
export const saltwindChallengeOf = (day: DayKey = DEFAULT_DAY): Challenge => challengeFor(day, SEASON_START, 'saltwind');

/** The challenge `/api/init` serves on a Grand Build Sunday. */
export const grandChallengeOf = (day: DayKey = GRAND_DAY): Challenge => grandChallenge(day, SEASON_START);

/** The tray part that mends `challenge`: what the top run seated. */
export const fixPartOf = (challenge: Challenge): string => challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId ?? challenge.faultyPartId;

/** The day's top run as `/api/replay` serves it: pull the faulty part, seat the fix, wind the key, run. */
export function topRunOf(challenge: Challenge): Command[] {
  return [
    { t: 1_800, kind: 'pull', partId: challenge.faultyPartId, socket: challenge.faultySocket },
    { t: 4_200, kind: 'seat', partId: fixPartOf(challenge), socket: challenge.faultySocket },
    { t: 6_000, kind: 'wind', units: 8 },
    { t: 9_000, kind: 'run' },
  ];
}

const board: BoardRow[] = [
  { rank: 1, name: 'brassfox', total: 740, ms: 41_200, guild: 'brass' },
  { rank: 2, name: 'tickwalnut', total: 610, ms: 58_900 },
  { rank: 3, name: 'lampwick', total: 455, ms: 96_000, guild: 'lamplight' },
];

const live: Live = { racers: 3, bestMs: 41_200, leadingGuild: 'brass' };

const card: ScoreCard = {
  fix: 300,
  speed: 210,
  precision: 120,
  thrift: 80,
  total: 710,
  ms: 47_300,
  ranked: true,
  practice: false,
  rank: 2,
};

const gazette: GazetteData = {
  day: '2026-12-05',
  machine: 'music_box',
  racers: 3,
  podium: board,
  fastestHands: { name: 'brassfox', value: 41_200 },
  truestTick: { name: 'tickwalnut', value: 99 },
  streaks: [{ name: 'lampwick', value: 4 }],
  townTeaser: 'The carousel has begun to hum in its sleep.',
};

/** The Encore board the stub serves, and the time its stage 3 answers for a clean attempt (it sits at rank 3 on the board). */
const ENCORE_STUB_MS = 91_500;
const encoreRows = [
  { rank: 1, name: 'brassfox', ms: 64_000 },
  { rank: 2, name: 'tickwalnut', ms: 80_000 },
  { rank: 3, name: 'tester', ms: ENCORE_STUB_MS },
];

/**
 * What `POST /api/encore/stage` answers: the real checker judges the build against the day's own Encore stage (as the server does), so a wrong build is refused (422)
 * and the game's builds are held to the same rule. The third stage ends the attempt, with a fixed time plus the penalties the page named.
 */
function encoreStageAnswer(opts: FixtureOptions, body: { stage?: number; build?: Record<string, string>; wrongRuns?: number; helpers?: number } | undefined): { status: number; json: unknown } {
  const day = opts.day ?? DEFAULT_DAY;
  const plan = encorePlan(opts.grand ? grandChallengeOf(day) : challengeOf(day));
  const n = body?.stage;
  if (!plan || typeof n !== 'number' || n < 1 || n > ENCORE_STAGES) return { status: 409, json: { error: 'there is no such Encore stage' } };
  const checked = checkBuild(plan[n - 1].challenge, body?.build ?? {});
  if (!checked.ok) return { status: 422, json: { error: 'that build does not run', reason: checked.reason } };
  if (n < ENCORE_STAGES) return { status: 200, json: { stage: n, done: false } };
  const ms = ENCORE_STUB_MS + (body?.wrongRuns ?? 0) * ENCORE_WRONG_RUN_MS + (body?.helpers ?? 0) * ENCORE_HELPER_MS;
  return { status: 200, json: { stage: n, done: true, ms, best: ms, rank: 3, improved: true } };
}

/** The answer for each endpoint, keyed exactly like `ApiEndpoints`. A P1/P2 endpoint with no answer here is a 404 until its lane adds one. */
function answers(opts: FixtureOptions): { [K in keyof ApiEndpoints]?: ApiEndpoints[K]['res'] } {
  const DAY = opts.day ?? (opts.grand ? GRAND_DAY : DEFAULT_DAY);
  const saltwind = opts.town === 'saltwind';
  const base: Challenge = opts.preview ? grandChallenge(PREVIEW_DAY, PREVIEW_DAY) : opts.grand ? grandChallengeOf(DAY) : saltwind ? saltwindChallengeOf(DAY) : challengeOf(DAY);
  const { condition: _own, ...bare } = base;
  const challenge: Challenge = opts.condition === undefined ? base : opts.condition === null ? bare : { ...bare, condition: opts.condition };
  const otherDistrict = challenge.machine === 'winch' ? 'lighthouse' : 'winch'; // Saltwind: today's district wakes, the other one is already awake
  const clock = opts.greatClock ? { greatClock: opts.greatClock } : {};
  const user = opts.loggedIn ? { name: 'tester', rankedDone: false, streak: 2, best: 710, flairOn: false } : null;
  const init: InitResponse = { today: DAY, postDay: opts.preview ? PREVIEW_DAY : DAY, postKind: 'race', challenge, user, live, board, ...(opts.grand || opts.preview ? { isGrandBuildDay: true } : {}), ...(opts.preview ? { preview: true } : {}), ...(opts.saboteur ? { isSaboteurDay: true, saboteurCredit: opts.saboteur } : {}), ...clock, ...(opts.town ? { settings: { postHourUtc: 14, town: opts.town } } : {}) };
  return {
    'GET /api/init': init,
    'POST /api/race/start': { ranked: opts.loggedIn, startedAt: 1_765_000_000_000 },
    'POST /api/race/finish': { card: opts.loggedIn ? { ...card, ...clock } : card, board, live, ...(opts.badges?.onFinish?.length ? { newBadges: opts.badges.onFinish } : {}) } satisfies FinishResponse,
    'GET /api/board': { day: DAY, board, live },
    'POST /api/share': { ok: true },
    'POST /api/flair': { on: true, preview: 'Gearfolk 710' },
    'GET /api/gazette': { gazette, ...(opts.town ? { town: opts.town } : {}) },
    'GET /api/replay': { day: DAY, name: 'brassfox', actions: topRunOf(challenge), ms: 41_200, total: 740, yourMs: 47_300 },
    'GET /api/town': saltwind
      ? ({ day: DAY, awake: { [otherDistrict]: '2026-12-06' }, todayMachine: challenge.machine, ...clock } as unknown as TownResponse) // the other district awake, today's one waking
      : { day: DAY, awake: { music_box: '2026-12-06', carousel: '2026-12-08' }, todayMachine: challenge.machine, ...clock },
    'GET /api/ribbons': {
      day: DAY,
      cards: [{ id: 'c1', name: 'brassfox', total: 740, ms: 41_200, build: { [challenge.faultySocket]: fixPartOf(challenge) }, ribbons: 2, given: false, mine: false }],
      left: 3,
      open: true,
    },
    'POST /api/ribbon': { ribbons: 3, left: 2 },
    'POST /api/guild': { guild: 'brass' },
    'GET /api/tip': { tip: opts.tip ?? null },
    'GET /api/show': { show: null, now: Date.now() }, // no opening night unless a spec stubs one (tests/e2e/show.e2e.ts)
    'GET /api/init/inline': init,
    'GET /api/sharp-eye': { day: DAY, status: 'off' },
    'POST /api/encore/start': { ranked: opts.loggedIn, startedAt: 1_765_000_100_000 },
    'GET /api/encore/board': { day: DAY, racers: 3, rows: encoreRows, me: { rank: 3, name: 'tester', ms: ENCORE_STUB_MS } },
    'GET /api/stats': { season: 1, daysRaced: 3, seasonTotal: 1_900, best: 740, longestStreak: 3, last14: Array(14).fill(false), ...(opts.badges?.held ? { badges: opts.badges.held } : {}) },
  };
}

/** Every `/api` request a test made, in order: the endpoint key and the JSON body (undefined for a GET). */
export interface ApiLog {
  calls: Array<{ key: string; body: unknown }>;
  /** The bodies sent to `key`. */
  bodies<T>(key: keyof ApiEndpoints): T[];
}

/** Sharp Eye as a small state machine over the same four options the server picks: guess once, Start locks, Finish reveals. The answer is only in `reveal`, as on the server. */
function sharpEyeStub(challenge: Challenge, day: DayKey, mode: 'open' | 'closed'): { state: () => SharpEyeResponse; pick: (id: string) => SharpEyeResponse | null; start: () => void; finish: () => { called: boolean; bonus: number; answer: string } | undefined } {
  const options = sharpEyeOptions(challenge) ?? [];
  let guess: string | undefined;
  let started = false;
  let finished = false;
  const reveal = (): SharpEyeResponse => {
    const called = guess === challenge.faultySocket;
    return { day, status: 'revealed', options, ...(guess ? { guess } : {}), reveal: { answer: challenge.faultySocket, called, bonus: finished ? sharpEyeBonus(called) : 0, ...(mode === 'closed' ? { crowd: { pct: 41, guesses: 29 } } : {}) } };
  };
  const state = (): SharpEyeResponse => (mode === 'closed' || finished ? reveal() : { day, status: guess || started ? 'locked' : 'open', options, ...(guess ? { guess } : {}) });
  return {
    state,
    pick: (id) => {
      if (guess || started || !options.some((o) => o.id === id)) return null;
      guess = id;
      return state();
    },
    start: () => void (started = true),
    finish: () => {
      finished = true;
      if (!guess) return undefined;
      return { called: guess === challenge.faultySocket, bonus: sharpEyeBonus(guess === challenge.faultySocket), answer: challenge.faultySocket };
    },
  };
}

/** Installs the stub on `page`. Call before `page.goto`. Unknown `/api` routes answer 404 with an ErrorResponse body. Returns the log of what was asked. */
export async function installApiFixture(page: Page, opts: FixtureOptions = { loggedIn: true }): Promise<ApiLog> {
  const table = answers(opts);
  const sharp = opts.sharpEye ? sharpEyeStub(table['GET /api/init']?.challenge ?? challengeOf(opts.day), opts.day ?? DEFAULT_DAY, opts.sharpEye) : undefined;
  const log: ApiLog = { calls: [], bodies: (key) => log.calls.filter((c) => c.key === key).map((c) => c.body as never) };
  await page.route('**/api/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const key = `${req.method()} ${url.pathname}` as keyof ApiEndpoints;
    log.calls.push({ key, body: req.postDataJSON() ?? undefined });
    if (sharp && key === 'GET /api/sharp-eye') return void (await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sharp.state()) }));
    if (sharp && key === 'POST /api/sharp-eye') {
      const next = sharp.pick(String((req.postDataJSON() as { pick?: unknown } | null)?.pick));
      return void (await route.fulfill({ status: next ? 200 : 409, contentType: 'application/json', body: JSON.stringify(next ?? { error: 'the guess is shut' }) }));
    }
    if (sharp && key === 'POST /api/race/start') sharp.start();
    if (sharp && key === 'POST /api/race/finish') {
      const result = sharp.finish();
      const ranked = { ...(table['POST /api/race/finish'] as FinishResponse) };
      ranked.card = { ...ranked.card, ...(result ? { sharpEye: result, total: ranked.card.total + result.bonus } : {}) };
      return void (await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ranked) }));
    }
    if (key === 'POST /api/encore/stage') {
      const answer = encoreStageAnswer(opts, req.postDataJSON() ?? undefined);
      await route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.json) });
      return;
    }
    if (!(key in table)) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `no fixture for ${key}` }) });
      return;
    }
    const answer = key === 'POST /api/race/finish' && opts.finishCard ? { ...table[key], card: opts.finishCard(req.postDataJSON() as FinishRequest, card) } : table[key];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
  });
  return log;
}

/** What the Devvit host would have seen from the page. */
export interface DevvitStub {
  /** The URL the page asked the host to expand to (`requestExpandedMode`), or null. */
  expandedTo(): Promise<string | null>;
  /** The realtime channels the page subscribed to. */
  channels(): Promise<string[]>;
}

/**
 * Stands in for the Devvit host in a plain browser: the `devvit` global that `requestExpandedMode` reads, and a record of the effects the page posts to its
 * parent (the page is its own parent here). Call before `page.goto`.
 */
export async function installDevvitStub(page: Page): Promise<DevvitStub> {
  await page.addInitScript(() => {
    const w = window as unknown as { devvit: unknown; __effects: unknown[] };
    w.__effects = [];
    w.devvit = { entrypoints: { game: `${location.origin}/game.html`, default: `${location.origin}/splash.html` }, token: 'e2e', webViewMode: 'inline' };
    window.addEventListener('message', (e) => w.__effects.push(e.data));
  });
  const effects = (): Promise<Array<Record<string, unknown>>> => page.evaluate(() => (window as unknown as { __effects: Array<Record<string, unknown>> }).__effects);
  return {
    expandedTo: async () => {
      const hit = (await effects()).find((e) => (e.immersiveMode as { entryUrl?: string } | undefined)?.entryUrl);
      return (hit?.immersiveMode as { entryUrl: string } | undefined)?.entryUrl ?? null;
    },
    channels: async () => (await effects()).flatMap((e) => (e.realtime as { subscriptionIds?: string[] } | undefined)?.subscriptionIds ?? []),
  };
}
