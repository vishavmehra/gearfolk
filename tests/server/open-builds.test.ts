import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishResponse, GazetteData, GazetteResponse, ScoreCard, StatsResponse } from '../../src/shared/api';
import { closeDay } from '../../src/server/core/close';
import { addDays } from '../../src/server/core/time';
import { flourishAnchors } from '../../src/shared/race';
import { call, playRanked } from './call';
import { at, DAY, fake, GOOD_PART, login, logout, NEAR_PART, openPost, resetWorld, uidOf, useNearTray } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const MIDNIGHT = `${addDays(DAY, 1)}T00:00:00.000Z`;
const anchors = flourishAnchors('belfry');

beforeEach(async () => {
  resetWorld();
  useNearTray();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the card of a finish (P1.1, P1.2)', () => {
  it('says whether the fix is the intended part or a near one', async () => {
    expect((await playRanked(1, 20_000)).json.card.fixClass).toBe('exact');
    expect((await playRanked(2, 20_000, { build: { s1: NEAR_PART } })).json.card.fixClass).toBe('near');
  });

  it('counts the style points of the flourishes in the total from the finish and keeps them with the run', async () => {
    const decor = { [anchors[0]!]: 'bell', [anchors[1]!]: 'lamp' };
    const r = await playRanked(1, 20_000, { decor });
    expect(r.json.card).toMatchObject({ flourish: 20, total: 735 });
    expect(JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'decor')) ?? '{}')).toEqual(decor);
    expect((await playRanked(2, 20_000)).json.card.flourish).toBeUndefined();
  });

  it('refuses decor that is not on the machine\'s anchors or not on the list, and leaves the run open to finish again', async () => {
    login(1);
    await call('POST', '/api/race/start');
    const bad = await call('POST', '/api/race/finish', { day: DAY, build: { s1: GOOD_PART }, swaps: 0, runs: 0, helper: false, decor: { carousel_flourish_1: 'bell' } });
    expect(bad.status).toBe(400);
    const badItem = await call('POST', '/api/race/finish', { day: DAY, build: { s1: GOOD_PART }, swaps: 0, runs: 0, helper: false, decor: { [anchors[0]!]: 'a typed note' } });
    expect(badItem.status).toBe(400);
    expect(await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'finish')).toBeUndefined();
    const ok = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: GOOD_PART }, swaps: 0, runs: 0, helper: false, decor: { [anchors[0]!]: 'bell' } });
    expect(ok.status).toBe(200);
  });

  it('counts fingerprints for ranked runs only and shows a provisional originality and rare flag', async () => {
    const first = await playRanked(1, 20_000);
    expect(first.json.card).toMatchObject({ originality: 0 });
    expect(first.json.card.rareBuild).toBeUndefined();
    await playRanked(2, 21_000);
    const third = await playRanked(3, 22_000, { build: { s1: NEAR_PART } });
    expect(third.json.card).toMatchObject({ originality: 67, rareBuild: true }); // 1 of 3 shares its build
    const fp = await fake.redis.hGetAll(`fp:${DAY}`);
    expect(fp).toEqual({ 's1=p_good': '2', 's1=p_near': '1' });
    // a practice run (logged out) changes nothing
    logout();
    await call('POST', '/api/race/finish', { day: DAY, build: { s1: NEAR_PART }, swaps: 0, runs: 0, helper: false });
    expect(await fake.redis.hGetAll(`fp:${DAY}`)).toEqual(fp);
  });

  it('shows the practice card the style points and the class too', async () => {
    logout();
    const r = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: NEAR_PART }, swaps: 0, runs: 0, helper: false, decor: { [anchors[2]!]: 'bow' } });
    expect(r.json.card).toMatchObject({ practice: true, ranked: false, fixClass: 'near', flourish: 10 });
    expect(r.json.card.originality).toBeUndefined();
  });
});

describe('the close: originality (P1.1) and how the subreddit solved it (P1.13)', () => {
  async function fourPlayers(): Promise<void> {
    await playRanked(1, 20_000);
    await playRanked(2, 21_000);
    await playRanked(3, 22_000);
    await playRanked(4, 30_000, { build: { s1: NEAR_PART } });
  }
  const card = async (n: number): Promise<ScoreCard> => JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(n)}`, 'card')) ?? '{}') as ScoreCard;

  it('adds the final originality to the total, the board and the season, and the rare build leads', async () => {
    await fourPlayers();
    expect((await card(4)).total).toBe(705); // before the close: no originality in the total
    await closeDay(DAY);
    expect(await card(1)).toMatchObject({ originality: 25, total: 740 });
    expect(await card(4)).toMatchObject({ originality: 75, total: 780, rareBuild: true });
    const board = (await call<{ board: { name: string; total: number }[] }>('GET', `/api/board?day=${DAY}`)).json.board;
    expect(board.map((r) => [r.name, r.total])).toEqual([['player4', 780], ['player1', 740], ['player2', 739], ['player3', 738]]);
    login(4);
    const s = (await call<StatsResponse>('GET', '/api/stats')).json;
    expect(s).toMatchObject({ seasonTotal: 780, best: 780, seasonRank: 1 });
    expect(await fake.redis.hGet('user:' + uidOf(4), 'seasonTotal')).toBe('780');
    // a repeated finish after the close returns the final card
    const again = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: GOOD_PART }, swaps: 0, runs: 0, helper: false });
    expect(again.json.card).toMatchObject({ originality: 75, total: 780, rank: 1 });
  });

  it('can be repeated: closing a day twice changes nothing', async () => {
    await fourPlayers();
    await closeDay(DAY);
    const snap = () => JSON.stringify([[...fake.redis.hashes], [...fake.redis.zsets]].map((m) => m.map(([k, v]) => [k, [...v]])));
    const before = snap();
    await closeDay(DAY);
    expect(snap().replace(/"closed:[^"]*"/g, '')).toBe(before.replace(/"closed:[^"]*"/g, ''));
  });

  it('puts the rare build, who found it and the shares of each part in the Gazette', async () => {
    await fourPlayers();
    at(MIDNIGHT);
    await call('POST', '/internal/cron/rollover');
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette as GazetteData;
    expect(g.rareBuild).toEqual({ name: 'player4', value: 75 });
    expect(g.rareFinders).toEqual(['player4']);
    expect(g.solutions).toEqual([
      { partId: GOOD_PART, share: 0.75, class: 'exact' },
      { partId: NEAR_PART, share: 0.25, class: 'near' },
    ]);
    expect(g.podium[0]).toMatchObject({ name: 'player4', total: 780 });
    const md = fake.reddit.posts.find((p) => p.postData?.kind === 'gazette')!.textFallback!.text;
    expect(md).toContain('**Rare build:** player4');
    expect(md).toContain('| 1 | player4 | 780 |');
  });

  it('closes a quiet day and a day with a lone finisher without a rare build', async () => {
    expect(await closeDay(DAY)).toEqual({ rareFinders: [], solutions: [], badges: [], ribbonsPodium: [] });
    await playRanked(1, 20_000);
    const c = await closeDay(DAY);
    expect(c.rareBuild).toBeUndefined();
    expect(await card(1)).toMatchObject({ originality: 0, total: 715 });
  });
});
