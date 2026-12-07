import { realtime, redis } from '@devvit/web/server';
import type { JsonValue } from '@devvit/web/shared';
import type { DayKey } from '../../shared/api';
import { raceChannel } from '../../shared/channel';
import { goalsFor, milestoneOf } from '../../shared/great-clock';
import type { ClockMessage, GreatClock, Goals } from '../../shared/great-clock';
import { k } from './keys';
import { addDays, isoWeek, now, weekDays } from './time';

/** How long the week's counter outlives the week: the Gazette of the week's last day is written after midnight and still reads it. */
const GRACE_S = 2 * 86_400;

/** `gc:{week}`: the counter and the week's goals. It holds no user data, and the once-a-day marker lives on the run hash (30-day expiry). */
const parseGoals = (raw: string | undefined): Goals | null => {
  try {
    const g = raw === undefined ? null : (JSON.parse(raw) as unknown);
    return Array.isArray(g) && g.length === 3 && g.every((n) => typeof n === 'number' && n > 0) && g[0] < g[1] && g[1] < g[2] ? [g[0], g[1], g[2]] : null;
  } catch {
    return null;
  }
};

/** The goals of the week of `day`: the ones stored with the counter, or (before anyone has wound it) the ones last week's turnout makes. */
async function goalsOf(day: DayKey): Promise<Goals> {
  const stored = parseGoals(await redis.hGet(k.gc(isoWeek(day)), 'goals'));
  if (stored) return stored;
  const lastWeek = weekDays(addDays(weekDays(day)[0]!, -7));
  const racers = await Promise.all(lastWeek.map((d) => redis.hGet(k.stats(d), 'racers')));
  return goalsFor(racers.reduce((n, r) => n + (Number(r) || 0), 0));
}

/** The Great Clock of the ISO week `day` falls in. Read-only. */
export async function readGreatClock(day: DayKey): Promise<GreatClock> {
  const week = isoWeek(day);
  const [turnsRaw, goals] = await Promise.all([redis.hGet(k.gc(week), 'turns'), goalsOf(day)]);
  const turns = Math.max(0, Math.floor(Number(turnsRaw) || 0));
  return { week, turns, goals, milestone: milestoneOf(turns, goals) };
}

/** Seconds from now to the end of the week of `day` (Monday 00:00 UTC), plus the grace. */
const weekTtl = (day: DayKey): number => Math.max(86_400, Math.ceil((Date.parse(`${addDays(weekDays(day)[6]!, 1)}T00:00:00Z`) - now()) / 1000) + GRACE_S);

/**
 * One ranked finish winds the clock one turn, once per player per day: the marker is a field of the player's run hash (the finish path has already
 * made it the one ranked run), so a retry or a parallel request can never wind twice. The nudge goes out only when this turn lands exactly on a goal,
 * which one request alone can do: one message per milestone. A crash between the marker and the count loses a turn rather than doubling one.
 */
export async function windClock(day: DayKey, uid: string): Promise<GreatClock> {
  if (!(await redis.hSetNX(k.run(day, uid), 'gc', '1'))) return readGreatClock(day);
  const week = isoWeek(day);
  const goals = await goalsOf(day);
  const turns = await redis.hIncrBy(k.gc(week), 'turns', 1);
  await redis.hSetNX(k.gc(week), 'goals', JSON.stringify(goals)); // the goals stay as the week began, whatever the finishes do to last week's figures
  await redis.expire(k.gc(week), weekTtl(day));
  const clock: GreatClock = { week, turns, goals, milestone: milestoneOf(turns, goals) };
  if (goals.includes(turns)) {
    try {
      await realtime.send(raceChannel(day), { type: 'clock', clock } satisfies ClockMessage as unknown as JsonValue);
    } catch (e) {
      console.error('great clock: realtime send failed', e); // never fail a finish over a nudge
    }
  }
  return clock;
}
