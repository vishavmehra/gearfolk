// The live line: a realtime subscription for instant updates, and a poll as the fallback (realtime limits are not documented).

import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import type { DayKey, FinishMessage, Live } from '../../shared/api';
import { raceChannel } from '../../shared/channel';
import { clockFromMessage } from '../../shared/great-clock';
import type { GreatClock } from '../../shared/great-clock';
import { isGuild } from '../../shared/lists';

/** How often the board is polled when realtime is silent. */
export const POLL_MS = 20_000;

/** The live line out of a realtime message, or null when the message is not a well-formed finish message. */
export function liveFromMessage(msg: unknown): Live | null {
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Partial<FinishMessage>;
  return m.type === 'finish' ? asLive(m.live) : null;
}

/** A `Live` from untrusted JSON, or null. */
export function asLive(value: unknown): Live | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<Live>;
  if (typeof v.racers !== 'number' || !Number.isFinite(v.racers) || v.racers < 0) return null;
  if (v.bestMs !== null && (typeof v.bestMs !== 'number' || !Number.isFinite(v.bestMs))) return null;
  return { racers: Math.floor(v.racers), bestMs: v.bestMs, ...(isGuild(v.leadingGuild) ? { leadingGuild: v.leadingGuild } : {}) };
}

export interface WatchOptions {
  /** The post's day. */
  day: DayKey;
  /** Subscribe to realtime: only worth it while the day is still being raced (today). */
  realtime: boolean;
  /** Reads the current live line from the server (`GET /api/board`); null on failure. */
  poll: () => Promise<Live | null>;
  /** Called with each new live line. */
  onLive: (live: Live) => void;
  /** Called when a milestone is reached (the Great Clock's realtime nudge). Optional. */
  onClock?: (clock: GreatClock) => void;
}

/** Starts watching; returns a function that stops. Failures are silent: the line just stays as it was. */
export function watchLive(opts: WatchOptions): () => void {
  const channel = raceChannel(opts.day);
  let subscribed = false;
  if (opts.realtime) {
    try {
      connectRealtime({
        channel,
        onMessage: (msg) => {
          const live = liveFromMessage(msg);
          if (live) opts.onLive(live);
          const clock = opts.onClock ? clockFromMessage(msg) : null;
          if (clock) opts.onClock?.(clock);
        },
      });
      subscribed = true;
    } catch (err) {
      console.warn('realtime unavailable, polling only', err);
    }
  }
  const tick = (): void => {
    if (document.hidden) return;
    void opts.poll().then((live) => live && opts.onLive(live), () => undefined);
  };
  const timer = window.setInterval(tick, POLL_MS);
  return () => {
    window.clearInterval(timer);
    if (subscribed) disconnectRealtime(channel);
  };
}
