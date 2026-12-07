// Opening night, the page's side: hear the one message on the installation-wide channel, ask `GET /api/show` on load (a post opened mid-show joins in),
// correct for the difference between the server's clock and the page's, and start the overlay at the show's `startAt`.
// Realtime failures are silent: a page that cannot subscribe still plays a show it finds on load.

import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import { asShow, clockOffset, showClock, showFromMessage, SHOW_CHANNEL } from '../../shared/show';
import type { Show, ShowResponse } from '../../shared/show';
import { store } from '../ui/storage';
import { playShow } from './stage';
import type { PlayOptions, ShowHandle } from './stage';

export interface WatchShowOptions {
  /** Where the overlay mounts; default the page's body. */
  host?: HTMLElement;
  /** The page may not be covered now (a ranked race is on the clock): the show is then not played here. Default always. */
  canPlay?: () => boolean;
  /** The fanfare: only the expanded game gives one. */
  fanfare?: () => void;
  /** The town window to light (the splash's machine window). */
  spot?: () => DOMRect | null;
}

/** What the watcher touches outside itself; tests hand in fakes. */
export interface ShowDeps {
  now: () => number;
  /** Subscribes to the channel and returns the unsubscribe; throws when the host has no realtime. */
  subscribe: (onMessage: (msg: unknown) => void) => () => void;
  /** `GET /api/show` with the page's clock when the request left and when the answer came back; null on any failure. */
  fetchShow: () => Promise<{ res: unknown; sentAt: number; receivedAt: number } | null>;
  play: (show: Show, opts: PlayOptions) => ShowHandle;
  /** Whether the player has already skipped (or watched) the show whose start time is `startAt`, on this page or another. */
  skipped: (startAt: number) => boolean;
  markSkipped: (startAt: number) => void;
}

const skipKey = (startAt: number): string => `gf:show-skip:${startAt}`;

export const realShowDeps: ShowDeps = {
  now: () => Date.now(),
  subscribe: (onMessage) => {
    connectRealtime({ channel: SHOW_CHANNEL, onMessage });
    return () => disconnectRealtime(SHOW_CHANNEL);
  },
  fetchShow: async () => {
    try {
      const sentAt = Date.now();
      const res = await fetch('/api/show', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      return { res: (await res.json()) as unknown, sentAt, receivedAt: Date.now() };
    } catch {
      return null;
    }
  },
  play: playShow,
  skipped: (startAt) => store.get(skipKey(startAt)) !== null,
  markSkipped: (startAt) => store.set(skipKey(startAt), '1'),
};

/** Starts watching; returns the function that stops (and closes a show on stage). */
export function watchShow(opts: WatchShowOptions = {}, deps: ShowDeps = realShowDeps): () => void {
  let offset = 0; // server clock minus the page's
  let exact = false; // true once the offset comes from a timed request: a realtime message only gives a first guess
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onStage: ShowHandle | null = null;
  const seen = new Set<number>();
  const serverNow = (): number => deps.now() + offset;

  const start = (show: Show): void => {
    if (stopped || onStage || showClock(show, serverNow()).phase === 'over') return;
    if (opts.canPlay && !opts.canPlay()) return;
    onStage = deps.play(show, {
      host: opts.host ?? document.body,
      clock: serverNow,
      ...(opts.fanfare ? { fanfare: opts.fanfare } : {}),
      ...(opts.spot ? { spot: opts.spot } : {}),
      onClose: () => {
        onStage = null;
        deps.markSkipped(show.startAt); // not again on this player's other pages
      },
    });
  };

  const consider = (show: Show): void => {
    if (stopped || seen.has(show.startAt)) return;
    const { phase, next } = showClock(show, serverNow());
    if (phase === 'over') return;
    seen.add(show.startAt);
    if (deps.skipped(show.startAt)) return;
    clearTimeout(timer);
    timer = setTimeout(() => start(show), phase === 'waiting' ? next : 0);
  };

  const ask = (): void => {
    void deps.fetchShow().then((got) => {
      if (!got || stopped) return;
      const res = got.res as Partial<ShowResponse> | null;
      if (typeof res?.now !== 'number' || !Number.isFinite(res.now)) return;
      offset = clockOffset(res.now, got.sentAt, got.receivedAt);
      exact = true;
      const show = asShow(res.show);
      if (show) consider(show);
    });
  };

  let unsubscribe: () => void = () => undefined;
  try {
    unsubscribe = deps.subscribe((msg) => {
      const m = showFromMessage(msg);
      if (!m) return;
      if (!exact) offset = m.now - deps.now();
      consider(m.show);
    });
  } catch (e) {
    console.warn('[gearfolk] realtime unavailable; opening night plays only if this page finds it on load:', e);
  }
  ask();
  // A phone that was asleep when the message went out asks again when it wakes.
  const onVisible = (): void => {
    if (!document.hidden) ask();
  };
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    unsubscribe();
    onStage?.close();
  };
}
