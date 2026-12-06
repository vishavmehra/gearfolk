import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, GazetteResponse, RibbonResponse, RibbonsResponse, ScoreCard } from '../../src/shared/api';
import { closeDay } from '../../src/server/core/close';
import { RIBBON_POINTS, ribbonPoints } from '../../src/server/core/ribbons';
import { flourishAnchors } from '../../src/shared/race';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, login, logout, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const give = (n: number, n2: number, on = true, day = DAY) => {
  login(n);
  return call<RibbonResponse & ErrorResponse>('POST', '/api/ribbon', { day, id: uidOf(n2), on });
};
const gallery = (n: number) => {
  login(n);
  return call<RibbonsResponse & ErrorResponse>('GET', `/api/ribbons?day=${DAY}`);
};

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
  for (let n = 1; n <= 5; n++) await playRanked(n, 20_000 + n * 1000, n === 2 ? { decor: { [flourishAnchors('belfry')[0]!]: 'bell' } } : {});
});
afterEach(() => vi.useRealTimers());

describe('the ribbons gallery (P1.3)', () => {
  it('is for finishers only, because the cards show the builds', async () => {
    expect((await gallery(9)).status).toBe(403);
    logout();
    expect((await call('GET', `/api/ribbons?day=${DAY}`)).status).toBe(401);
    expect((await call('POST', '/api/ribbon', { day: DAY, id: uidOf(1), on: true })).status).toBe(401);
    expect((await give(9, 1)).status).toBe(403);
  });

  it('shows a sample of builds with their decor, marks the viewer\'s own and the ribbons given', async () => {
    const r = (await gallery(1)).json;
    expect(r).toMatchObject({ day: DAY, left: 3, open: true });
    expect(r.cards.map((c) => c.name)).toEqual(['player2', 'player1', 'player3', 'player4', 'player5']); // by score: player2's flourish is worth ten points
    expect(r.cards[1]).toMatchObject({ id: uidOf(1), mine: true, given: false, ribbons: 0, build: { s1: 'p_good' } });
    expect(r.cards[0]).toMatchObject({ mine: false, decor: { belfry_flourish_1: 'bell' } });
    expect(r.cards[2]!.decor).toBeUndefined();
    await give(1, 3);
    const after = (await gallery(1)).json;
    expect(after.cards.map((c) => c.name).slice(0, 2)).toEqual(['player3', 'player2']); // the most-ribboned card comes first
    expect(after.left).toBe(2);
  });

  it('gives and takes back a ribbon, never to yourself or to a stranger, and three at most', async () => {
    expect((await give(1, 2)).json).toEqual({ ribbons: 1, left: 2 });
    expect((await give(1, 2)).json).toEqual({ ribbons: 1, left: 2 }); // a double tap is not a second ribbon
    expect((await give(1, 1)).status).toBe(400);
    login(1);
    expect((await call('POST', '/api/ribbon', { day: DAY, id: 't2_ghost', on: true })).status).toBe(404);
    expect((await give(1, 3)).json).toEqual({ ribbons: 1, left: 1 });
    expect((await give(1, 4)).json).toEqual({ ribbons: 1, left: 0 });
    const over = await give(1, 5);
    expect(over.status).toBe(409);
    expect(await fake.redis.hGet(`ribv:${DAY}:${uidOf(1)}`, uidOf(5))).toBeUndefined();
    expect((await give(1, 4, false)).json).toEqual({ ribbons: 0, left: 1 });
    expect((await give(1, 4, false)).json).toEqual({ ribbons: 0, left: 1 }); // taking back twice is harmless
    expect((await give(1, 5)).json).toEqual({ ribbons: 1, left: 0 });
  });

  it('refuses a bad request', async () => {
    login(1);
    for (const body of [{}, { day: DAY, id: '', on: true }, { day: 'x', id: uidOf(2), on: true }, { day: DAY, id: uidOf(2) }, 'nonsense']) {
      expect((await call('POST', '/api/ribbon', body)).status).toBe(400);
    }
  });

  it('turns ribbons into points at the close, once, and then stops taking them', async () => {
    for (const n of [1, 3, 4]) await give(n, 2);
    await give(2, 3);
    await closeDay(DAY);
    await closeDay(DAY); // a second close adds nothing
    const run2 = JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(2)}`, 'card')) ?? '{}') as ScoreCard;
    // 300+228+100+85 + 10 style = 723, then originality 80 (its decor makes it the only one of its kind) and 15 for three ribbons
    expect(run2).toMatchObject({ ribbons: 3 * RIBBON_POINTS, originality: 80, total: 818 });
    expect(await fake.redis.hGet(`user:${uidOf(2)}`, 'seasonTotal')).toBe('818');
    const r = await give(5, 1);
    expect(r.status).toBe(409);
    expect((await gallery(5)).json.open).toBe(false);
    expect((await give(5, 1, false)).status).toBe(409);
    const g = await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`);
    expect(g.json.gazette).toBeNull(); // the close alone does not write the Gazette
  });

  it('puts the most-ribboned builds on the Gazette', async () => {
    for (const n of [1, 3, 4]) await give(n, 2);
    await give(1, 5);
    at(`${addDays(DAY, 1)}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.ribbonsPodium).toEqual([{ name: 'player2', value: 3 }, { name: 'player5', value: 1 }]);
  });

  it('worth five points a ribbon, up to fifty', () => {
    expect([0, 3, 10, 11, -2].map(ribbonPoints)).toEqual([0, 15, 50, 50, 0]);
  });
});
