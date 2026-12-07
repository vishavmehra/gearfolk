import type { Page, Route } from '@playwright/test';
import type {
  ApiEndpoints,
  Command,
  BoardRow,
  Challenge,
  DayKey,
  FinishResponse,
  GazetteData,
  InitResponse,
  Live,
  ScoreCard,
  TownResponse,
} from '../../src/shared/api';
import { challengeFor, checkBuild, grandChallenge } from '../../src/shared/race';
import { ENCORE_HELPER_MS, ENCORE_STAGES, ENCORE_WRONG_RUN_MS, encorePlan } from '../../src/shared/race/encore';
import { SALTWIND_LETTERS } from '../../src/shared/content/saltwind-letters';
import type { TownId } from '../../src/shared/content/towns';

// A stub for the whole `/api` surface, so the e2e tests run against `vite preview` with no server. Every key of `ApiEndpoints`
// has a typed answer below; a request for an unknown endpoint gets a 404 so a missing stub fails loudly.

export interface FixtureOptions {
  /** True: a logged-in viewer with a ranked run still to do. False: logged out (practice only). */
  loggedIn: boolean;
  /** The race day (UTC). The challenge is the real generator's for that day, so the machine, the faulty part and the tray are ones the game can build. Default `2026-12-14`: the Music Box. */
  day?: DayKey;
  /** The town the subreddit hosts (`init.settings.town`). Saltwind has no machine of its own yet, so the day's machine is Tockton's and only the copy, the letter's words and the town view are Saltwind's. */
  town?: TownId;
  /** What `/api/tip` answers: the townsfolk's tip for the day, or none (the default). */
  tip?: { text: string; author: string } | null;
  /** True: the day is a Sunday Grand Build (default day `GRAND_DAY`): the challenge is the Grand Build's and `isGrandBuildDay` is set, as the server serves it. */
  grand?: boolean;
}

/** The day the season starts, and the default race day: the Music Box (`cylinder_wheel` is faulty, three parts in the tray). */
export const SEASON_START: DayKey = '2026-12-06';
export const DEFAULT_DAY: DayKey = '2026-12-14';
/** A Sunday (UTC): the day the daily is the Grand Build. */
export const GRAND_DAY: DayKey = '2026-12-13';

/** The challenge `/api/init` serves for `day`: the same pure function the server and the client use. */
export const challengeOf = (day: DayKey = DEFAULT_DAY): Challenge => challengeFor(day, SEASON_START);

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
  const base = opts.grand ? grandChallengeOf(DAY) : challengeOf(DAY);
  const slow = SALTWIND_LETTERS.find((l) => l.machine === 'winch' && l.tone === 'slow');
  const challenge: Challenge = saltwind && slow ? { ...base, letter: { sender: slow.sender, message: slow.message } } : base;
  const user = opts.loggedIn ? { name: 'tester', rankedDone: false, streak: 2, best: 710, flairOn: false } : null;
  const init: InitResponse = { today: DAY, postDay: DAY, postKind: 'race', challenge, user, live, board, ...(opts.grand ? { isGrandBuildDay: true } : {}), ...(opts.town ? { settings: { postHourUtc: 14, town: opts.town } } : {}) };
  return {
    'GET /api/init': init,
    'POST /api/race/start': { ranked: opts.loggedIn, startedAt: 1_765_000_000_000 },
    'POST /api/race/finish': { card, board, live } satisfies FinishResponse,
    'GET /api/board': { day: DAY, board, live },
    'POST /api/share': { ok: true },
    'POST /api/flair': { on: true, preview: 'Gearfolk 710' },
    'GET /api/gazette': { gazette, ...(opts.town ? { town: opts.town } : {}) },
    'GET /api/replay': { day: DAY, name: 'brassfox', actions: topRunOf(challenge), ms: 41_200, total: 740, yourMs: 47_300 },
    'GET /api/town': saltwind
      ? ({ day: DAY, awake: { winch: '2026-12-06' }, todayMachine: 'lighthouse' } as unknown as TownResponse) // the Winch Quay awake, the Lantern Pier waking today
      : { day: DAY, awake: { music_box: '2026-12-06', carousel: '2026-12-08' }, todayMachine: challenge.machine },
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
    'POST /api/encore/start': { ranked: opts.loggedIn, startedAt: 1_765_000_100_000 },
    'GET /api/encore/board': { day: DAY, racers: 3, rows: encoreRows, me: { rank: 3, name: 'tester', ms: ENCORE_STUB_MS } },
    'GET /api/stats': { season: 1, daysRaced: 3, seasonTotal: 1_900, best: 740, longestStreak: 3, last14: Array(14).fill(false) },
  };
}

/** Every `/api` request a test made, in order: the endpoint key and the JSON body (undefined for a GET). */
export interface ApiLog {
  calls: Array<{ key: string; body: unknown }>;
  /** The bodies sent to `key`. */
  bodies<T>(key: keyof ApiEndpoints): T[];
}

/** Installs the stub on `page`. Call before `page.goto`. Unknown `/api` routes answer 404 with an ErrorResponse body. Returns the log of what was asked. */
export async function installApiFixture(page: Page, opts: FixtureOptions = { loggedIn: true }): Promise<ApiLog> {
  const table = answers(opts);
  const log: ApiLog = { calls: [], bodies: (key) => log.calls.filter((c) => c.key === key).map((c) => c.body as never) };
  await page.route('**/api/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const key = `${req.method()} ${url.pathname}` as keyof ApiEndpoints;
    log.calls.push({ key, body: req.postDataJSON() ?? undefined });
    if (key === 'POST /api/encore/stage') {
      const answer = encoreStageAnswer(opts, req.postDataJSON() ?? undefined);
      await route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.json) });
      return;
    }
    if (!(key in table)) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `no fixture for ${key}` }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table[key]) });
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
