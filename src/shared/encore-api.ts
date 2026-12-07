// Request and response types of the Encore endpoints (see `shared/race/encore.ts`): three more repairs on the day's machine, back to back on one clock, with a board of
// its own. Types only. `ApiEndpoints` (api.ts) lists the three routes.

import type { DayKey } from './api';
import type { CabinetBadgeId } from './badges';

/** POST /api/encore/start (no body): the server stamps the start of a fresh Encore attempt. Refused (403) before the day's ranked finish; each call starts over. */
export interface EncoreStartResponse {
  /** Always true: a refusal is an HTTP error. An Encore the server does not rank (a past day, logged out) never calls it. */
  ranked: boolean;
  /** The server's start stamp, epoch milliseconds. */
  startedAt?: number;
}

/** POST /api/encore/stage: the build that fixed stage `stage` (1 to 3), the wrong Runs and Helper calls made so far across the whole Encore. */
export interface EncoreStageRequest {
  /** The day raced; must match the post's day. */
  day: DayKey;
  /** The stage just fixed, 1 to 3: the server accepts only the next one. */
  stage: number;
  /** The final build of that stage: socket id to part id, as in a finish request. */
  build: Record<string, string>;
  /** Runs that did not run true, so far, over every stage. Each adds `ENCORE_WRONG_RUN_MS` to the time. */
  wrongRuns: number;
  /** Helper calls so far, over every stage. Each adds `ENCORE_HELPER_MS` to the time. */
  helpers: number;
}

/** POST /api/encore/stage. The last three fields come with the third stage only. */
export interface EncoreStageResponse {
  /** The stage the server has accepted. */
  stage: number;
  /** True once the third stage is accepted: the Encore is over. */
  done: boolean;
  /** The Encore time this attempt, milliseconds: the server's own clock plus the penalties. */
  ms?: number;
  /** The player's best Encore time of the day (this one when it improved). */
  best?: number;
  /** The place of that best time on the day's Encore board, 1 for the fastest. */
  rank?: number;
  /** True when this attempt is the new best. */
  improved?: boolean;
  /** Badges this Encore earned (the cabinet's Encore), with the third stage only; absent when none is new. */
  newBadges?: CabinetBadgeId[];
}

/** One line of the Encore board. */
export interface EncoreRow {
  /** 1 for the fastest time. */
  rank: number;
  /** Reddit username, as stored for display. */
  name: string;
  /** The Encore time, milliseconds. */
  ms: number;
}

/** GET /api/encore/board?day=YYYY-MM-DD (day defaults to today): the ten fastest Encore times and the viewer's own row. */
export interface EncoreBoardResponse {
  day: DayKey;
  /** The ten fastest, best first. */
  rows: EncoreRow[];
  /** The viewer's own row, when they have an Encore time that day (shown whether or not they are in the top ten). */
  me?: EncoreRow;
  /** How many players have an Encore time that day. */
  racers: number;
}
