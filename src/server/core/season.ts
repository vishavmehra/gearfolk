import { redis } from '@devvit/web/server';
import type { BoardRow, StatsResponse } from '../../shared/api';
import { isGuild } from '../../shared/lists';
import { badgesOf } from './badges';
import { k } from './keys';
import { needUser } from './post';
import { today } from './time';
import { blankUser, daysAt, loadUser } from './user';

/** The one season of the hackathon build; a second season would bump this and key `season:{S}` by it. */
export const SEASON = 1;
const BOARD_N = 10;

/** The top of the season table, best first. `ms` is 0 on these rows: the season ranks by points. */
export async function seasonBoard(n = BOARD_N): Promise<BoardRow[]> {
  const rows = await redis.zRange(k.season(SEASON), 0, n - 1, { by: 'rank', reverse: true });
  const recs = await Promise.all(rows.map((r) => redis.hGetAll(k.user(r.member))));
  return rows.map((r, i) => {
    const guild = recs[i]?.guild;
    return { rank: i + 1, name: recs[i]?.name || 'anonymous', total: Math.round(r.score), ms: 0, ...(isGuild(guild) ? { guild } : {}) };
  });
}

/** `GET /api/stats` (P1.10): the player's season, their place, the table and the last 14 days. */
export async function stats(): Promise<StatsResponse> {
  const uid = needUser();
  const rec = (await loadUser(uid)) ?? blankUser('');
  const [asc, size, board] = await Promise.all([redis.zRank(k.season(SEASON), uid), redis.zCard(k.season(SEASON)), seasonBoard()]);
  return {
    season: SEASON,
    daysRaced: rec.daysRaced,
    seasonTotal: rec.seasonTotal,
    best: rec.best,
    longestStreak: rec.longest,
    last14: [...daysAt(rec, today())].map((c) => c === '1'),
    ...(rec.daysRaced > 0 ? { average: Math.round(rec.seasonTotal / rec.daysRaced) } : {}),
    ...(asc !== undefined ? { seasonRank: size - asc } : {}),
    seasonBoard: board,
    badges: await badgesOf(uid), // the Tinkerer's cabinet (never throws)
  };
}
