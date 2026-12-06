import { redis } from '@devvit/web/server';
import type { DayKey, RibbonCard, RibbonResponse, RibbonsResponse } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { RIBBONS_PER_DAY, RIBBON_MAX } from '../../shared/lists';
import { ApiError } from './errors';
import { k } from './keys';
import { needUser } from './post';
import { touch } from './store';

/** Points one ribbon is worth at the close, up to `RIBBON_MAX`. */
export const RIBBON_POINTS = 5;
const SCORE_BASE = 1_000_000;
const CARDS = 12;

/** The ribbon points a card holding `count` ribbons earns at the close (P1.3). */
export const ribbonPoints = (count: number): number => Math.min(RIBBON_MAX, Math.max(0, count) * RIBBON_POINTS);

/** The ribbons still to give: three a day, less the ones already given. */
const left = async (day: DayKey, uid: string): Promise<number> => RIBBONS_PER_DAY - Object.keys(await redis.hGetAll(k.ribv(day, uid))).length;

/** The gallery is for players who have finished that day: the cards show builds, so they would show the answer. */
async function needFinisher(day: DayKey, uid: string): Promise<void> {
  if (!(await redis.hGet(k.run(day, uid), 'finish'))) throw new ApiError(403, 'finish the repair to see the gallery');
}

/** `GET /api/ribbons`: a sample of the day's builds, the most-ribboned first, then the best scores. */
export async function ribbons(day: DayKey): Promise<RibbonsResponse> {
  const uid = needUser();
  await needFinisher(day, uid);
  const [byRibbons, byScore, given, open, remaining] = await Promise.all([
    redis.zRange(k.rib(day), 0, CARDS - 1, { by: 'rank', reverse: true }),
    redis.zRange(k.lb(day), 0, CARDS - 1, { by: 'rank', reverse: true }),
    redis.hGetAll(k.ribv(day, uid)),
    redis.get(k.closed(day)),
    left(day, uid),
  ]);
  const ids = [...new Set([...byRibbons.filter((r) => r.score > 0).map((r) => r.member), ...byScore.map((r) => r.member)])];
  const cards = (
    await Promise.all(
      ids.map(async (id): Promise<RibbonCard | null> => {
        const [build, decor, name, ms, score, count] = await Promise.all([
          redis.hGet(k.run(day, id), 'build'),
          redis.hGet(k.run(day, id), 'decor'),
          redis.hGet(k.names(day), id),
          redis.hGet(k.ms(day), id),
          redis.zScore(k.lb(day), id),
          redis.zScore(k.rib(day), id),
        ]);
        if (!build || score === undefined) return null;
        return {
          id,
          name: name ?? 'anonymous',
          total: Math.floor(score / SCORE_BASE),
          ms: Number(ms ?? 0),
          build: JSON.parse(build) as Record<string, string>,
          ...(decor ? { decor: JSON.parse(decor) as Record<string, string> } : {}),
          ribbons: count ?? 0,
          given: given[id] === '1',
          mine: id === uid,
        };
      })
    )
  ).filter((c): c is RibbonCard => c !== null);
  cards.sort((a, b) => b.ribbons - a.ribbons); // stable: ties keep the score order
  return { day, cards: cards.slice(0, CARDS), left: remaining, open: open === undefined };
}

/** `POST /api/ribbon`: gives a ribbon to another finisher's build, or takes it back. At most three a day, never to yourself, and only while the day is open. */
export async function giveRibbon(body: unknown): Promise<RibbonResponse> {
  const uid = needUser();
  const b = (typeof body === 'object' && body !== null ? body : {}) as { day?: unknown; id?: unknown; on?: unknown };
  if (!isDateKey(b.day) || typeof b.id !== 'string' || b.id.length === 0 || b.id.length > 40 || typeof b.on !== 'boolean') {
    throw new ApiError(400, 'day, id and on are needed');
  }
  const { day, id, on } = b as { day: DayKey; id: string; on: boolean };
  await needFinisher(day, uid);
  if (await redis.get(k.closed(day))) throw new ApiError(409, 'the ribbons for that day are final');
  if (id === uid) throw new ApiError(400, 'a ribbon cannot go to your own build');
  if ((await redis.zScore(k.lb(day), id)) === undefined) throw new ApiError(404, 'no such build');
  const key = k.ribv(day, uid);
  if (on) {
    if (await redis.hSetNX(key, id, '1')) {
      if (Object.keys(await redis.hGetAll(key)).length > RIBBONS_PER_DAY) {
        await redis.hDel(key, [id]);
        throw new ApiError(409, 'you have no ribbons left today');
      }
      await redis.zIncrBy(k.rib(day), id, 1);
    }
  } else if (await redis.hDel(key, [id])) {
    await redis.zIncrBy(k.rib(day), id, -1);
  }
  await touch(key, k.rib(day));
  return { ribbons: (await redis.zScore(k.rib(day), id)) ?? 0, left: await left(day, uid) };
}
