// The realtime channel of a day. One name for the server's send, the splash's subscription and the game's: Devvit's `connectRealtime` throws on any
// channel name that is not letters, digits and underscores, so the dashes of the day key become underscores (`race_2026_12_08`).

import type { DayKey, RaceChannel } from './api';

/** The channel the finish messages of `day` travel on. */
export const raceChannel = (day: DayKey): RaceChannel => `race_${day.replaceAll('-', '_')}`;
