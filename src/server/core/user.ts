import { redis } from '@devvit/web/server';
import type { DayKey, Guild } from '../../shared/api';
import { dayNumber, isDateKey } from '../../shared/game/date';
import { isBadgeId, isGuild } from '../../shared/lists';
import type { BadgeId } from '../../shared/lists';
import { k } from './keys';
import { touch } from './store';
import { addDays } from './time';

/** One player's saved record (`user:{uid}`). `days` is 14 characters, the last one being `last`. */
export interface UserRec {
  name: string;
  streak: number;
  best: number;
  last: DayKey | '';
  days: string;
  flairOn: boolean;
  guild?: Guild;
  /** The day the guild was last chosen or left: a guild can be changed once a week. */
  guildDay?: DayKey;
  /** The category badge won at the last close, and the day that close was for; it shows the day after (P1.6). */
  badge?: BadgeId;
  badgeDay?: DayKey;
  seasonTotal: number;
  daysRaced: number;
  longest: number;
}

const BLANK_DAYS = '0'.repeat(14);

export const blankUser = (name: string): UserRec => ({
  name,
  streak: 0,
  best: 0,
  last: '',
  days: BLANK_DAYS,
  flairOn: false,
  seasonTotal: 0,
  daysRaced: 0,
  longest: 0,
});

const num = (v: string | undefined): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Reads the hash back into a record, or null when the player has none. */
export async function loadUser(uid: string): Promise<UserRec | null> {
  const h = await redis.hGetAll(k.user(uid));
  if (Object.keys(h).length === 0) return null;
  return {
    name: h.name ?? '',
    streak: num(h.streak),
    best: num(h.best),
    last: isDateKey(h.last) ? h.last : '',
    days: /^[01]{14}$/.test(h.days ?? '') ? (h.days as string) : BLANK_DAYS,
    flairOn: h.flairOn === '1',
    guild: isGuild(h.guild) ? h.guild : undefined,
    guildDay: isDateKey(h.guildDay) ? h.guildDay : undefined,
    badge: isBadgeId(h.badge) && isDateKey(h.badgeDay) ? h.badge : undefined,
    badgeDay: isBadgeId(h.badge) && isDateKey(h.badgeDay) ? h.badgeDay : undefined,
    seasonTotal: num(h.seasonTotal),
    daysRaced: num(h.daysRaced),
    longest: num(h.longest),
  };
}

/** Writes the record (guild and badge are kept apart: they have their own writers) and refreshes the 30-day expiry. */
export async function saveUser(uid: string, r: UserRec): Promise<void> {
  const key = k.user(uid);
  await redis.hSet(key, {
    name: r.name,
    streak: String(r.streak),
    best: String(r.best),
    last: r.last,
    days: r.days,
    flairOn: r.flairOn ? '1' : '0',
    seasonTotal: String(r.seasonTotal),
    daysRaced: String(r.daysRaced),
    longest: String(r.longest),
  });
  await touch(key);
}

/** The rolling 14-day string as seen on `day`: shifted left by the days since the last race. */
export function daysAt(r: UserRec, day: DayKey): string {
  if (!r.last) return BLANK_DAYS;
  const gap = Math.min(Math.max(dayNumber(day) - dayNumber(r.last), 0), 14);
  return (r.days + '0'.repeat(gap)).slice(-14);
}

/** The one-day category badge to show on `day`: the one won at yesterday's close. */
export const activeBadge = (r: UserRec | null, day: DayKey): BadgeId | undefined =>
  r?.badge && r.badgeDay === addDays(day, -1) ? r.badge : undefined;

/** The streak to show on `day`: it lives while the last ranked day is today or yesterday. */
export function shownStreak(r: UserRec | null, day: DayKey): number {
  if (!r?.last) return 0;
  return dayNumber(day) - dayNumber(r.last) <= 1 ? r.streak : 0;
}

/**
 * Records a ranked day: the streak goes up on consecutive days, resets to 1 after a gap, and is not counted twice in one day.
 * Pure: the caller saves the result.
 */
export function recordRankedDay(prev: UserRec, day: DayKey, total: number): UserRec {
  const best = Math.max(prev.best, total);
  if (prev.last === day) return { ...prev, best }; // the same day twice changes nothing but the best
  const gap = prev.last ? dayNumber(day) - dayNumber(prev.last) : 0;
  const streak = gap === 1 ? prev.streak + 1 : 1;
  const g = Math.min(Math.max(gap, 1), 14);
  const days = prev.last ? (prev.days.slice(g) + '0'.repeat(g - 1) + '1') : BLANK_DAYS.slice(1) + '1';
  return {
    ...prev,
    streak,
    best,
    last: day,
    days,
    seasonTotal: prev.seasonTotal + total,
    daysRaced: prev.daysRaced + 1,
    longest: Math.max(prev.longest, streak),
  };
}
