import { realtime, redis } from '@devvit/web/server';
import type { JsonValue } from '@devvit/web/shared';
import type { DayKey } from '../../shared/api';
import { seasonDay } from '../../shared/season';
import { asShow, SHOW_CHANNEL, SHOW_LEAD_MS, SHOW_MS, SHOW_SEATS, SHOW_TTL_S } from '../../shared/show';
import type { Show, ShowGuest, ShowMessage, ShowResponse } from '../../shared/show';
import { snoovatars } from './gazette';
import { seasonStart } from './post';
import { seasonBoard } from './season';
import { now, today } from './time';

/** The town on the plaque. The town setting of the towns lane replaces this one line. */
const townName = (): string => 'Tockton';

/** `show:{S}`: the show of season `S` as JSON (two-day expiry), with the day it was made for and what made it, which the guard below reads. */
const showKey = (season: number): string => `show:${season}`;
interface ShowRecord extends Show {
  day: DayKey;
  source: 'cron' | 'menu';
}

export interface StartResult {
  /** True when a show was written. */
  started: boolean;
  /** Why none was (the cron on an ordinary day, or the cron delivered twice). */
  why?: string;
  show?: Show;
  /** False when the realtime message could not be sent: the show is stored all the same, so a page that opens later still plays it. */
  sent?: boolean;
}

/**
 * Opening night. The scheduled job (`cron`) acts only on the season's last day and only once a day; the mod menu item (`menu`) starts a show at any time
 * for testing. Writes `show:{S}` and sends ONE message on the installation-wide channel: no per-post fan-out.
 */
export async function startShow(source: ShowRecord['source']): Promise<StartResult> {
  const day = today();
  const { season, lastDay } = seasonDay(day, await seasonStart());
  if (source === 'cron') {
    if (!lastDay) return { started: false, why: 'not the last day of the season' };
    const have = await readRecord(season);
    if (have?.source === 'cron' && have.day === day) return { started: false, why: 'already sent today' };
  }
  const rows = await seasonBoard(SHOW_SEATS);
  const urls = await snoovatars(rows.map((r) => r.name).filter((name) => name !== 'anonymous')); // 'anonymous' is a placeholder, not an account to look up
  const top: ShowGuest[] = rows.map((r) => ({ name: r.name, ...(urls[r.name] ? { snoovatarUrl: urls[r.name]! } : {}) }));
  const sentAt = now();
  const show: Show = { season, town: townName(), startAt: sentAt + SHOW_LEAD_MS, top };
  const key = showKey(season);
  await redis.set(key, JSON.stringify({ ...show, day, source } satisfies ShowRecord));
  await redis.expire(key, SHOW_TTL_S);
  const msg: ShowMessage = { type: 'show', show, now: sentAt };
  let sent = true;
  try {
    await realtime.send(SHOW_CHANNEL, msg as unknown as JsonValue);
  } catch (e) {
    sent = false;
    console.error('opening night: realtime send failed', e);
  }
  return { started: true, show, sent };
}

async function readRecord(season: number): Promise<ShowRecord | null> {
  const raw = await redis.get(showKey(season));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ShowRecord>;
    const show = asShow(parsed);
    return show && typeof parsed.day === 'string' && (parsed.source === 'cron' || parsed.source === 'menu') ? { ...show, day: parsed.day, source: parsed.source } : null;
  } catch {
    return null;
  }
}

/** `GET /api/show`: this season's show while it is still to come or on stage, else null; with the server clock, so a post opened mid-show joins in on time. */
export async function currentShow(): Promise<ShowResponse> {
  const t = now();
  const { season } = seasonDay(today(), await seasonStart());
  const rec = await readRecord(season);
  const show = rec ? ({ season: rec.season, town: rec.town, startAt: rec.startAt, top: rec.top } satisfies Show) : null;
  return { show: show && t < show.startAt + SHOW_MS ? show : null, now: t };
}
