// Pure formatters and copy for the DOM panels: no DOM, no fetch, so they run (and are tested) in Node.

import type { BoardRow, Live, ScoreCard } from '../../shared/api';
import type { MachineId, RepairSymptom } from '../../shared/game/content';
import type { SolveStatus } from '../../shared/sim';
import type { RacePhase, RaceState } from '../game/race';

/** The machines' display names. Typed on `MachineId`, so adding a machine without a name fails the type check. */
export const MACHINE_TITLES: Readonly<Record<MachineId, string>> = {
  music_box: 'The Music Box',
  carousel: 'The Carousel',
  windmill: 'The Windmill',
  clock_tower: 'The Clock Tower',
  well: 'The Well',
  belfry: 'The Belfry',
};

/** Elapsed time as `m:ss` (`0:41`, `12:05`). Seconds are floored, like a clock face; negative or non-finite input reads `0:00`. */
export function formatTime(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ---- The score card -------------------------------------------------------------------------------------------------------

/** One line of the points table. */
export interface PointsRow {
  id: 'fix' | 'speed' | 'precision' | 'thrift' | 'flourish' | 'ribbons' | 'other';
  label: string;
  points: number;
  /** The most this line can give, when it has a fixed ceiling (P0: 300 + 250 + 150 + 100). */
  max?: number;
}

const whole = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

/**
 * The card's points as table rows that always add up to the total shown: the four P0 lines, the bonus lines when they scored, and an
 * `other` line for whatever the total holds beyond the lines (rounding, or a rule newer than this client), so the table never lies.
 */
export function pointsRows(card: ScoreCard): { rows: PointsRow[]; total: number } {
  const rows: PointsRow[] = [
    { id: 'fix', label: 'Fix', points: whole(card.fix), max: 300 },
    { id: 'speed', label: 'Speed', points: whole(card.speed), max: 250 },
    { id: 'precision', label: 'Precision', points: whole(card.precision), max: 150 },
    { id: 'thrift', label: 'Thrift', points: whole(card.thrift), max: 100 },
  ];
  if (whole(card.flourish) > 0) rows.push({ id: 'flourish', label: 'Flourish', points: whole(card.flourish) });
  if (whole(card.ribbons) > 0) rows.push({ id: 'ribbons', label: 'Ribbons', points: whole(card.ribbons) });
  const total = whole(card.total);
  const gap = total - rows.reduce((sum, r) => sum + r.points, 0);
  if (gap !== 0) rows.push({ id: 'other', label: 'Other', points: gap });
  return { rows, total };
}

/** The line under the card's title: where the run counts. */
export function standingLine(card: ScoreCard): string {
  if (card.ranked && card.rank !== undefined) return `Ranked, number ${card.rank} on today's board`;
  if (card.ranked) return "Ranked, on today's board";
  return card.practice ? "Practice run: not on today's board" : 'Not ranked';
}

// ---- Letter, hints, board --------------------------------------------------------------------------------------------------

/** What the player will see while the fault is present, in a plain sentence for the letter card. */
export function symptomLine(symptom: RepairSymptom): string {
  if (symptom.kind === 'short_runtime') {
    const s = Math.max(1, Math.round(symptom.seconds));
    return `It runs for only ${s} second${s === 1 ? '' : 's'}, then stops.`;
  }
  const pct = Math.round(symptom.ratio * 100);
  if (pct > 100) return `It runs about ${pct}% of its proper speed: far too fast.`;
  if (pct < 100) return `It runs at about ${pct}% of its proper speed: too slow.`;
  return 'It runs at its proper speed, but something is off.';
}

/** The guidance line under the clock. `tone` picks the slip: good (teal text), warn (lamp), or plain. */
export interface Hint {
  text: string;
  tone: 'plain' | 'good' | 'warn';
}

const STATUS_HINT: Readonly<Record<SolveStatus, Hint>> = {
  runs: { text: 'It runs true. Finish to send in your time.', tone: 'good' },
  runs_wrong: { text: 'It runs, but the speed is off. Try another part.', tone: 'warn' },
  jams: { text: 'It jams. Something does not mesh: try another part.', tone: 'warn' },
  incomplete: { text: 'A socket is empty. Seat a part, then run it.', tone: 'warn' },
};

/** The line shown under the clock for a state; `xray` is already in the state. */
export function phaseHint(s: RaceState): Hint {
  switch (s.phase) {
    case 'loading':
      return { text: 'Opening the workshop…', tone: 'plain' };
    case 'letter':
      return { text: 'A letter has come in.', tone: 'plain' };
    case 'running':
      return { text: 'Running…', tone: 'plain' };
    case 'runsTrue':
      return STATUS_HINT.runs;
    case 'finished':
      return { text: 'Repaired. Well done.', tone: 'good' };
    default:
      if (s.status !== null && s.status !== 'runs') return STATUS_HINT[s.status];
      return s.xray
        ? { text: 'The lens shows what turns inside. Look for the part that is wrong.', tone: 'plain' }
        : { text: 'Find the fault, swap a part from the tray, then press Run.', tone: 'plain' };
  }
}

/** The live line: `37 racers, fastest 0:31`. */
export function liveLine(live: Live): string {
  const n = live.racers;
  if (n <= 0) return 'Nobody has finished yet: be the first.';
  return `${n} racer${n === 1 ? '' : 's'}, fastest ${live.bestMs === null ? '-' : formatTime(live.bestMs)}`;
}

/** The rows to draw: the top `limit`, then the player's own row when it is not among them (never twice). */
export function boardView(
  board: readonly BoardRow[],
  me: { name: string; row?: BoardRow } | null,
  limit = 6
): { rows: BoardRow[]; youIndex: number; extra: BoardRow | null } {
  const rows = board.slice(0, limit);
  const lower = me?.name.toLowerCase();
  const youIndex = lower === undefined ? -1 : rows.findIndex((r) => r.name.toLowerCase() === lower);
  if (youIndex >= 0 || !me?.row) return { rows, youIndex, extra: null };
  return { rows, youIndex, extra: me.row };
}

// ---- Clock and controls -----------------------------------------------------------------------------------------------------

/** True while the race clock runs (the controller owns the real clock; the HUD interpolates between its states). */
export function clockRunning(phase: RacePhase): boolean {
  return phase === 'diagnose' || phase === 'fixing' || phase === 'running' || phase === 'runsTrue';
}

/** The time to show now: the controller's last figure plus the time since it arrived, while the clock runs. */
export function displayMs(s: RaceState, receivedAt: number, now: number): number {
  return clockRunning(s.phase) ? s.elapsedMs + Math.max(0, now - receivedAt) : s.elapsedMs;
}

/** Which medallions answer a tap. */
export interface ControlStates {
  run: boolean;
  xray: boolean;
  helper: boolean;
  finish: boolean;
}

/** The medallions' enabled state for a phase. `sending` is true between the Finish tap and the card. */
export function controlStates(s: RaceState, sending: boolean): ControlStates {
  const off = { run: false, xray: false, helper: false, finish: false };
  switch (s.phase) {
    case 'loading':
    case 'letter':
    case 'finished':
      return off;
    case 'running':
      return { ...off, xray: true };
    case 'runsTrue':
      return { run: true, xray: true, helper: false, finish: s.canFinish && !sending };
    default:
      return { run: true, xray: true, helper: true, finish: s.canFinish && !sending };
  }
}

// ---- Flair -------------------------------------------------------------------------------------------------------------------

/** The text a score flair would show, built from the player's standing (the server's `FlairResponse.preview` replaces it once known). */
export function flairPreview(standing: { best: number; streak: number }): string {
  const best = whole(standing.best);
  const parts = ['Gearfolk', best > 0 ? `best ${best}` : 'new racer'];
  if (standing.streak >= 2) parts.push(`${Math.floor(standing.streak)}-day streak`);
  return parts.join(' · ');
}
