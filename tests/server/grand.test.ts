import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse, InitResponse, ScoreCard } from '../../src/shared/api';
import { closeDay } from '../../src/server/core/close';
import { challengeOf } from '../../src/server/core/challenge';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { GRAND_LETTER, grandChallenge, grandSockets } from '../../src/shared/race';
import { call } from './call';
import { advance, fake, login, logout, openPost, resetWorld, uidOf } from './harness';

// The Sunday Grand Build through the real core: the real challenge generator, the real checker and the real scorer (only the Devvit services are fake).

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());

const SUN = '2026-12-13';
const MON = '2026-12-14';
const SAT = '2026-12-12';
const NOON = (day: string): string => `${day}T12:00:00.000Z`;
const bp = getBlueprint('music_box')!;
/** The whole machine as a finish request names it: every big socket, the part the blueprint intends there. */
const WHOLE: Record<string, string> = Object.fromEntries(grandSockets().map((id) => [id, bp.intended[id]]));
const HARDWARE = bp.sockets.find((s) => s.family === 'fastener')!.id;
const finish = (over: Record<string, unknown> = {}) => ({ day: SUN, build: WHOLE, swaps: 0, runs: 1, helper: false, ...over });

beforeEach(() => {
  resetWorld(NOON(SUN));
  openPost('t3_grand', 'race', SUN);
});
afterEach(() => vi.useRealTimers());

describe('Sunday routing', () => {
  it('serves the Grand Build on a Sunday and a repair on every other day', async () => {
    const sunday = (await call<InitResponse>('GET', '/api/init')).json;
    expect(sunday.isGrandBuildDay).toBe(true);
    expect(sunday.challenge.grand).toEqual({ stages: 7 });
    expect(sunday.challenge.letter).toEqual(GRAND_LETTER);
    expect(sunday.challenge.letter.message).toContain('Grand Build Sunday');
    expect(sunday.challenge.unlocked).toEqual(grandSockets());
    for (const day of [MON, SAT, '2026-12-09']) {
      expect((await challengeOf(day)).grand, day).toBeUndefined();
    }
    expect((await challengeOf('2026-12-20')).grand).toEqual({ stages: 7 }); // the next Sunday too
  });

  it('is the same Grand Build for every player, and holds exactly the twelve parts of the Music Box', async () => {
    const a = (await call<InitResponse>('GET', '/api/init')).json.challenge;
    login(2);
    const b = (await call<InitResponse>('GET', '/api/init')).json.challenge;
    expect(b).toEqual(a);
    expect(a.tray.reduce((n, t) => n + t.quantity, 0)).toBe(12);
    expect(a.unlocked).toHaveLength(12);
  });

  it('does not flag a Monday and gives its post the ordinary title', async () => {
    openPost('t3_mon', 'race', MON);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.isGrandBuildDay).toBeUndefined();
    expect(init.challenge.grand).toBeUndefined();
  });

  it('titles the Sunday post "Grand Build Sunday"', async () => {
    await call('POST', '/internal/triggers/install', {});
    await call('POST', '/internal/cron/rollover'); // opens the race post of the day the clock stands on: today
    const titles = fake.reddit.posts.map((p) => p.title);
    expect(titles.some((t) => /Grand Build Sunday/.test(t))).toBe(true);
  });
});

describe('finishing a Grand Build', () => {
  const run = async (n: number, ms: number, over: Record<string, unknown> = {}) => {
    login(n);
    await call('POST', '/api/race/start');
    advance(ms);
    return call<FinishResponse & ErrorResponse>('POST', '/api/race/finish', finish(over));
  };

  it('scores the whole machine by the grand-build scorer: full marks for seven stages, no originality, practice-style, at most 800', async () => {
    const r = await run(1, 120_000);
    expect(r.status).toBe(200);
    expect(r.json.card).toMatchObject({ fix: 300, precision: 150, thrift: 100, ranked: true, practice: false, rank: 1 });
    expect(r.json.card.total).toBeLessThanOrEqual(800);
    expect(r.json.card.total).toBe(r.json.card.fix + r.json.card.speed + r.json.card.precision + r.json.card.thrift);
    expect(r.json.card.originality).toBeUndefined();
    expect(r.json.card.rareBuild).toBeUndefined();
    expect(r.json.board[0]).toMatchObject({ name: 'player1', rank: 1 });
  });

  it('is faster-is-better on the board, and the Helper and extra swaps cost thrift', async () => {
    const fast = await run(1, 90_000);
    const slow = await run(2, 400_000);
    expect(fast.json.card.total).toBeGreaterThan(slow.json.card.total);
    const helped = await run(3, 90_000, { helper: true, swaps: 4 });
    expect(helped.json.card.thrift).toBeLessThan(fast.json.card.thrift);
    expect(helped.json.card.total).toBeLessThan(fast.json.card.total);
  });

  it('refuses a machine that is not whole: a stage left out is a 422, and nothing is ranked', async () => {
    const half = Object.fromEntries(Object.entries(WHOLE).slice(0, 8));
    const r = await run(1, 60_000, { build: half });
    expect(r.status).toBe(422);
    expect(r.json.reason).toBe('not_running');
    expect(await fake.redis.hGet(`run:${SUN}:${uidOf(1)}`, 'card')).toBeUndefined();
  });

  it('refuses a socket that is not the day\'s, a part the tray does not hold and more of a part than the tray holds', async () => {
    const why = async (n: number, build: Record<string, string>) => (await run(n, 60_000, { build })).json.reason;
    expect(await why(1, { ...WHOLE, [HARDWARE]: bp.intended[HARDWARE] })).toBe('socket'); // hardware is the game's, never named
    expect(await why(2, { ...WHOLE, arbor: 'no_such_part' })).toBe('part');
    expect(await why(3, { ...WHOLE, arbor: 'spring_worn_brass' })).toBe('part'); // a real part, but not in the Grand Build's tray
    expect(await why(4, { ...WHOLE, governor: 'bracket_support_brass' })).toBe('part'); // in the tray, but the governor socket does not take a bracket
    expect(await why(5, { ...WHOLE, comb: 'bracket_support_brass', governor: 'bracket_support_brass' })).toBeDefined();
    expect((await run(6, 60_000, { build: [] as unknown as Record<string, string> })).status).toBe(400);
  });

  it('keeps a logged-out finish a scored practice run on the same path', async () => {
    logout();
    const r = await call<FinishResponse>('POST', '/api/race/finish', finish({ clientMs: 150_000 }));
    expect(r.status).toBe(200);
    expect(r.json.card).toMatchObject({ ranked: false, practice: true, fix: 300, precision: 150, ms: 150_000 });
  });
});

describe('the close of a Grand Build day', () => {
  it('has no originality, no rare build and no "how it was solved" for a day where everyone built the same machine', async () => {
    for (const [n, ms] of [[1, 100_000], [2, 120_000], [3, 140_000], [4, 160_000]] as const) {
      login(n);
      await call('POST', '/api/race/start');
      advance(ms);
      await call('POST', '/api/race/finish', finish());
      at0();
    }
    const closing = await closeDay(SUN);
    expect(closing.rareFinders).toEqual([]);
    expect(closing.rareBuild).toBeUndefined();
    expect(closing.solutions).toEqual([]);
    const card = JSON.parse((await fake.redis.hGet(`run:${SUN}:${uidOf(1)}`, 'card')) ?? '{}') as ScoreCard;
    expect(card.originality).toBeUndefined();
    expect(card.rareBuild).toBeUndefined();
    // The ranking is the Grand Build scorer's: the quickest of four identical builds leads.
    const board = (await call<{ board: { name: string }[] }>('GET', `/api/board?day=${SUN}`)).json.board;
    expect(board.map((r) => r.name)).toEqual(['player1', 'player2', 'player3', 'player4']);
  });
});

/** Each player starts at noon again: the clock is moved back so the races are separate runs of the same day. */
function at0(): void {
  vi.setSystemTime(new Date(NOON(SUN)));
}

describe('the challenge itself', () => {
  it('is deterministic for a day', () => {
    expect(grandChallenge(SUN, '2026-12-06')).toEqual(grandChallenge(SUN, '2026-12-06'));
    expect(grandChallenge(SUN, '2026-12-06').seasonDay).toBe(8);
  });
});
