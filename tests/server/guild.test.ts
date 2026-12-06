import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardResponse, ErrorResponse, FlairResponse, GuildResponse, GuildStateResponse, InitResponse } from '../../src/shared/api';
import { closeDay } from '../../src/server/core/close';
import { buildGazette } from '../../src/server/core/gazette';
import { guildScore } from '../../src/server/core/guild';
import { addDays, isoWeek, weekDays } from '../../src/server/core/time';
import { call, playOn, playRanked } from './call';
import { at, DAY, fake, login, logout, NEAR_PART, openPost, resetWorld, uidOf, useNearTray } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const join = async (n: number, guild: string | null) => {
  login(n);
  return call<GuildResponse & ErrorResponse>('POST', '/api/guild', { guild });
};
/** Player `n` joins a guild (when given) and races `ms` on the post's day. */
const race = async (n: number, guild: string | null, ms: number) => {
  if (guild) await join(n, guild);
  return playRanked(n, ms);
};

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the weeks', () => {
  it('numbers ISO weeks Monday to Sunday, across the year end', () => {
    expect(isoWeek(DAY)).toBe('2026-W50');
    expect(isoWeek('2026-12-13')).toBe('2026-W50');
    expect(isoWeek('2026-12-14')).toBe('2026-W51');
    expect(isoWeek('2027-01-01')).toBe('2026-W53');
    expect(isoWeek('2024-12-30')).toBe('2025-W01');
    expect(isoWeek('2021-01-03')).toBe('2020-W53');
    expect(weekDays('2026-12-13')[0]).toBe('2026-12-07');
    expect(weekDays(DAY)).toHaveLength(7);
  });
});

describe('guild score (P1.4)', () => {
  it('is the average of the top 10 totals plus a participation bonus, capped', () => {
    expect(guildScore([], 0)).toBe(0);
    expect(guildScore([100, 80, 60], 3)).toBe(95); // 80 + 15
    expect(guildScore([600, 600, 600, 600, 600, 600, 600, 600, 600, 600], 14)).toBe(670); // 14 members: 70
    expect(guildScore([500], 40)).toBe(600); // the bonus stops at 100
    expect(guildScore([1000, 0], 2)).toBe(510);
  });
});

describe('POST /api/guild', () => {
  it('lets a player join, leave at any time, and join or switch once a week', async () => {
    expect((await join(1, 'brass')).json).toEqual({ guild: 'brass' });
    expect((await join(1, 'brass')).status).toBe(200); // the same guild again is a no-op
    expect((await join(1, 'teal')).status).toBe(409);
    expect((await join(1, null)).json).toEqual({ guild: null });
    expect((await join(1, 'teal')).status).toBe(409); // leaving does not reset the week
    at(`${addDays(DAY, 6)}T12:00:00.000Z`);
    expect((await join(1, 'teal')).status).toBe(409);
    at(`${addDays(DAY, 7)}T12:00:00.000Z`);
    expect((await join(1, 'teal')).json).toEqual({ guild: 'teal' });
    expect(await fake.redis.hGet(`user:${uidOf(1)}`, 'guild')).toBe('teal');
  });

  it('refuses an unknown guild, a missing body and a logged-out player, and gates nothing', async () => {
    expect((await join(1, 'purple')).status).toBe(400);
    login(1);
    expect((await call('POST', '/api/guild', 'nonsense')).status).toBe(400);
    logout();
    expect((await call('POST', '/api/guild', { guild: 'teal' })).status).toBe(401);
    expect((await playRanked(2, 20_000)).status).toBe(200); // never joining a guild never blocks a race
  });
});

describe('the day\'s table (P1.4)', () => {
  it('scores each guild, orders them, and puts the guild on the board rows and the live line', async () => {
    await race(1, 'brass', 20_000); // 715
    await race(2, 'brass', 21_000); // 714
    await race(3, 'teal', 22_000); // 713
    await race(4, null, 23_000); // no guild: not in the table
    login(4);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.guilds).toEqual([
      { guild: 'brass', score: 725, members: 2, rank: 1 }, // (715 + 714) / 2 + 2 x 5
      { guild: 'teal', score: 718, members: 1, rank: 2 },
    ]);
    expect(init.live.leadingGuild).toBe('brass');
    expect(init.board.map((r) => r.guild)).toEqual(['brass', 'brass', 'teal', undefined]);
    const b = (await call<BoardResponse>('GET', '/api/board')).json;
    expect(b.board[0]!.guild).toBe('brass');
    login(3);
    expect(((await call<BoardResponse>('GET', '/api/board')).json.me)?.guild).toBe('teal');
    expect(init.user?.guild).toBeUndefined();
    expect(fake.realtime.sent.at(-1)?.msg).toMatchObject({ live: { leadingGuild: expect.any(String) } });
  });

  it('counts a run the player already has when they join afterwards, and takes it away when they leave', async () => {
    await race(1, null, 20_000);
    await join(1, 'walnut');
    expect((await call<GuildStateResponse>('GET', '/api/guild')).json.standings).toEqual([{ guild: 'walnut', score: 720, members: 1, rank: 1 }]);
    expect(((await call<BoardResponse>('GET', '/api/board')).json.board[0])?.guild).toBe('walnut');
    await join(1, null);
    expect((await call<GuildStateResponse>('GET', '/api/guild')).json.standings).toEqual([]);
    expect(((await call<BoardResponse>('GET', '/api/board')).json.board[0])?.guild).toBeUndefined();
  });

  it('answers GET /api/guild for a logged-out viewer and for another day', async () => {
    await race(1, 'brass', 20_000);
    logout();
    const r = (await call<GuildStateResponse>('GET', '/api/guild')).json;
    expect(r).toMatchObject({ day: DAY, guild: null, standings: [{ guild: 'brass', rank: 1 }] });
    expect(r.duel).toBeUndefined(); // a Tuesday
    expect((await call<GuildStateResponse>('GET', `/api/guild?day=${addDays(DAY, -1)}`)).json.standings).toEqual([]);
    expect((await call('GET', '/api/guild?day=bad')).status).toBe(400);
    login(1);
    expect((await call<GuildStateResponse>('GET', '/api/guild')).json.guild).toBe('brass');
  });

  it('settles the table on the final totals at the close, so an original build can overtake', async () => {
    useNearTray();
    await race(1, 'brass', 20_000); // 715
    await race(2, 'brass', 21_000); // 714
    await join(3, 'teal');
    await playRanked(3, 22_000, { build: { s1: NEAR_PART } }); // 713, the only one of its build
    login(1);
    expect((await call<GuildStateResponse>('GET', '/api/guild')).json.standings.map((s) => [s.guild, s.score])).toEqual([['brass', 725], ['teal', 718]]);
    await closeDay(DAY); // originality: 33 for the two alike, 67 for the odd one out
    const after = (await call<GuildStateResponse>('GET', '/api/guild')).json.standings;
    expect(after.map((s) => [s.guild, s.score])).toEqual([['teal', 785], ['brass', 758]]);
    expect((await call<InitResponse>('GET', '/api/init')).json.live.leadingGuild).toBe('teal');
  });
});

describe('the weekly Guild Cup (P1.5)', () => {
  async function aWeekOfPlay(): Promise<void> {
    await race(1, 'brass', 20_000);
    await race(2, 'brass', 21_000);
    await race(3, 'teal', 22_000);
    await closeDay(DAY); // brass 725, teal 718
    await playOn(addDays(DAY, 1), 1, 20_000); // brass 715 + 5
    await closeDay(addDays(DAY, 1));
  }

  it('adds the daily guild scores over the week, and repeating a close does not double them', async () => {
    await aWeekOfPlay();
    await closeDay(addDays(DAY, 1));
    login(1);
    const r = (await call<GuildStateResponse>('GET', `/api/guild?day=${addDays(DAY, 1)}`)).json;
    expect(r.cup).toEqual({ week: '2026-W50', standings: [{ guild: 'brass', total: 1445 }, { guild: 'teal', total: 718 }] });
    expect(r.cup?.crowned).toBeUndefined();
  });

  it('crowns last week\'s winner on Monday, shows it in the Gazette and applies it on the next flair write', async () => {
    await aWeekOfPlay();
    const monday = '2026-12-14';
    login(1);
    await call('POST', '/api/flair', { on: false });
    at(`${monday}T09:00:00.000Z`);
    const cup = (await call<GuildStateResponse>('GET', `/api/guild?day=${monday}`)).json.cup;
    expect(cup).toEqual({ week: '2026-W51', standings: [], crowned: 'brass' });

    expect((await call<InitResponse>('GET', '/api/init')).json.user?.crowned).toBe(true);
    const on = await call<FlairResponse>('POST', '/api/flair', { on: true });
    expect(on.json.preview).toBe('Gearfolk apprentice - Guild Cup');
    expect(fake.reddit.setUserFlair).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Gearfolk apprentice - Guild Cup' }));
    login(3); // a teal player
    expect((await call<InitResponse>('GET', '/api/init')).json.user?.crowned).toBeUndefined();
    await call('POST', '/api/flair', { on: true });
    expect(fake.reddit.setUserFlair).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Gearfolk apprentice' }));

    // the next ranked finish rewrites the flair with the crown (lazily: nothing was written for the crown on Monday's rollover)
    await playOn(monday, 1, 20_000);
    expect(fake.reddit.setUserFlair).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Gearfolk 1-day streak - Guild Cup' }));
    const g = await buildGazette(monday);
    expect(g.cup?.crowned).toBe('brass');
  });
});

describe('weekend duels (P2)', () => {
  const SAT = '2026-12-12';
  const SUN = '2026-12-13';

  it('frames the guild table as a head to head over Saturday and Sunday and names the winner once Sunday has closed', async () => {
    const guilds = ['brass', 'walnut', 'teal', 'lamplight'];
    for (const [i, g] of guilds.entries()) await join(i + 1, g);
    for (const [i] of guilds.entries()) await playOn(SAT, i + 1, 20_000 + i * 1000);
    await closeDay(SAT);
    login(1);
    const sat = (await call<GuildStateResponse>('GET', `/api/guild?day=${SAT}`)).json;
    expect(sat.duel).toMatchObject({ weekend: SAT });
    const duel = sat.duel!;
    expect(duel.a).not.toBe(duel.b);
    expect([duel.a, duel.b]).toContain('brass'); // the viewer's own pair
    expect(duel.winner).toBeUndefined();
    const score = (g: string) => sat.standings.find((s) => s.guild === g)!.score;
    expect(duel.scoreA).toBe(score(duel.a));

    for (const [i] of guilds.entries()) await playOn(SUN, i + 1, i === 0 ? 20_000 : 90_000);
    login(1);
    const before = (await call<GuildStateResponse>('GET', `/api/guild?day=${SUN}`)).json.duel!;
    expect(before.weekend).toBe(SAT);
    expect(before.winner).toBeUndefined();
    await closeDay(SUN);
    const after = (await call<GuildStateResponse>('GET', `/api/guild?day=${SUN}`)).json.duel!;
    expect(after.winner).toBe(after.scoreA > after.scoreB ? after.a : after.b);
    expect(after.scoreA).toBeGreaterThan(before.scoreA - 1);
    expect((await buildGazette(SUN)).duel?.winner).toBe(after.winner);
    logout();
    expect((await call<GuildStateResponse>('GET', `/api/guild?day=${SUN}`)).json.duel).toBeDefined(); // the headline duel for a viewer with no guild
  });

  it('has no duel on a weekday or before anyone has scored', async () => {
    login(1);
    expect((await call<GuildStateResponse>('GET', `/api/guild?day=${SAT}`)).json.duel).toBeUndefined();
    expect((await call<GuildStateResponse>('GET', `/api/guild?day=${DAY}`)).json.duel).toBeUndefined();
  });
});
