import { context, redis } from '@devvit/web/server';
import type { DayKey, Guild, GuildCup, GuildDuel, GuildResponse, GuildStanding, GuildStateResponse } from '../../shared/api';
import { dayNumber } from '../../shared/game/date';
import { GUILDS, isGuild } from '../../shared/lists';
import { ApiError } from './errors';
import { k } from './keys';
import { needUser, viewerName } from './post';
import { touch } from './store';
import { addDays, isoWeek, today, weekDays, weekday } from './time';
import { blankUser, loadUser, saveUser } from './user';

/** How many of a guild's best totals make its day (P1.4). */
export const GUILD_TOP = 10;
/** Participation: each member who finished adds this many points to the guild's day, up to the cap. */
const PER_MEMBER = 5;
const MEMBER_BONUS_CAP = 100;
/** A guild may be joined or changed once in this many days. */
const CHANGE_EVERY_DAYS = 7;

/** A guild's score for a day: the average of its top 10 totals plus a participation bonus. `top` is those totals, best first; `members` is how many finished. */
export function guildScore(top: number[], members: number): number {
  if (top.length === 0) return 0;
  const avg = top.slice(0, GUILD_TOP).reduce((a, b) => a + b, 0) / Math.min(top.length, GUILD_TOP);
  return Math.round(avg + Math.min(members * PER_MEMBER, MEMBER_BONUS_CAP));
}

/** Recomputes one guild's score for a day from its members' totals and stores it in `g:{day}`. */
export async function refreshGuildScore(day: DayKey, guild: Guild): Promise<number> {
  const [rows, members] = await Promise.all([
    redis.zRange(k.gm(day, guild), 0, GUILD_TOP - 1, { by: 'rank', reverse: true }),
    redis.zCard(k.gm(day, guild)),
  ]);
  const score = guildScore(rows.map((r) => r.score), members);
  if (members === 0) await redis.zRem(k.guildDay(day), [guild]);
  else {
    await redis.zAdd(k.guildDay(day), { member: guild, score });
    await touch(k.guildDay(day));
  }
  return score;
}

/** The day's guild table, best first. */
export async function standings(day: DayKey): Promise<GuildStanding[]> {
  const rows = (await redis.zRange(k.guildDay(day), 0, GUILDS.length - 1, { by: 'rank', reverse: true })).filter((r) => isGuild(r.member));
  const members = await Promise.all(rows.map((r) => redis.zCard(k.gm(day, r.member))));
  return rows.map((r, i) => ({ guild: r.member as Guild, score: r.score, members: members[i] ?? 0, rank: i + 1 }));
}

/** The guild ahead on a day, once any guild has scored. */
export async function leadingGuild(day: DayKey): Promise<Guild | undefined> {
  const [top] = await redis.zRange(k.guildDay(day), 0, 0, { by: 'rank', reverse: true });
  return top && isGuild(top.member) ? top.member : undefined;
}

// ---- The weekly cup (P1.5) -----------------------------------------------------------------------------------------------

/** Writes the week's totals of the week `day` is in: the sum of each guild's daily scores, recomputed from scratch so it can be repeated. */
export async function recomputeCup(day: DayKey): Promise<void> {
  const days = weekDays(day);
  const key = k.cup(isoWeek(day));
  for (const guild of GUILDS) {
    const scores = await Promise.all(days.map((d) => redis.zScore(k.guildDay(d), guild)));
    const total = scores.reduce<number>((a, s) => a + (s ?? 0), 0);
    if (total > 0) await redis.zAdd(key, { member: guild, score: total });
  }
  await touch(key);
}

async function cupTable(week: string): Promise<{ guild: Guild; total: number }[]> {
  const rows = await redis.zRange(k.cup(week), 0, GUILDS.length - 1, { by: 'rank', reverse: true });
  return rows.filter((r) => isGuild(r.member)).map((r) => ({ guild: r.member as Guild, total: r.score }));
}

/** The guild that won last week's cup and wears the crown during the week of `day`. */
export async function crownedGuild(day: DayKey): Promise<Guild | undefined> {
  return (await cupTable(isoWeek(addDays(day, -7))))[0]?.guild;
}

/** The cup table of the week of `day`, with the crown, or undefined while there is nothing to show. */
export async function cupFor(day: DayKey): Promise<GuildCup | undefined> {
  const [table, crowned] = await Promise.all([cupTable(isoWeek(day)), crownedGuild(day)]);
  if (table.length === 0 && !crowned) return undefined;
  return { week: isoWeek(day), standings: table, ...(crowned ? { crowned } : {}) };
}

// ---- Weekend duels (P2) ---------------------------------------------------------------------------------------------------

/** The three ways to pair the four guilds off; a weekend uses one, turning each week, so every guild meets every other. */
const PAIRINGS: readonly (readonly [readonly [Guild, Guild], readonly [Guild, Guild]])[] = [
  [['brass', 'walnut'], ['teal', 'lamplight']],
  [['brass', 'teal'], ['walnut', 'lamplight']],
  [['brass', 'lamplight'], ['walnut', 'teal']],
];

/**
 * The weekend duel for a Saturday or Sunday: the guild table over those two days, framed as head-to-head pairs. With a `guild` it is that guild's pair;
 * otherwise the pair with the most points between them. Undefined on a weekday or before anyone has scored. The winner appears once Sunday has closed.
 */
export async function duelFor(day: DayKey, guild?: Guild | null): Promise<GuildDuel | undefined> {
  const wd = weekday(day);
  if (wd !== 6 && wd !== 0) return undefined;
  const sat = wd === 6 ? day : addDays(day, -1);
  const sun = addDays(sat, 1);
  const score = async (g: Guild): Promise<number> =>
    ((await redis.zScore(k.guildDay(sat), g)) ?? 0) + ((await redis.zScore(k.guildDay(sun), g)) ?? 0);
  const pairs = PAIRINGS[Math.floor(dayNumber(sat) / 7) % PAIRINGS.length]!;
  const duels = await Promise.all(pairs.map(async ([a, b]) => ({ a, b, scoreA: await score(a), scoreB: await score(b) })));
  const mine = guild ? duels.find((d) => d.a === guild || d.b === guild) : undefined;
  const pick = mine ?? duels.reduce((best, d) => (d.scoreA + d.scoreB > best.scoreA + best.scoreB ? d : best));
  if (pick.scoreA + pick.scoreB === 0) return undefined;
  const over = !!(await redis.get(k.closed(sun))) || today() > sun;
  const winner = over && pick.scoreA !== pick.scoreB ? (pick.scoreA > pick.scoreB ? pick.a : pick.b) : undefined;
  return { weekend: sat, ...pick, ...(winner ? { winner } : {}) };
}

// ---- Joining (P1.4) -------------------------------------------------------------------------------------------------------

/** After a change of guild, a ranked run the player already has today moves with them, so the table is never a day behind. */
async function moveTodaysRun(uid: string, from: Guild | undefined, to: Guild | null): Promise<void> {
  const day = today();
  const total = Number(await redis.hGet(k.run(day, uid), 'total'));
  if (!(await redis.hGet(k.run(day, uid), 'finish')) || !Number.isFinite(total)) return;
  if (from) {
    await redis.zRem(k.gm(day, from), [uid]);
    await refreshGuildScore(day, from);
  }
  if (to) {
    await redis.zAdd(k.gm(day, to), { member: uid, score: total });
    await redis.hSet(k.gld(day), { [uid]: to });
    await touch(k.gm(day, to), k.gld(day));
    await refreshGuildScore(day, to);
  } else {
    await redis.hDel(k.gld(day), [uid]);
  }
}

/** `POST /api/guild`: join, switch or leave. Leaving is always free; joining or switching is allowed once a week (the first join is free). Never required to play. */
export async function setGuild(guild: unknown): Promise<GuildResponse> {
  const uid = needUser();
  if (guild !== null && !isGuild(guild)) throw new ApiError(400, 'unknown guild');
  const rec = (await loadUser(uid)) ?? blankUser(await viewerName());
  if ((rec.guild ?? null) === guild) return { guild };
  if (guild !== null && rec.guildDay && dayNumber(today()) - dayNumber(rec.guildDay) < CHANGE_EVERY_DAYS) {
    throw new ApiError(409, 'a guild can be joined or changed once a week');
  }
  await saveUser(uid, rec);
  if (guild === null) await redis.hDel(k.user(uid), ['guild']);
  else await redis.hSet(k.user(uid), { guild, guildDay: today() });
  await touch(k.user(uid));
  await moveTodaysRun(uid, rec.guild, guild);
  return { guild };
}

/** `GET /api/guild`: the table for a day (default today), the viewer's guild, the cup and the weekend duel. */
export async function guildState(day: DayKey): Promise<GuildStateResponse> {
  const uid = context.userId;
  const rec = uid ? await loadUser(uid) : null;
  const [table, cup, duel] = await Promise.all([standings(day), cupFor(day), duelFor(day, rec?.guild)]);
  return { day, guild: rec?.guild ?? null, standings: table, ...(cup ? { cup } : {}), ...(duel ? { duel } : {}) };
}
