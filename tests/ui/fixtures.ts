// Fixtures for the DOM panels: an `/api/init` answer, a score card, and a fake race controller that behaves like the real one closely
// enough to drive the panels (the preview page, the Playwright shots and the DOM tests all use it).

import type { BoardRow, Guild, GuildStanding, InitResponse, ScoreCard } from '../../src/shared/api';
import type { RaceController, RaceState } from '../../src/client/game/race';

export const BOARD: BoardRow[] = [
  { rank: 1, name: 'cogwright_mira', total: 786, ms: 31_400 },
  { rank: 2, name: 'tick_and_tock', total: 771, ms: 36_900, guild: 'brass' },
  { rank: 3, name: 'the_long_spring', total: 748, ms: 41_200, guild: 'teal' },
  { rank: 4, name: 'pendulum_pete', total: 733, ms: 47_050 },
  { rank: 5, name: 'a_very_long_reddit_name', total: 702, ms: 58_300, guild: 'lamplight' },
  { rank: 6, name: 'oilcan_otto', total: 688, ms: 63_100 },
  { rank: 7, name: 'winder_wendy', total: 640, ms: 91_000 },
];

export interface InitOptions {
  loggedIn?: boolean;
  flairOn?: boolean;
  /** The UTC day of the race post (default Monday 2026-12-07; Friday is 2026-12-11, Saturday 2026-12-12). */
  day?: string;
  guild?: Guild;
  guilds?: GuildStanding[];
  rankedDone?: boolean;
  saboteurCredit?: string;
}

export function makeInit(opts: InitOptions = {}): InitResponse {
  const loggedIn = opts.loggedIn ?? true;
  const day = opts.day ?? '2026-12-07';
  return {
    today: day,
    postDay: day,
    postKind: 'race',
    challenge: {
      day,
      seasonDay: 12,
      machine: 'music_box',
      letter: { sender: 'Mira', message: 'It plays! But only for a moment, then it sighs and stops. Is it tired?' },
      faultySocket: 'SOCKET_spring',
      faultyPartId: 'spring_worn',
      unlocked: ['SOCKET_spring'],
      tray: [
        { partId: 'spring_a', quantity: 1 },
        { partId: 'spring_b', quantity: 1 },
      ],
      symptom: { kind: 'short_runtime', seconds: 6 },
    },
    user: loggedIn ? { name: 'gearhand', rankedDone: opts.rankedDone ?? false, streak: 3, best: 702, flairOn: opts.flairOn ?? false, ...(opts.guild ? { guild: opts.guild } : {}) } : null,
    live: { racers: 37, bestMs: 31_400 },
    board: BOARD,
    ...(opts.guilds ? { guilds: opts.guilds } : {}),
    ...(opts.saboteurCredit ? { isSaboteurDay: true, saboteurCredit: opts.saboteurCredit } : {}),
  };
}

export const CARD: ScoreCard = {
  fix: 300,
  speed: 212,
  precision: 140,
  thrift: 90,
  total: 742,
  ms: 41_230,
  ranked: true,
  practice: false,
  rank: 4,
};

export const PRACTICE_CARD: ScoreCard = { ...CARD, ranked: false, practice: true, rank: undefined };

export const state = (over: Partial<RaceState> = {}): RaceState => ({
  phase: 'fixing',
  elapsedMs: 41_000,
  status: null,
  canFinish: false,
  xray: false,
  ranked: true,
  ...over,
});

/** A controller that records its calls and walks the phases the way the real one will: Run goes `running`, then `runsTrue`. */
export interface FakeController extends RaceController {
  calls: string[];
  set(next: Partial<RaceState>): void;
  current(): RaceState;
}

export function fakeController(initial: Partial<RaceState> = {}, opts: { runMs?: number; card?: ScoreCard; p1?: boolean } = {}): FakeController {
  let s = state(initial);
  const subs = new Set<(s: RaceState) => void>();
  const emit = (): void => subs.forEach((cb) => cb(s));
  const set = (next: Partial<RaceState>): void => {
    s = { ...s, ...next };
    emit();
  };
  const calls: string[] = [];
  const card = opts.card ?? CARD;
  const p1: Partial<RaceController> =
    opts.p1 === false
      ? {}
      : {
          replay(actions) {
            calls.push(`replay:${actions.length}`);
            set({ replayState: { playing: true, done: false, t: 0, durationMs: 31_400 } });
          },
          stopReplay() {
            calls.push('stopReplay');
            set({ replayState: undefined });
          },
          async seeTown() {
            calls.push('seeTown');
            set({ townPhase: 'loading' });
            await Promise.resolve();
            set({ townPhase: 'open' });
          },
          leaveTown() {
            calls.push('leaveTown');
            set({ townPhase: 'closed' });
          },
          armDecor(item) {
            calls.push(`armDecor:${item}`);
            set({ armedDecor: item });
          },
          placeDecor(anchor, item) {
            calls.push(`placeDecor:${anchor}:${item}`);
            const decor = { ...(s.decor ?? {}) };
            if (item === null) delete decor[anchor];
            else decor[anchor] = item;
            set({ decor, armedDecor: null });
            return true;
          },
          viewBuild(build) {
            calls.push(`viewBuild:${Object.keys(build).join(',')}`);
            set({ viewing: true });
            return Promise.resolve(true);
          },
          endView() {
            calls.push('endView');
            set({ viewing: false });
          },
        };
  return {
    ...p1,
    calls,
    set,
    current: () => s,
    onState(cb) {
      subs.add(cb);
      cb(s);
      return () => subs.delete(cb);
    },
    run() {
      calls.push('run');
      set({ phase: 'running' });
      setTimeout(() => set({ phase: 'runsTrue', status: 'runs', canFinish: true }), opts.runMs ?? 600);
    },
    toggleXray() {
      calls.push('xray');
      set({ xray: !s.xray });
    },
    helper() {
      calls.push('helper');
    },
    finish() {
      calls.push('finish');
      return new Promise((resolve) =>
        setTimeout(() => {
          set({ phase: 'finished', card });
          resolve(card);
        }, 250)
      );
    },
    practiceAgain() {
      calls.push('practiceAgain');
      set({ phase: 'fixing', status: null, canFinish: false, card: undefined, ranked: false });
    },
  };
}
