import { describe, expect, it, vi } from 'vitest';
import { boardFromMessage, watchBoard } from '../../src/client/game/live-board';
import type { FinishMessage } from '../../src/shared/api';

const msg: FinishMessage = {
  type: 'finish',
  live: { racers: 4, bestMs: 41_200, leadingGuild: 'brass' },
  top: [{ rank: 1, name: 'brassfox', total: 740, ms: 41_200, guild: 'brass' }],
};

describe('the live board', () => {
  it('reads a finish message into rows and a live line', () => {
    expect(boardFromMessage(msg)).toEqual({ rows: msg.top, live: msg.live });
  });

  it('refuses anything that is not a finish message', () => {
    for (const bad of [null, 7, 'finish', {}, { type: 'other' }, { type: 'finish' }, { type: 'finish', top: [], live: { racers: -1, bestMs: null } }, { type: 'finish', top: {}, live: msg.live }]) {
      expect(boardFromMessage(bad)).toBeNull();
    }
  });

  it('subscribes on the underscore channel, hands each finish to the panels and unsubscribes on the same name', () => {
    const connect = vi.fn();
    const disconnect = vi.fn();
    const onBoard = vi.fn();
    const stop = watchBoard('2026-12-08', onBoard, { connect, disconnect });
    const opts = connect.mock.calls[0][0] as { channel: string; onMessage: (m: unknown) => void };
    expect(opts.channel).toBe('race_2026_12_08');
    expect(opts.channel).toMatch(/^[A-Za-z0-9_]+$/);
    opts.onMessage(msg);
    opts.onMessage({ type: 'junk' });
    expect(onBoard).toHaveBeenCalledTimes(1);
    expect(onBoard).toHaveBeenCalledWith(msg.top, msg.live);
    stop();
    expect(disconnect).toHaveBeenCalledWith('race_2026_12_08');
  });

  it('stays quiet when the host refuses to connect', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const stop = watchBoard('2026-12-08', vi.fn(), { connect: () => { throw new Error('no realtime'); }, disconnect: vi.fn() });
    expect(() => stop()).not.toThrow();
    warn.mockRestore();
  });
});
