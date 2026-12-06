import { realtime, redis } from '@devvit/web/server';
import type { JsonValue } from '@devvit/web/shared';
import type { BoardRow, DayKey, FinishMessage, Live } from '../../shared/api';
import { raceChannel } from '../../shared/channel';
import { leadingGuild } from './guild';
import { k } from './keys';
import { now } from './time';
import { isGuild } from '../../shared/lists';

/** Rows shown on init, after a finish and in a realtime message (the message stays well under 2 KB). */
export const TOP_N = 10;
/** Rows the Board tab asks for. */
export const BOARD_N = 25;

const SCORE_BASE = 1_000_000;
const MAX_DECISECONDS = 999_999;

/** zset score: total points first, then the faster run wins a tie (smaller time gives a bigger remainder). */
export const boardScore = (total: number, ms: number): number =>
  Math.round(total) * SCORE_BASE + (MAX_DECISECONDS - Math.min(Math.floor(ms / 100), MAX_DECISECONDS));

/** The best rows of a day, highest total first. */
export async function readBoard(day: DayKey, n: number): Promise<BoardRow[]> {
  const rows = await redis.zRange(k.lb(day), 0, n - 1, { by: 'rank', reverse: true });
  if (rows.length === 0) return [];
  const uids = rows.map((r) => r.member);
  const [names, mss, guilds] = await Promise.all([redis.hMGet(k.names(day), uids), redis.hMGet(k.ms(day), uids), redis.hMGet(k.gld(day), uids)]);
  return rows.map((r, i) => {
    const guild = guilds[i];
    return {
      rank: i + 1,
      name: names[i] ?? 'anonymous',
      total: Math.floor(r.score / SCORE_BASE),
      ms: Number(mss[i] ?? 0),
      ...(isGuild(guild) ? { guild } : {}),
    };
  });
}

/** One player's own row on the day's board, or undefined when they have no ranked run that day. */
export async function readRow(day: DayKey, uid: string): Promise<BoardRow | undefined> {
  const [score, rank, name, ms, guild] = await Promise.all([
    redis.zScore(k.lb(day), uid),
    rankOf(day, uid),
    redis.hGet(k.names(day), uid),
    redis.hGet(k.ms(day), uid),
    redis.hGet(k.gld(day), uid),
  ]);
  if (score === undefined || rank === undefined) return undefined;
  return { rank, name: name ?? 'anonymous', total: Math.floor(score / SCORE_BASE), ms: Number(ms ?? 0), ...(isGuild(guild) ? { guild } : {}) };
}

/** A player's place on the day's board (1 is the top), or undefined when they have no ranked run. */
export async function rankOf(day: DayKey, uid: string): Promise<number | undefined> {
  const asc = await redis.zRank(k.lb(day), uid);
  if (asc === undefined) return undefined;
  return (await redis.zCard(k.lb(day))) - asc;
}

/** The live line: finishers so far, the fastest finish and the guild ahead. */
export async function readLive(day: DayKey): Promise<Live> {
  const [s, leading] = await Promise.all([redis.hGetAll(k.stats(day)), leadingGuild(day)]);
  return { racers: Number(s.racers ?? 0), bestMs: s.bestMs === undefined ? null : Number(s.bestMs), ...(leading ? { leadingGuild: leading } : {}) };
}

/**
 * Sends the board to the day's channel at most once a second; a skipped send is harmless because clients poll `/api/board`.
 * ponytail: read-then-write gate, so two simultaneous finishes can both send; the platform allows 100 a second, so it is only a courtesy.
 */
export async function publish(day: DayKey, top: BoardRow[], live: Live): Promise<boolean> {
  const t = now();
  const last = Number((await redis.hGet(k.cfg, 'rt:last')) ?? 0);
  if (t - last < 1000) return false;
  await redis.hSet(k.cfg, { 'rt:last': String(t) });
  const msg: FinishMessage = { type: 'finish', live, top };
  try {
    await realtime.send(raceChannel(day), msg as unknown as JsonValue);
  } catch (e) {
    console.error('realtime send failed', e); // never fail a finish over a broadcast
    return false;
  }
  return true;
}
