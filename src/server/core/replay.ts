import { context, redis } from '@devvit/web/server';
import type { Command, DayKey, ReplayResponse } from '../../shared/api';
import { ApiError } from './errors';
import { k } from './keys';
import { today } from './time';

/** How many of the best runs are tried before giving up: a run whose actions were too long to keep has none to replay. */
const TRIES = 10;

/**
 * `GET /api/replay` (P1.12): the best run of a day that kept its actions, with its time and total and the viewer's own time. It opens for a
 * player who has finished that day, or for anyone once the day is over, so it can never hand out the fix.
 */
export async function replay(day: DayKey): Promise<ReplayResponse> {
  const uid = context.userId;
  const mine = uid ? await redis.hGet(k.run(day, uid), 'finish') : undefined;
  if (!mine && day >= today()) throw new ApiError(403, 'replays open when you have finished, or when the day is over');
  const top = await redis.zRange(k.lb(day), 0, TRIES - 1, { by: 'rank', reverse: true });
  if (top.length === 0) throw new ApiError(404, 'nobody finished that day');
  for (const { member } of top) {
    const [raw, name, ms, total, yours] = await Promise.all([
      redis.hGet(k.run(day, member), 'actions'),
      redis.hGet(k.names(day), member),
      redis.hGet(k.ms(day), member),
      redis.hGet(k.run(day, member), 'total'),
      uid ? redis.hGet(k.ms(day), uid) : undefined,
    ]);
    const actions = raw ? (JSON.parse(raw) as Command[]) : [];
    if (actions.length === 0) continue;
    return {
      day,
      name: name ?? 'anonymous',
      actions,
      ...(ms ? { ms: Number(ms) } : {}),
      ...(total ? { total: Number(total) } : {}),
      ...(yours ? { yourMs: Number(yours) } : {}),
    };
  }
  throw new ApiError(404, 'no run of that day kept a replay');
}
