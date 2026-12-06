import type { Page, Route } from '@playwright/test';
import type {
  ApiEndpoints,
  BoardRow,
  Challenge,
  FinishResponse,
  GazetteData,
  InitResponse,
  Live,
  ScoreCard,
} from '../../src/shared/api';

// A stub for the whole `/api` surface, so the e2e tests run against `vite preview` with no server. Every key of `ApiEndpoints`
// has a typed answer below; a request for an unknown endpoint gets a 404 so a missing stub fails loudly.

export interface FixtureOptions {
  /** True: a logged-in viewer with a ranked run still to do. False: logged out (practice only). */
  loggedIn: boolean;
}

const DAY = '2026-12-06';

const board: BoardRow[] = [
  { rank: 1, name: 'brassfox', total: 740, ms: 41_200, guild: 'brass' },
  { rank: 2, name: 'tickwalnut', total: 610, ms: 58_900 },
  { rank: 3, name: 'lampwick', total: 455, ms: 96_000, guild: 'lamplight' },
];

const live: Live = { racers: 3, bestMs: 41_200, leadingGuild: 'brass' };

const challenge: Challenge = {
  day: DAY,
  seasonDay: 1,
  machine: 'music_box',
  letter: { sender: 'Mrs. Pennywhistle', message: 'The music box has gone silent again. Please come quickly.' },
  faultySocket: 'socket_spring',
  faultyPartId: 'spring_worn_brass',
  unlocked: ['socket_spring', 'socket_gear_a'],
  tray: [
    { partId: 'spring_worn_brass', quantity: 1 },
    { partId: 'spring_tuned_brass', quantity: 1 },
    { partId: 'gear_spur_24_m1_brass', quantity: 2 },
  ],
  symptom: { kind: 'short_runtime', seconds: 12 },
};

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

/** The answer for each endpoint, keyed exactly like `ApiEndpoints`. A P1/P2 endpoint with no answer here is a 404 until its lane adds one. */
function answers(opts: FixtureOptions): { [K in keyof ApiEndpoints]?: ApiEndpoints[K]['res'] } {
  const user = opts.loggedIn ? { name: 'tester', rankedDone: false, streak: 2, best: 710, flairOn: false } : null;
  const init: InitResponse = { today: DAY, postDay: DAY, postKind: 'race', challenge, user, live, board };
  return {
    'GET /api/init': init,
    'POST /api/race/start': { ranked: opts.loggedIn, startedAt: 1_765_000_000_000 },
    'POST /api/race/finish': { card, board, live } satisfies FinishResponse,
    'GET /api/board': { day: DAY, board, live },
    'POST /api/share': { ok: true },
    'POST /api/flair': { on: true, preview: 'Gearfolk 710' },
    'GET /api/gazette': { gazette },
    'GET /api/replay': { day: DAY, name: 'brassfox', actions: [{ t: 0, kind: 'run' }] },
    'POST /api/guild': { guild: 'brass' },
    'GET /api/stats': { season: 1, daysRaced: 3, seasonTotal: 1_900, best: 740, longestStreak: 3, last14: Array(14).fill(false) },
  };
}

/** Installs the stub on `page`. Call before `page.goto`. Unknown `/api` routes answer 404 with an ErrorResponse body. */
export async function installApiFixture(page: Page, opts: FixtureOptions = { loggedIn: true }): Promise<void> {
  const table = answers(opts);
  await page.route('**/api/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const key = `${req.method()} ${url.pathname}` as keyof ApiEndpoints;
    if (!(key in table)) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `no fixture for ${key}` }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table[key]) });
  });
}
