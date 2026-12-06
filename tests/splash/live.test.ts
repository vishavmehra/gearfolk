import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Live } from '../../src/shared/api';

const connect = vi.fn();
const disconnect = vi.fn();
vi.mock('@devvit/web/client', () => ({ connectRealtime: connect, disconnectRealtime: disconnect }));
const { watchLive, POLL_MS } = await import('../../src/client/splash/live');

const doc = { hidden: false };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval });
  vi.stubGlobal('document', doc);
  doc.hidden = false;
  connect.mockReset();
  disconnect.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('watchLive', () => {
  it('subscribes to the underscored day channel and applies finish messages', () => {
    const seen: Live[] = [];
    const stop = watchLive({ day: '2026-12-08', realtime: true, poll: () => Promise.resolve(null), onLive: (l) => seen.push(l) });
    expect(connect).toHaveBeenCalledTimes(1);
    const opts = connect.mock.calls[0]?.[0] as { channel: string; onMessage: (m: unknown) => void };
    expect(opts.channel).toBe('race_2026_12_08');
    opts.onMessage({ type: 'finish', live: { racers: 7, bestMs: 40_000 }, top: [] });
    opts.onMessage({ type: 'nonsense' });
    expect(seen).toEqual([{ racers: 7, bestMs: 40_000 }]);
    stop();
    expect(disconnect).toHaveBeenCalledWith('race_2026_12_08');
  });

  it('does not subscribe for a past day', () => {
    const stop = watchLive({ day: '2026-12-07', realtime: false, poll: () => Promise.resolve(null), onLive: () => undefined });
    expect(connect).not.toHaveBeenCalled();
    stop();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('polls every 20 s as the fallback, skips polls while hidden, and survives a failed poll', async () => {
    const poll = vi.fn<() => Promise<Live | null>>().mockResolvedValueOnce({ racers: 1, bestMs: 60_000 }).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ racers: 2, bestMs: 50_000 });
    const seen: Live[] = [];
    const stop = watchLive({ day: '2026-12-08', realtime: false, poll, onLive: (l) => seen.push(l) });
    expect(POLL_MS).toBe(20_000);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(seen).toEqual([{ racers: 1, bestMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(POLL_MS); // the failed one
    expect(seen).toHaveLength(1);
    doc.hidden = true;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(poll).toHaveBeenCalledTimes(2);
    doc.hidden = false;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(seen).toEqual([{ racers: 1, bestMs: 60_000 }, { racers: 2, bestMs: 50_000 }]);
    stop();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it('falls back to polling alone when the realtime client throws', async () => {
    connect.mockImplementation(() => {
      throw new Error('invalid channel');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const poll = vi.fn<() => Promise<Live | null>>().mockResolvedValue({ racers: 3, bestMs: null });
    const seen: Live[] = [];
    const stop = watchLive({ day: '2026-12-08', realtime: true, poll, onLive: (l) => seen.push(l) });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(seen).toEqual([{ racers: 3, bestMs: null }]);
    stop();
    expect(disconnect).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
