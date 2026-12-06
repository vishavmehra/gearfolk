// The board as it moves: a realtime subscription to the day's channel, each `FinishMessage` handed to the panels (`RaceUiHandle.pushBoard`).
// A page that cannot connect (no realtime in the host, a refused name) stays quiet: the Board tab still reads `GET /api/board` when it opens.

import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import type { BoardRow, DayKey, FinishMessage, Live } from '../../shared/api';
import { raceChannel } from '../../shared/channel';
import { asLive } from '../splash/live';

/** The board and live line of a well-formed finish message, or null for anything else (the channel is untrusted JSON). */
export function boardFromMessage(msg: unknown): { rows: BoardRow[]; live: Live } | null {
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Partial<FinishMessage>;
  if (m.type !== 'finish' || !Array.isArray(m.top)) return null;
  const live = asLive(m.live);
  return live ? { rows: m.top, live } : null;
}

/** The part of the Devvit client this needs; a test passes a fake. */
export interface RealtimePort {
  connect: typeof connectRealtime;
  disconnect: typeof disconnectRealtime;
}

/** Subscribes to `day`'s channel; returns the unsubscribe. Never throws. */
export function watchBoard(day: DayKey, onBoard: (rows: BoardRow[], live: Live) => void, port: RealtimePort = { connect: connectRealtime, disconnect: disconnectRealtime }): () => void {
  const channel = raceChannel(day);
  try {
    port.connect({
      channel,
      onMessage: (msg) => {
        const board = boardFromMessage(msg);
        if (board) onBoard(board.rows, board.live);
      },
    });
  } catch (e) {
    console.warn('[gearfolk] realtime unavailable; the board refreshes when it is opened:', e);
    return () => undefined;
  }
  return () => port.disconnect(channel);
}
