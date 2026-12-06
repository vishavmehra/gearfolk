// Fixtures for the P1 and P2 panes: the answers of /api/guild, /api/stats, /api/ribbons, /api/saboteur and /api/replay, a rich score card, and a fetch
// stand-in that serves them (the DOM tests and the preview page both use it).

import type {
  GuildStateResponse,
  ReplayResponse,
  RibbonsResponse,
  SaboteurStateResponse,
  ScoreCard,
  StatsResponse,
} from '../../src/shared/api';
import { BOARD, CARD } from './fixtures';

/** A finish with the P1 extras: a near fix, 30 style points, a provisional originality and a rare build. The total holds neither originality nor ribbons yet. */
export const RICH_CARD: ScoreCard = {
  ...CARD,
  flourish: 30,
  total: 772,
  originality: 62,
  rareBuild: true,
  fixClass: 'near',
};

/** The same card after the day closed: originality and ribbons are in the total. */
export const CLOSED_CARD: ScoreCard = { ...RICH_CARD, total: 772 + 62 + 10, ribbons: 10 };

export const GUILD_STATE: GuildStateResponse = {
  day: '2026-12-07',
  guild: null,
  standings: [
    { guild: 'teal', score: 812, members: 9, rank: 1 },
    { guild: 'brass', score: 790, members: 7, rank: 2 },
    { guild: 'walnut', score: 701, members: 4, rank: 3 },
  ],
  cup: {
    week: '2026-W50',
    standings: [
      { guild: 'teal', total: 4120 },
      { guild: 'brass', total: 3988 },
      { guild: 'walnut', total: 2410 },
    ],
    crowned: 'brass',
  },
};

export const DUEL_STATE: GuildStateResponse = {
  ...GUILD_STATE,
  day: '2026-12-12',
  duel: { weekend: '2026-12-12', a: 'teal', b: 'brass', scoreA: 1640, scoreB: 1588 },
};

export const STATS: StatsResponse = {
  season: 1,
  daysRaced: 9,
  seasonTotal: 6120,
  best: 786,
  longestStreak: 6,
  last14: [false, false, true, true, true, true, true, false, false, true, true, false, true, true],
  average: 680,
  seasonRank: 4,
  seasonBoard: [
    { rank: 1, name: 'cogwright_mira', total: 7011, ms: 0 },
    { rank: 2, name: 'tick_and_tock', total: 6810, ms: 0 },
    { rank: 3, name: 'the_long_spring', total: 6402, ms: 0 },
    { rank: 4, name: 'gearhand', total: 6120, ms: 0 },
    { rank: 5, name: 'pendulum_pete', total: 5877, ms: 0 },
  ],
};

export const RIBBONS: RibbonsResponse = {
  day: '2026-12-07',
  open: true,
  left: 2,
  cards: [
    { id: 'c1', name: 'cogwright_mira', total: 786, ms: 31_400, build: { SOCKET_spring: 'spring_standard_brass' }, ribbons: 7, given: true, mine: false },
    { id: 'c2', name: 'the_long_spring', total: 748, ms: 41_200, build: { SOCKET_spring: 'spring_alt_walnut' }, ribbons: 3, given: false, mine: false },
    { id: 'c3', name: 'gearhand', total: 742, ms: 41_230, build: { SOCKET_spring: 'spring_standard_brass' }, ribbons: 1, given: false, mine: true },
    { id: 'c4', name: 'pendulum_pete', total: 733, ms: 47_050, build: { SOCKET_DriveGear: 'gear_spur_22_m1_brass', SOCKET_Pinion: 'gear_spur_10_m1_brass' }, decor: { a1: 'lamp' }, ribbons: 0, given: false, mine: false },
  ],
};

export const SABOTEUR: SaboteurStateResponse = {
  day: '2026-12-12',
  phase: 'open',
  votesLeft: 2,
  options: [
    { machine: 'music_box', sockets: [{ socket: 'SOCKET_spring', partIds: ['spring_worn_brass', 'spring_standard_brass'] }] },
    {
      machine: 'windmill',
      sockets: [
        { socket: 'SOCKET_DriveGear', partIds: ['gear_spur_14_m1_brass', 'gear_spur_36_m1_brass'] },
        { socket: 'SOCKET_Pinion', partIds: ['gear_spur_10_m1_brass', 'gear_spur_12_m1_brass'] },
      ],
    },
    { machine: 'carousel', sockets: [{ socket: 'SOCKET_Gear24', partIds: ['gear_spur_20_m1_brass', 'gear_spur_28_m1_brass'] }] },
  ],
  entries: [
    { id: 'e1', name: 'cogwright_mira', design: { machine: 'windmill', socket: 'SOCKET_DriveGear', partId: 'gear_spur_36_m1_brass' }, votes: 12, voted: true, mine: false },
    { id: 'e2', name: 'tick_and_tock', design: { machine: 'music_box', socket: 'SOCKET_spring', partId: 'spring_worn_brass' }, votes: 5, voted: false, mine: false },
    { id: 'e3', name: 'gearhand', design: { machine: 'carousel', socket: 'SOCKET_Gear24', partId: 'gear_spur_28_m1_brass' }, votes: 2, voted: false, mine: true },
  ],
};

export const REPLAY: ReplayResponse = {
  day: '2026-12-07',
  name: 'cogwright_mira',
  actions: [
    { t: 1200, kind: 'pull', partId: 'spring_worn_brass', socket: 'SOCKET_spring' },
    { t: 5200, kind: 'seat', partId: 'spring_standard_brass', socket: 'SOCKET_spring' },
    { t: 9100, kind: 'wind', units: 3 },
    { t: 12_400, kind: 'run' },
  ],
  ms: 31_400,
  total: 786,
  yourMs: 41_230,
};

type Handler = (url: URL, init?: RequestInit) => { status?: number; body: unknown } | undefined;

/** A `fetch` that answers the P1 and P2 endpoints from the fixtures. `over` replaces or adds a route by `METHOD /path`; the board, share and flair keep working. */
export function serveApi(over: Record<string, Handler> = {}): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  const routes: Record<string, Handler> = {
    'GET /api/board': () => ({ body: { day: '2026-12-07', board: BOARD, live: { racers: 38, bestMs: 31_400 } } }),
    'POST /api/share': () => ({ body: { ok: true } }),
    'POST /api/flair': (_u, init) => ({ body: { on: (JSON.parse(String(init?.body ?? '{}')) as { on: boolean }).on, preview: 'Gearfolk 3-day streak' } }),
    'GET /api/guild': () => ({ body: GUILD_STATE }),
    'POST /api/guild': (_u, init) => ({ body: { guild: (JSON.parse(String(init?.body ?? '{}')) as { guild: string | null }).guild } }),
    'GET /api/stats': () => ({ body: STATS }),
    'GET /api/ribbons': () => ({ body: structuredClone(RIBBONS) }),
    'POST /api/ribbon': (_u, init) => {
      const { on } = JSON.parse(String(init?.body ?? '{}')) as { on: boolean };
      return { body: { ribbons: on ? 3 : 2, left: on ? 1 : 3 } };
    },
    'GET /api/saboteur': () => ({ body: structuredClone(SABOTEUR) }),
    'POST /api/saboteur': (_u, init) => {
      const { design } = JSON.parse(String(init?.body ?? '{}')) as { design: unknown };
      return { body: { entry: { id: 'mine', name: 'gearhand', design, votes: 0, voted: false, mine: true } } };
    },
    'POST /api/saboteur/vote': (_u, init) => {
      const { on } = JSON.parse(String(init?.body ?? '{}')) as { on: boolean };
      return { body: { votes: on ? 6 : 5, votesLeft: on ? 1 : 2 } };
    },
    'GET /api/replay': () => ({ body: REPLAY }),
    ...over,
  };
  return (input, init) => {
    const url = new URL(String(input), 'http://x');
    const hit = routes[`${(init?.method ?? 'GET').toUpperCase()} ${url.pathname}`]?.(url, init);
    const res = hit ?? { status: 404, body: { error: 'not found' } };
    return Promise.resolve(new Response(JSON.stringify(res.body), { status: res.status ?? 200, headers: { 'Content-Type': 'application/json' } }));
  };
}
