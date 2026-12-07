import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Show } from '../../src/shared/show';
import { SHOW_CHANNEL, SHOW_MS } from '../../src/shared/show';
import type { ShowDeps } from '../../src/client/show/watch';
import type { PlayOptions } from '../../src/client/show/stage';

const connect = vi.fn();
const disconnect = vi.fn();
vi.mock('@devvit/web/client', () => ({ connectRealtime: connect, disconnectRealtime: disconnect })); // the host's client is not importable outside a browser; `deps` below replaces it anyway
const { realShowDeps, watchShow } = await import('../../src/client/show/watch');

// The page's side of opening night with the host faked: realtime, `GET /api/show`, the clock and the overlay.
// Times are written as "server time": the page's own clock is `Date.now()` (fake timers), and each test sets how far it is from the server's.

const T0 = 1_800_000_000_000;
const SHOW: Show = { season: 3, town: 'Tockton', startAt: T0 + 15_000, top: [{ name: 'brassfox' }, { name: 'lampwick' }] };

let message: ((msg: unknown) => void) | null = null;
let unsubscribed = 0;
let skipped = new Set<number>();
const plays: { show: Show; opts: PlayOptions; at: number; closed: boolean }[] = [];
let fetched: { res: unknown; roundTrip: number } | null = null;
let subscribeThrows = false;

const deps = (): ShowDeps => ({
  now: () => Date.now(),
  subscribe: (onMessage) => {
    if (subscribeThrows) throw new Error('no realtime here');
    message = onMessage;
    return () => void unsubscribed++;
  },
  fetchShow: async () => {
    const answer = fetched; // taken now: a test may change `fetched` while the request is in flight
    if (!answer) return null;
    const sentAt = Date.now();
    await vi.advanceTimersByTimeAsync(answer.roundTrip);
    return { res: answer.res, sentAt, receivedAt: Date.now() };
  },
  play: (show, opts) => {
    const entry = { show, opts, at: Date.now(), closed: false };
    plays.push(entry);
    return { element: {} as HTMLElement, close: () => void (entry.closed = true) };
  },
  skipped: (startAt) => skipped.has(startAt),
  markSkipped: (startAt) => void skipped.add(startAt),
});

/** Sets the page clock `ahead` ms ahead of the server's: server time T0 is on the page at T0 + ahead. */
const setPageClock = (ahead: number): void => void vi.setSystemTime(T0 + ahead);
const send = (show: Show, now: number): void => message?.({ type: 'show', show, now });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false, body: {}, addEventListener: () => undefined, removeEventListener: () => undefined });
  message = null;
  unsubscribed = 0;
  skipped = new Set();
  plays.length = 0;
  fetched = null;
  subscribeThrows = false;
  connect.mockReset();
  disconnect.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('watchShow: the realtime message', () => {
  it('subscribes to the installation-wide channel and unsubscribes when stopped', () => {
    const stop = watchShow({}, deps());
    expect(message).toBeTypeOf('function');
    expect(unsubscribed).toBe(0);
    stop();
    expect(unsubscribed).toBe(1);
  });

  it("the page's real subscription is to gearfolk_show, and a valid name for the host", () => {
    const heard: unknown[] = [];
    const off = realShowDeps.subscribe((m) => heard.push(m));
    const opts = connect.mock.calls[0]?.[0] as { channel: string; onMessage: (m: unknown) => void };
    expect(opts.channel).toBe(SHOW_CHANNEL);
    expect(opts.channel).toMatch(/^[A-Za-z0-9_]+$/);
    opts.onMessage({ type: 'show' });
    expect(heard).toEqual([{ type: 'show' }]);
    off();
    expect(disconnect).toHaveBeenCalledWith('gearfolk_show');
  });

  it('starts the show at startAt on the server clock, however wrong the page clock is', async () => {
    setPageClock(-4_000); // the page is 4 s slow
    watchShow({}, deps());
    send(SHOW, T0);
    // startAt is 15 s of server time ahead; the page reads server time as its clock + 4 s
    await vi.advanceTimersByTimeAsync(14_900);
    expect(plays).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(plays).toHaveLength(1);
    expect(plays[0]!.at - (T0 - 4_000)).toBeGreaterThanOrEqual(15_000);
    expect(plays[0]!.at - (T0 - 4_000)).toBeLessThan(15_100);
    expect(plays[0]!.opts.clock()).toBeGreaterThanOrEqual(SHOW.startAt); // the overlay is handed the corrected clock
  });

  it('and for a page whose clock runs ahead', async () => {
    setPageClock(7_000);
    watchShow({}, deps());
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(14_800);
    expect(plays).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(plays).toHaveLength(1);
  });

  it('ignores a message that is not a show, and a show that is already over', async () => {
    setPageClock(0);
    watchShow({}, deps());
    message?.({ type: 'finish', live: { racers: 1, bestMs: 1 } });
    message?.({ type: 'show', show: { ...SHOW, top: 'nobody' }, now: T0 });
    message?.('hello');
    send({ ...SHOW, startAt: T0 - SHOW_MS - 1 }, T0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(plays).toHaveLength(0);
  });

  it('plays a show only once: the same message twice, and the same show from the endpoint too', async () => {
    setPageClock(0);
    fetched = { res: { show: SHOW, now: T0 }, roundTrip: 0 };
    watchShow({}, deps());
    send(SHOW, T0);
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(plays).toHaveLength(1);
  });

  it('passes the fanfare, the spot and the host through, and nothing the page did not give', async () => {
    setPageClock(0);
    const fanfare = vi.fn();
    const spot = (): DOMRect | null => null;
    watchShow({ fanfare, spot }, deps());
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(plays[0]!.opts.fanfare).toBe(fanfare);
    expect(plays[0]!.opts.spot).toBe(spot);
    plays.length = 0;
    watchShow({}, deps());
    send({ ...SHOW, startAt: T0 + 40_000 }, T0 + 20_000);
    await vi.advanceTimersByTimeAsync(40_000);
    expect('fanfare' in plays[0]!.opts).toBe(false); // the inline splash gives none: no sound
  });
});

describe('watchShow: the page opened mid-show', () => {
  it('asks /api/show on load and joins the show on stage, with the clock offset worked out from the round trip', async () => {
    setPageClock(3_000); // 3 s fast
    // the server answered when its clock read T0 + 20 000 (the page was asleep until then), 200 ms after the request left
    const serverNowOnAnswer = SHOW.startAt + 5_000;
    fetched = { res: { show: SHOW, now: serverNowOnAnswer }, roundTrip: 200 };
    watchShow({}, deps());
    await vi.advanceTimersByTimeAsync(300);
    expect(plays).toHaveLength(1);
    // the overlay's clock is server time: the answer was 5 s into the show at mid-flight, and 400 ms of the page's clock have passed since (the 200 ms trip, then 300 ms here, less the 100 ms to mid-flight)
    expect(plays[0]!.opts.clock() - SHOW.startAt).toBe(5_400);
  });

  it('waits for a show that has not started when the page loads', async () => {
    setPageClock(0);
    fetched = { res: { show: SHOW, now: T0 }, roundTrip: 0 };
    watchShow({}, deps());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(plays).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5_100);
    expect(plays).toHaveLength(1);
  });

  it('plays nothing for a null answer, a failed request or a garbled one', async () => {
    setPageClock(0);
    for (const res of [{ show: null, now: T0 }, { show: SHOW }, { show: SHOW, now: 'now' }, null]) {
      fetched = res === null ? null : { res, roundTrip: 0 };
      watchShow({}, deps());
      await vi.advanceTimersByTimeAsync(1);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(plays).toHaveLength(0);
  });

  it('still plays a show it finds on load when realtime is refused', async () => {
    setPageClock(0);
    subscribeThrows = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fetched = { res: { show: SHOW, now: SHOW.startAt + 1_000 }, roundTrip: 0 };
    watchShow({}, deps());
    await vi.advanceTimersByTimeAsync(10);
    expect(plays).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('watchShow: when not to play', () => {
  it('stays away while a race is on the clock', async () => {
    setPageClock(0);
    let racing = true;
    watchShow({ canPlay: () => !racing }, deps());
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(plays).toHaveLength(0);
    racing = false;
    send({ ...SHOW, startAt: T0 + 60_000 }, T0 + 20_000); // a later show is fine
    await vi.advanceTimersByTimeAsync(60_000);
    expect(plays).toHaveLength(1);
  });

  it('does not play a show the player already skipped, here or on another page, and remembers a skip', async () => {
    setPageClock(0);
    skipped.add(SHOW.startAt);
    watchShow({}, deps());
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(plays).toHaveLength(0);
    const other: Show = { ...SHOW, startAt: T0 + 90_000 };
    send(other, T0 + 20_000);
    await vi.advanceTimersByTimeAsync(80_000);
    expect(plays).toHaveLength(1);
    plays[0]!.opts.onClose?.('skip');
    expect(skipped.has(other.startAt)).toBe(true);
  });

  it('stopping the watcher closes a show on stage and cancels one still to come', async () => {
    setPageClock(0);
    const stop = watchShow({}, deps());
    send(SHOW, T0);
    await vi.advanceTimersByTimeAsync(15_100);
    expect(plays).toHaveLength(1);
    stop();
    expect(plays[0]!.closed).toBe(true);
    const stop2 = watchShow({}, deps());
    send({ ...SHOW, startAt: T0 + 90_000 }, T0 + 30_000);
    stop2();
    await vi.advanceTimersByTimeAsync(80_000);
    expect(plays).toHaveLength(1);
  });
});
