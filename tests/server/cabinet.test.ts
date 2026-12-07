import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishResponse, StatsResponse } from '../../src/shared/api';
import { award, awardAtClose, badgesOf, SWIFT_MS } from '../../src/server/core/badges';
import { closeDay } from '../../src/server/core/close';
import { TTL_USER } from '../../src/server/core/keys';
import { CABINET_BADGES, isCabinetBadgeId } from '../../src/shared/badges';
import type { CabinetBadgeId } from '../../src/shared/badges';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { TOCKTON_MACHINE_IDS as MACHINE_IDS } from '../../src/shared/game/content'; // the six of Tockton (a Saltwind machine would earn its own badge)
import { grandSockets } from '../../src/shared/race';
import { call, playOn, playRanked } from './call';
import { advance, at, DAY, fake, fakeChallenge, fakeRace, keysWithoutTtl, login, logout, openPost, resetWorld, uidOf } from './harness';

// The Tinkerer's cabinet through the real routes: what a ranked finish earns, what the close earns, that nothing is awarded twice, and that a cabinet that
// cannot be written never costs the player their run. The race core is the fake one (tests/server/harness.ts) except for the Sunday Grand Build, which is real.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const SUN = '2026-12-13';
const SAT = '2026-12-12';
const cabinetKey = (n: number): string => `cabinet:${uidOf(n)}`;
const stats = async (n: number): Promise<StatsResponse> => {
  login(n);
  return (await call<StatsResponse>('GET', '/api/stats')).json;
};
const held = async (n: number): Promise<string[]> => Object.keys((await stats(n)).badges ?? {}).sort();
/** A player with a running streak: the record the finish reads and extends. */
const seedStreak = (n: number, streak: number, last: string): Promise<number> =>
  fake.redis.hSet(`user:${uidOf(n)}`, {
    name: `player${n}`,
    streak: String(streak),
    best: '700',
    last,
    days: '0'.repeat(14 - streak) + '1'.repeat(streak),
    flairOn: '0',
    seasonTotal: '4000',
    daysRaced: String(streak),
    longest: String(streak),
  });
const cabinetKeys = (): string[] => fake.redis.keys().filter((key) => key.startsWith('cabinet:'));
const day = (offset: number): string => new Date(Date.parse(`${DAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the catalogue', () => {
  it('holds about a dozen badges with unique ids, plain names, one-line hints and a tier', () => {
    const ids = CABINET_BADGES.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    expect(ids.length).toBeLessThanOrEqual(16);
    for (const b of CABINET_BADGES) {
      expect(b.name.length, b.id).toBeGreaterThan(2);
      expect(b.hint.length, b.id).toBeGreaterThan(20);
      expect(b.hint, b.id).not.toMatch(/https?:|\n/);
      expect([1, 2, 3], b.id).toContain(b.tier);
    }
  });

  it('names the ids the other lanes will trigger after the merge', () => {
    for (const id of ['medal-gold', 'clean-repair', 'encore', 'sharp-eye', 'great-clock']) expect(isCabinetBadgeId(id), id).toBe(true);
    expect(isCabinetBadgeId('nope')).toBe(false);
  });
});

describe('award and badgesOf', () => {
  it('awards once: a repeat is false and keeps the first day', async () => {
    expect(await award('t2_a', 'medal-gold', DAY)).toBe(true);
    expect(await award('t2_a', 'medal-gold', day(3))).toBe(false);
    expect(await badgesOf('t2_a')).toEqual({ 'medal-gold': DAY });
  });

  it('refuses an id that is not in the catalogue and a missing player, and writes nothing', async () => {
    expect(await award('t2_a', 'gold-plated' as CabinetBadgeId)).toBe(false);
    expect(await award('', 'encore')).toBe(false);
    expect(cabinetKeys()).toEqual([]);
  });

  it('reads back only catalogue ids with a real day: progress markers and junk are not badges', async () => {
    await fake.redis.hSet('cabinet:t2_a', { encore: DAY, 'm:belfry': DAY, bogus: DAY, 'sharp-eye': 'yesterday' });
    expect(await badgesOf('t2_a')).toEqual({ encore: DAY });
  });

  it('gives the cabinet its 30-day expiry on every write, so it lives while the player keeps playing', async () => {
    await award('t2_a', 'encore', DAY);
    expect(fake.redis.ttl.get('cabinet:t2_a')).toBe(TTL_USER);
    fake.redis.ttl.set('cabinet:t2_a', 5); // twenty-nine days later, say
    await award('t2_a', 'sharp-eye', day(1));
    expect(fake.redis.ttl.get('cabinet:t2_a')).toBe(TTL_USER);
    fake.redis.ttl.set('cabinet:t2_a', 5);
    await award('t2_a', 'sharp-eye', day(2)); // even a repeat that changes nothing renews it
    expect(fake.redis.ttl.get('cabinet:t2_a')).toBe(TTL_USER);
  });

  it('never throws when the store does: false, and an empty cabinet', async () => {
    vi.spyOn(fake.redis, 'hSetNX').mockRejectedValue(new Error('redis down'));
    vi.spyOn(fake.redis, 'hGetAll').mockRejectedValue(new Error('redis down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await award('t2_a', 'encore')).toBe(false);
    expect(await badgesOf('t2_a')).toEqual({});
  });

  it('still says a badge is new when only the expiry could not be set', async () => {
    vi.spyOn(fake.redis, 'expire').mockRejectedValue(new Error('redis down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await award('t2_a', 'encore', DAY)).toBe(true);
    expect(fake.redis.hashes.get('cabinet:t2_a')?.get('encore')).toBe(DAY);
  });
});

describe('what a ranked finish earns', () => {
  it('gives the first repair on the first ranked finish, in the finish response, and shows it in the cabinet', async () => {
    const r = await playRanked(1, 60_000);
    expect(r.json.newBadges).toEqual(['first-repair']);
    expect(await stats(1)).toMatchObject({ badges: { 'first-repair': DAY } });
  });

  it('says nothing new on a repeated finish and on the next day', async () => {
    await playRanked(1, 60_000);
    const again = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: 'p_good' }, swaps: 1, runs: 1, helper: false });
    expect(again.json.card.ranked).toBe(true);
    expect(again.json.newBadges).toBeUndefined();
    const next = await playOn(day(1), 1, 60_000);
    expect(next.json.newBadges).toBeUndefined();
    expect(await held(1)).toEqual(['first-repair']);
  });

  it('awards nothing for a practice run, a logged-out run or a run on a past day', async () => {
    logout();
    const out = await call<FinishResponse>('POST', '/api/race/finish', { day: DAY, build: { s1: 'p_good' }, swaps: 1, runs: 1, helper: false });
    expect(out.json.newBadges).toBeUndefined();
    openPost('t3_old', 'race', day(-1));
    login(2);
    const past = await call<FinishResponse>('POST', '/api/race/finish', { day: day(-1), build: { s1: 'p_good' }, swaps: 1, runs: 1, helper: false });
    expect(past.json.card.practice).toBe(true);
    expect(past.json.newBadges).toBeUndefined();
    expect(cabinetKeys()).toEqual([]);
  });

  it('gives Swift Hands under thirty seconds and not at thirty', async () => {
    expect((await playRanked(1, SWIFT_MS - 1_000)).json.newBadges).toEqual(['first-repair', 'swift-hands', 'medal-gold']); // a quick finish is a gold one too
    expect((await playRanked(2, SWIFT_MS)).json.newBadges).toEqual(['first-repair', 'medal-gold']);
  });

  it('gives Seven Bells when the finish makes the streak seven, and not when it makes six', async () => {
    await seedStreak(1, 5, day(-1));
    expect((await playRanked(1, 60_000)).json.newBadges).toEqual(['first-repair']); // the sixth day
    await seedStreak(2, 6, day(-1));
    expect((await playRanked(2, 60_000)).json.newBadges).toEqual(['first-repair', 'week-streak']); // the seventh
  });

  it('does not count a streak that a gap has broken', async () => {
    await seedStreak(1, 6, day(-2));
    expect((await playRanked(1, 60_000)).json.newBadges).toEqual(['first-repair']);
  });

  it('gives Salt in the Gears in a Saltwind subreddit and not in Tockton', async () => {
    expect((await playRanked(1, 60_000)).json.newBadges).toEqual(['first-repair']);
    fake.settings.values.town = 'saltwind';
    expect((await playRanked(2, 60_000)).json.newBadges).toEqual(['first-repair', 'saltwind']);
  });

  it('gives Whole Town Humming on the last machine of the town, once', async () => {
    // Monday to Saturday: six days, six machines (a Sunday is the Grand Build, which is not a repair of one of them)
    const machineOn = (d: string): string => MACHINE_IDS[(Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${DAY}T00:00:00Z`)) / 86_400_000) + 1) % MACHINE_IDS.length]!;
    fakeRace.challengeFor.mockImplementation((d, start) => ({ ...fakeChallenge(d, start), machine: machineOn(d) as never }));
    const seen: Array<readonly CabinetBadgeId[] | undefined> = [];
    for (let i = -1; i <= 4; i++) seen.push((await playOn(day(i), 1, 60_000)).json.newBadges);
    expect(seen.slice(0, -1).every((b) => !b?.includes('all-machines'))).toBe(true);
    expect(seen.at(-1)).toContain('all-machines');
    expect((await playOn(day(6), 1, 60_000)).json.newBadges).toBeUndefined(); // the next Monday repeats a machine: nothing new
  });

  it('does not count the same machine twice towards the whole town', async () => {
    for (let i = 0; i < 5; i++) await playOn(day(i * 2), 1, 60_000); // all Belfry
    expect(await held(1)).not.toContain('all-machines');
  });
});

describe('the badges of the round-4 features, wired at the finish', () => {
  const GOLD_MS = 20_000;
  const SILVER_MS = 60_000;
  const sharpPick = async (n: number, id: string): Promise<void> => {
    login(n);
    expect((await call('POST', '/api/sharp-eye', { pick: id })).status).toBe(200);
  };

  it('gives the Gold Medal for a finish at or under par, and not for a silver or a bronze one', async () => {
    const gold = await playRanked(1, GOLD_MS);
    expect(gold.json.card.medal).toBe('gold');
    expect(gold.json.newBadges).toContain('medal-gold');
    const silver = await playRanked(2, SILVER_MS);
    expect(silver.json.card.medal).toBe('silver');
    expect(silver.json.newBadges).not.toContain('medal-gold');
    expect((await playRanked(3, 400_000)).json.newBadges).not.toContain('medal-gold');
    expect(await held(1)).toContain('medal-gold');
    expect(await held(2)).not.toContain('medal-gold');
  });

  it('gives the Spotless Bench for a Clean Repair, and not for an X-ray, a Helper call or a second Run', async () => {
    const clean = await playRanked(1, SILVER_MS, { xrays: 0 });
    expect(clean.json.card.clean).toBeGreaterThan(0);
    expect(clean.json.newBadges).toEqual(['first-repair', 'clean-repair']);
    expect((await playRanked(2, SILVER_MS, { xrays: 1 })).json.newBadges).not.toContain('clean-repair');
    expect((await playRanked(3, SILVER_MS, { xrays: 0, helper: true })).json.newBadges).not.toContain('clean-repair');
    expect((await playRanked(4, SILVER_MS, { xrays: 0, runs: 2 })).json.newBadges).not.toContain('clean-repair');
    expect((await playRanked(5, SILVER_MS)).json.newBadges).not.toContain('clean-repair'); // no report, no bonus
    expect(await held(1)).toContain('clean-repair');
    expect(await held(2)).not.toContain('clean-repair');
  });

  it('gives Sharp Eye for the right call and not for a wrong one or no guess', async () => {
    await sharpPick(1, 's1');
    const right = await playRanked(1, SILVER_MS);
    expect(right.json.card.sharpEye).toMatchObject({ called: true });
    expect(right.json.newBadges).toEqual(['first-repair', 'sharp-eye']);
    const options = ((await call<{ options: Array<{ id: string }> }>('GET', '/api/sharp-eye')).json.options ?? []).map((o) => o.id);
    await sharpPick(2, options.find((id) => id !== 's1')!);
    const wrong = await playRanked(2, SILVER_MS);
    expect(wrong.json.card.sharpEye).toMatchObject({ called: false });
    expect(wrong.json.newBadges).toEqual(['first-repair']);
    expect((await playRanked(3, SILVER_MS)).json.newBadges).toEqual(['first-repair']);
  });

  describe('the Great Clock', () => {
    const WEEK = '2026-W50';
    const seed = (turns: number): Promise<number> => fake.redis.hSet(`gc:${WEEK}`, { turns: String(turns), goals: JSON.stringify([25, 75, 150]) });

    it('goes to the finisher whose turn reaches a milestone, and to nobody before or after', async () => {
      await seed(22);
      expect((await playRanked(1, SILVER_MS)).json.newBadges).not.toContain('great-clock'); // turn 23
      expect((await playRanked(2, SILVER_MS)).json.newBadges).not.toContain('great-clock'); // turn 24
      const reaching = await playRanked(3, SILVER_MS); // turn 25
      expect(reaching.json.card.greatClock).toMatchObject({ turns: 25, milestone: 1 });
      expect(reaching.json.newBadges).toEqual(['first-repair', 'great-clock']);
      expect((await playRanked(4, SILVER_MS)).json.newBadges).not.toContain('great-clock'); // turn 26
      expect(await held(3)).toContain('great-clock');
      expect(await held(4)).not.toContain('great-clock');
    });

    it('is given at the close of the Sunday to everyone who wound the clock in a week that reached a milestone', async () => {
      await seed(22);
      for (const n of [1, 2, 3, 4]) await playRanked(n, SILVER_MS);
      await closeDay(SUN);
      for (const n of [1, 2, 3, 4]) expect(await held(n), `player ${n}`).toContain('great-clock');
      await awardAtClose(SUN); // safe to repeat
      expect((await stats(1)).badges?.['great-clock']).toBe(SUN);
    });

    it('is given to nobody at the close of a week that reached no milestone', async () => {
      for (const n of [1, 2]) await playRanked(n, SILVER_MS); // two turns of a week that goes nowhere
      await closeDay(SUN);
      expect(await held(1)).not.toContain('great-clock');
      expect(await held(2)).not.toContain('great-clock');
    });

    it('does not fan out on a weekday', async () => {
      await seed(22);
      for (const n of [1, 2, 3]) await playRanked(n, SILVER_MS);
      await closeDay(DAY);
      expect(await held(1)).not.toContain('great-clock');
      expect(await held(3)).toContain('great-clock'); // the finisher who reached it has it from the finish
    });
  });
});

describe('the Sunday Grand Build', () => {
  it('gives Master Builder for a completed Grand Build, on the real core', async () => {
    const bp = getBlueprint('music_box')!;
    const whole: Record<string, string> = Object.fromEntries(grandSockets().map((id) => [id, bp.intended[id]!]));
    at(`${SUN}T12:00:00.000Z`);
    openPost('t3_grand', 'race', SUN);
    login(1);
    await call('POST', '/api/race/start');
    advance(120_000);
    const r = await call<FinishResponse>('POST', '/api/race/finish', { day: SUN, build: whole, swaps: 0, runs: 1, helper: false });
    expect(r.json.card.ranked).toBe(true);
    expect(r.json.newBadges).toEqual(['first-repair', 'medal-gold', 'grand-build']);
    expect(Object.keys(fake.redis.hashes.get(cabinetKey(1)) ?? [])).not.toContain('m:music_box'); // a build is not a repair of the daily machine
  });
});

describe('a cabinet that fails never breaks the finish', () => {
  it('finishes, scores and ranks the run when every cabinet write throws', async () => {
    const real = fake.redis.hSetNX.bind(fake.redis);
    vi.spyOn(fake.redis, 'hSetNX').mockImplementation(async (key, field, value) => {
      if (key.startsWith('cabinet:')) throw new Error('cabinet store down');
      return real(key, field, value);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await playRanked(1, 20_000);
    expect(r.status).toBe(200);
    expect(r.json.card).toMatchObject({ ranked: true, rank: 1 });
    expect(r.json.newBadges).toBeUndefined();
    expect(r.json.board).toHaveLength(1);
    expect(Number(await fake.redis.zScore('season:1', uidOf(1)))).toBeGreaterThan(0);
  });

  it('finishes when the cabinet cannot even be read, and the season panel still loads', async () => {
    const real = fake.redis.hGetAll.bind(fake.redis);
    vi.spyOn(fake.redis, 'hGetAll').mockImplementation(async (key) => {
      if (key.startsWith('cabinet:')) throw new Error('cabinet store down');
      return real(key);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await playRanked(1, 20_000);
    expect(r.status).toBe(200);
    expect(r.json.card.ranked).toBe(true);
    const s = await stats(1);
    expect(s.daysRaced).toBe(1);
    expect(s.badges).toEqual({});
  });

  it('leaves no cabinet key without its expiry', async () => {
    await playRanked(1, 20_000);
    await playOn(day(1), 1, 60_000);
    await closeDay(DAY);
    expect(cabinetKeys().length).toBeGreaterThan(0);
    expect(keysWithoutTtl().filter((key) => key.startsWith('cabinet:'))).toEqual([]);
  });
});

describe('what the close earns', () => {
  const finishers = async (times: number[]): Promise<void> => {
    for (const [i, ms] of times.entries()) await playRanked(i + 1, ms);
  };

  it('puts the first three on the podium when three or more raced', async () => {
    await finishers([20_000, 30_000, 40_000, 50_000]);
    await closeDay(DAY);
    expect(await held(1)).toContain('podium');
    expect(await held(2)).toContain('podium');
    expect(await held(3)).toContain('podium');
    expect(await held(4)).not.toContain('podium');
  });

  it('gives no podium to a day with fewer than three finishers', async () => {
    await finishers([20_000, 30_000]);
    await closeDay(DAY);
    expect(await held(1)).not.toContain('podium');
  });

  it('is idempotent: closing twice changes nothing and keeps the first day', async () => {
    await finishers([20_000, 30_000, 40_000]);
    await closeDay(DAY);
    const before = JSON.stringify([...(fake.redis.hashes.get(cabinetKey(1)) ?? [])]);
    at(`${day(1)}T00:10:00.000Z`);
    await closeDay(DAY);
    await awardAtClose(DAY);
    expect(JSON.stringify([...(fake.redis.hashes.get(cabinetKey(1)) ?? [])])).toBe(before);
    expect((await stats(1)).badges?.podium).toBe(DAY);
  });

  it('survives a cabinet that throws while the day closes', async () => {
    await finishers([20_000, 30_000, 40_000]);
    vi.spyOn(fake.redis, 'hSetNX').mockRejectedValue(new Error('cabinet store down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(closeDay(DAY)).resolves.toMatchObject({ solutions: expect.any(Array) });
  });

  it('gives Saboteur\'s Pride to the designer of the Saturday that was chosen', async () => {
    login(1);
    await call('POST', '/api/saboteur', { design: { machine: 'belfry', socket: 's1', partId: 'p_other' } });
    login(2);
    await call('POST', '/api/saboteur', { design: { machine: 'belfry', socket: 's1', partId: 'p_bad' } });
    for (const n of [3, 4]) {
      login(n);
      await call('POST', '/api/saboteur/vote', { id: uidOf(1), on: true });
    }
    await playOn(SAT, 5, 20_000);
    at(`${SUN}T00:10:00.000Z`);
    await closeDay(SAT);
    expect(await held(1)).toEqual(['saboteur-pick']);
    expect(await held(2)).toEqual([]);
    expect(await held(5)).toContain('first-repair');
  });

  it('gives no Saboteur badge on a weekday', async () => {
    await finishers([20_000]);
    await closeDay(DAY);
    expect(await held(1)).not.toContain('saboteur-pick');
  });

  it('crowns everyone who raced for the winning guild when the week ends on Sunday', async () => {
    for (const [n, guild] of [[1, 'brass'], [2, 'brass'], [3, 'teal']] as const) {
      login(n);
      await call('POST', '/api/guild', { guild });
      await playRanked(n, 20_000 + n * 1_000);
    }
    await closeDay(DAY);
    await closeDay(SUN);
    expect(await held(1)).toContain('guild-crown');
    expect(await held(2)).toContain('guild-crown');
    expect(await held(3)).not.toContain('guild-crown');
    await closeDay(SAT);
    expect(await held(3)).not.toContain('guild-crown'); // a Saturday does not end the week
  });
});
