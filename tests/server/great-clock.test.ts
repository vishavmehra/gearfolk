import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishResponse, GazetteResponse, InitResponse, TownResponse } from '../../src/shared/api';
import { DEFAULT_GOALS, goalsFor } from '../../src/shared/great-clock';
import type { ClockMessage } from '../../src/shared/great-clock';
import { readGreatClock, windClock } from '../../src/server/core/clock';
import { addDays } from '../../src/server/core/time';
import { call, playOn, playRanked } from './call';
import { advance, at, DAY, fake, keysWithoutTtl, login, logout, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

// DAY is Tuesday 2026-12-08, in ISO week 2026-W50 (Monday 12-07 to Sunday 12-13).
const WEEK = '2026-W50';
const SATURDAY = '2026-12-12';
const SUNDAY = '2026-12-13'; // a Grand Build day: the race mock's build does not run there, so Sunday is wound by a direct call
const MONDAY = '2026-12-14';

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

const clockOf = async () => (await call<InitResponse>('GET', '/api/init')).json.greatClock!;
const nudges = (): ClockMessage[] => fake.realtime.sent.map((s) => s.msg as ClockMessage).filter((m) => m.type === 'clock');

describe('the Great Clock: winding (lane GC)', () => {
  it('starts every week at nothing, with the default goals when the town has no history', async () => {
    logout();
    expect(await clockOf()).toEqual({ week: WEEK, turns: 0, goals: [...DEFAULT_GOALS], milestone: 0 });
    expect((await call<TownResponse>('GET', '/api/town')).json.greatClock).toEqual(await clockOf());
    expect(fake.redis.keys().some((k) => k.startsWith('gc:'))).toBe(false); // a read writes nothing
  });

  it('is wound one turn by each ranked finish, and the card, the init and the town all say so', async () => {
    const first = await playRanked(1, 20_000);
    expect(first.json.card.greatClock).toMatchObject({ week: WEEK, turns: 1, milestone: 0 });
    const second = await playRanked(2, 25_000);
    expect(second.json.card.greatClock?.turns).toBe(2);
    login(3);
    expect(await clockOf()).toMatchObject({ turns: 2 });
    expect((await call<InitResponse>('GET', '/api/init')).json.town?.greatClock?.turns).toBe(2);
    expect((await call<TownResponse>('GET', '/api/town')).json.greatClock?.turns).toBe(2);
  });

  it('winds once per player per day: a repeated finish, a retry and a direct call add nothing', async () => {
    const run = await playRanked(1, 20_000);
    const again = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: 'p_good' }, swaps: 0, runs: 0, helper: false });
    expect(again.json.card.greatClock?.turns).toBe(1); // the stored card comes back, with the clock as it stands
    expect(run.json.card.greatClock?.turns).toBe(1);
    expect((await windClock(DAY, 't2_user1')).turns).toBe(1);
    expect((await windClock(DAY, 't2_user1')).turns).toBe(1);
    expect((await readGreatClock(DAY)).turns).toBe(1);
  });

  it('does not wind for a practice run or a logged-out viewer', async () => {
    logout();
    const practice = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: 'p_good' }, swaps: 0, runs: 0, helper: false });
    expect(practice.json.card.practice).toBe(true);
    expect(practice.json.card.greatClock).toBeUndefined();
    expect((await readGreatClock(DAY)).turns).toBe(0);
  });

  it('winds again for the same player the next day, in the same week', async () => {
    await playRanked(1, 20_000);
    const next = await playOn(addDays(DAY, 1), 1, 20_000);
    expect(next.json.card.greatClock).toMatchObject({ week: WEEK, turns: 2 });
  });

  it('starts again on Monday: the week before keeps its turns, the new one is its own counter', async () => {
    await playOn(SATURDAY, 1, 20_000);
    await playOn(SATURDAY, 2, 20_000);
    expect((await readGreatClock(SATURDAY)).turns).toBe(2);
    const monday = await playOn(MONDAY, 1, 20_000);
    expect(monday.json.card.greatClock).toMatchObject({ week: '2026-W51', turns: 1, milestone: 0 });
    expect((await readGreatClock(SATURDAY)).turns).toBe(2); // the old week still reads for its own Gazette
    expect(await fake.redis.hGet('gc:2026-W51', 'turns')).toBe('1');
  });
});

describe('the Great Clock: expiry and privacy', () => {
  it('expires after the week (end of the week plus two days of grace), and holds no user id', async () => {
    await playRanked(1, 20_000);
    const week = `gc:${WEEK}`;
    const ttl = fake.redis.ttl.get(week)!;
    expect(ttl).toBe(Math.ceil((Date.parse(`${MONDAY}T00:00:00Z`) - Date.now()) / 1000) + 2 * 86_400);
    expect(ttl).toBeLessThanOrEqual(9 * 86_400);
    expect(keysWithoutTtl()).toEqual([]);
    expect(JSON.stringify(await fake.redis.hGetAll(week))).not.toContain('t2_');
  });

  it('keeps the counter of a Sunday readable for the Gazette that is written after midnight', async () => {
    at(`${SUNDAY}T12:00:00.000Z`);
    await windClock(SUNDAY, 't2_user1');
    at(`${MONDAY}T00:00:30.000Z`);
    expect((await readGreatClock(SUNDAY)).turns).toBe(1);
    expect(fake.redis.ttl.get(`gc:${WEEK}`)! * 1000).toBeGreaterThan(Date.parse(`${MONDAY}T00:01:00Z`) - Date.parse(`${SUNDAY}T12:00:00Z`));
  });
});

describe('the Great Clock: milestones', () => {
  const seed = (turns: number, goals: readonly number[] = DEFAULT_GOALS) => fake.redis.hSet(`gc:${WEEK}`, { turns: String(turns), goals: JSON.stringify(goals) });

  it.each([
    [24, 1, 25, 1],
    [74, 2, 75, 2],
    [149, 3, 150, 3],
  ])('reaches milestone %i->%i on turn %i with one realtime nudge, and no more for the turns after it', async (before, _n, turn, milestone) => {
    await seed(before);
    const crossing = await playRanked(1, 20_000);
    expect(crossing.json.card.greatClock).toMatchObject({ turns: turn, milestone });
    const sent = nudges();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.clock).toMatchObject({ turns: turn, milestone });
    expect(fake.realtime.sent.find((s) => (s.msg as ClockMessage).type === 'clock')?.channel).toBe(`race_${DAY.replaceAll('-', '_')}`);
    await playRanked(2, 20_000);
    expect(nudges()).toHaveLength(1);
  });

  it('sends nothing for a turn that is not a goal, and a failed send never fails the finish', async () => {
    await seed(10);
    await playRanked(1, 20_000);
    expect(nudges()).toHaveLength(0);
    await seed(74);
    fake.realtime.send.mockRejectedValueOnce(new Error('realtime down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = await playRanked(2, 20_000);
    expect(run.status).toBe(200);
    expect(run.json.card.greatClock?.milestone).toBe(2);
  });

  it('keeps counting past the last goal', async () => {
    await seed(150);
    const run = await playRanked(1, 20_000);
    expect(run.json.card.greatClock).toMatchObject({ turns: 151, milestone: 3 });
    expect(nudges()).toHaveLength(0);
  });

  it('scales the goals with last week\'s turnout and keeps them for the week once the clock is wound', async () => {
    for (const [i, d] of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].entries()) await fake.redis.hSet(`stats:${d}`, { racers: String(i < 5 ? 7 : 0) });
    logout();
    expect((await clockOf()).goals).toEqual([...goalsFor(35)]); // 5 days of 7 finishers
    expect(goalsFor(35)).toEqual([10, 35, 70]);
    await playRanked(1, 20_000);
    await fake.redis.hSet('stats:2026-11-30', { racers: '700' });
    login(2);
    expect((await clockOf()).goals).toEqual([10, 35, 70]);
  });
});

describe('the Great Clock: goals', () => {
  it('gives the default goals for no history and for 75 turns, and a finish line even to a very quiet town', () => {
    expect(goalsFor(0)).toEqual([25, 75, 150]);
    expect(goalsFor(75)).toEqual([25, 75, 150]);
    expect(goalsFor(3)).toEqual([5, 15, 30]);
    expect(goalsFor(2_000)).toEqual([665, 2_000, 4_000]);
    for (const n of [0, 1, 7, 21, 74, 300, 9_999]) {
      const g = goalsFor(n);
      expect(g[0]).toBeLessThan(g[1]);
      expect(g[1]).toBeLessThan(g[2]);
    }
  });
});

describe('the Great Clock: the Gazette', () => {
  const rollover = async (): Promise<void> => {
    at(`${addDays(DAY, 1)}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
  };

  it('carries the clock of the day\'s week and a line in the Markdown fallback', async () => {
    await playRanked(1, 20_000);
    await playRanked(2, 25_000);
    await rollover();
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.greatClock).toMatchObject({ week: WEEK, turns: 2, milestone: 0 });
    const posted = fake.reddit.posts.find((p) => p.postData?.kind === 'gazette')!;
    expect(posted.textFallback?.text).toContain('**The Great Clock:** The Great Clock stood at 2 of 25 turns this week.');
    expect(posted.textFallback?.text).not.toMatch(/https?:|\]\(|www\./);
  });

  it('says nothing about the clock on a day nobody wound it', async () => {
    await rollover();
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.greatClock).toBeUndefined();
    const posted = fake.reddit.posts.find((p) => p.postData?.kind === 'gazette');
    expect(posted?.textFallback?.text ?? '').not.toContain('Great Clock');
  });

  it('survives the new day: the clock is still there to read after the close', async () => {
    await playRanked(1, 20_000);
    advance(1000);
    await rollover();
    expect((await readGreatClock(DAY)).turns).toBe(1);
  });
});
