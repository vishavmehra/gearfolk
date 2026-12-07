// Pure formatters and copy for the DOM panels: no DOM, no fetch, so they run (and are tested) in Node.

import type {
  BoardRow,
  DayKey,
  GuildCup,
  GuildDuel,
  GuildStanding,
  Guild,
  Live,
  SaboteurDesign,
  SaboteurRejection,
  ScoreCard,
  StatsResponse,
} from '../../shared/api';
import type { MachineId, RepairSymptom } from '../../shared/game/content';
import { GUILDS, GUILD_LABELS, ORIGINALITY_MAX, RIBBON_MAX, STYLE_MAX } from '../../shared/lists';
import { CLEAN_BONUS } from '../../shared/race';
import { SHARP_EYE_CAP } from '../../shared/sharp-eye';
import type { SolveStatus } from '../../shared/sim';
import type { GrandStageView } from '../game/grand-plan';
import type { RacePhase, RaceState } from '../game/race';

/** The machines' display names. Typed on `MachineId`, so adding a machine without a name fails the type check. */
export const MACHINE_TITLES: Readonly<Record<MachineId, string>> = {
  music_box: 'The Music Box',
  carousel: 'The Carousel',
  windmill: 'The Windmill',
  clock_tower: 'The Clock Tower',
  well: 'The Well',
  belfry: 'The Belfry',
  winch: 'The Winch',
  lighthouse: 'The Lighthouse',
};

/** A part id as plain words: `gear_spur_20_m1_brass` is "20-tooth gear", `spring_worn_brass` is "Worn mainspring". Unknown ids are title-cased. */
export function partLabel(partId: string): string {
  const gear = /^gear_(spur|bevel)_(\d+)/.exec(partId);
  if (gear) return `${gear[2]}-tooth ${gear[1] === 'bevel' ? 'bevel gear' : 'gear'}`;
  const spring = /^spring_(standard|worn)/.exec(partId);
  if (spring) return spring[1] === 'worn' ? 'Worn mainspring' : 'Standard mainspring';
  const words = partId
    .replace(/_(brass|polished_brass|walnut|painted_wood|cream_enamel|teal_paint|stone)$/, '')
    .split('_')
    .filter(Boolean)
    .join(' ');
  return words === '' ? 'A part' : words.charAt(0).toUpperCase() + words.slice(1);
}

/** A socket id as plain words: `SOCKET_DriveGear` is "Drive gear", `SOCKET_Gear24` is "Gear 24", `SOCKET_spring` is "Spring". */
export function socketLabel(socket: string): string {
  const words = socket
    .replace(/^SOCKET_?/i, '')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/_+/g, ' ')
    .trim()
    .toLowerCase();
  return words === '' ? 'Socket' : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Elapsed time as `m:ss` (`0:41`, `12:05`). Seconds are floored, like a clock face; negative or non-finite input reads `0:00`. */
export function formatTime(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ---- The score card -------------------------------------------------------------------------------------------------------

/** One line of the points table. */
export interface PointsRow {
  id: 'fix' | 'speed' | 'precision' | 'thrift' | 'flourish' | 'clean' | 'workshop' | 'sharp' | 'originality' | 'ribbons' | 'other';
  label: string;
  points: number;
  /** The most this line can give, when it has a fixed ceiling (P0: 300 + 250 + 150 + 100; style 50, originality 100, ribbons 50). */
  max?: number;
}

const whole = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

/**
 * The card's points as table rows that always add up to the total shown: the four P0 lines, style and the Clean Repair bonus when they scored, and an `other` line for whatever
 * the total holds beyond the lines (rounding, or a rule newer than this client), so the table never lies.
 *
 * Originality and ribbons are added to the total only when the day closes: at the finish the card carries a provisional originality that is not in
 * `total`. A bonus the total already holds is a row; one it does not is `pending`, shown apart as "counted at the close".
 */
export function pointsRows(card: ScoreCard): { rows: PointsRow[]; total: number; pending: PointsRow[] } {
  const rows: PointsRow[] = [
    { id: 'fix', label: 'Fix', points: whole(card.fix), max: 300 },
    { id: 'speed', label: 'Speed', points: whole(card.speed), max: 250 },
    { id: 'precision', label: 'Precision', points: whole(card.precision), max: 150 },
    { id: 'thrift', label: 'Thrift', points: whole(card.thrift), max: 100 },
  ];
  if (whole(card.flourish) > 0) rows.push({ id: 'flourish', label: 'Style', points: whole(card.flourish), max: STYLE_MAX });
  if (whole(card.clean) > 0) rows.push({ id: 'clean', label: 'Clean Repair', points: whole(card.clean), max: CLEAN_BONUS });
  if (whole(card.workshop) > 0) rows.push({ id: 'workshop', label: 'Workshop', points: whole(card.workshop) }); // the day's condition: counted in the total from the finish
  if (whole(card.sharpEye?.bonus) > 0) rows.push({ id: 'sharp', label: 'Sharp Eye', points: whole(card.sharpEye?.bonus), max: SHARP_EYE_CAP });
  const total = whole(card.total);
  const base = rows.reduce((sum, r) => sum + r.points, 0);
  const originality: PointsRow | null =
    card.originality === undefined ? null : { id: 'originality', label: 'Originality', points: whole(card.originality), max: ORIGINALITY_MAX };
  const ribbons: PointsRow | null = whole(card.ribbons) > 0 ? { id: 'ribbons', label: 'Ribbons', points: whole(card.ribbons), max: RIBBON_MAX } : null;
  const bonus = (originality?.points ?? 0) + (ribbons?.points ?? 0);
  const closed = bonus > 0 && total - base >= bonus;
  const pending: PointsRow[] = [];
  for (const row of [originality, ribbons]) {
    if (!row) continue;
    if (closed) rows.push(row);
    else pending.push(row);
  }
  const gap = total - rows.reduce((sum, r) => sum + r.points, 0);
  if (gap !== 0) rows.push({ id: 'other', label: 'Other', points: gap });
  return { rows, total, pending };
}

/** The line under the Fix row: whether the part that mended it is the intended one or an in-band alternative (P1.1). Null when the card carries no class. */
export function fixClassLine(card: ScoreCard): string | null {
  if (card.fixClass === 'exact') return 'The intended part.';
  if (card.fixClass === 'near') return 'A near fix: a different part that also runs true.';
  return null;
}

/** A caption for the style line when the card scored none: the flourishes are set before Finish, so this tells the player for next time. */
export function styleHint(card: ScoreCard): string | null {
  return card.ranked && card.flourish === 0 ? `Add up to 3 flourishes before Finish for up to ${STYLE_MAX} style points.` : null;
}

/** What the originality line says: how rare the build was so far. The heading above it already says that the figure is final only after the day closes. */
export function originalityNote(card: ScoreCard): string {
  if (card.rareBuild) return 'A Rare Build: few others found this fix.';
  return whole(card.originality) >= 50 ? 'An uncommon build.' : 'A build many players found.';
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

/** What a Sunday Grand Build asks of the player now, in one short line (the stage plaque above it names the stage). */
export const grandHint = (stage: GrandStageView): Hint =>
  stage.complete ? { text: 'The machine is whole. Wind the key, then press Run.', tone: 'plain' } : { text: 'Tap a part, then its glowing socket.', tone: 'plain' };

/** The stage plaque's words: "Stage 3 of 7: the comb", and once every stage is built, "All 7 stages built". */
export const stagePlaque = (stage: GrandStageView): string =>
  stage.label ? `${stage.label} ${stage.stage} of ${stage.total}` : stage.complete ? `All ${stage.total} stages built` : `Stage ${stage.stage} of ${stage.total}: ${stage.title}`;

/** The line shown under the clock for a state; `xray` is already in the state. */
export function phaseHint(s: RaceState): Hint {
  // An Encore (`game/encore.ts`): the open fault's symptom until a Run has said otherwise; a mended stage waits for the next fault; the rest are the repair's own words.
  if (s.stage?.label) {
    if (s.phase === 'runsTrue') return { text: s.stage.stage < s.stage.total ? 'Mended. The next fault is going in.' : 'Mended. Sending your Encore time.', tone: 'good' };
    if (s.phase === 'finished') return { text: 'Encore done. Well played.', tone: 'good' };
    if (s.stage.symptom && (s.phase === 'diagnose' || s.phase === 'fixing') && s.status === null) return { text: symptomLine(s.stage.symptom), tone: 'plain' };
  }
  // A Grand Build has no faulty part to find: until a Run has said otherwise, the line says what the open stage wants.
  if (s.stage && (s.phase === 'diagnose' || s.phase === 'fixing') && s.status === null) return grandHint(s.stage);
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
      return { text: s.stage ? 'Built. Well done.' : 'Repaired. Well done.', tone: 'good' };
    case 'fixing':
      // Something has been pulled, seated or wound: the diagnosis is over, so the line says what is left to do. The key has its own words (the dial, or the bench's run sign).
      if (s.status !== null && s.status !== 'runs') return STATUS_HINT[s.status];
      return { text: 'Tap a tray part, then its socket.', tone: 'plain' };
    default:
      if (s.status !== null && s.status !== 'runs') return STATUS_HINT[s.status];
      return s.xray
        ? { text: 'The lens shows what turns inside. Look for the part that is wrong, and tap it to pull it out.', tone: 'plain' }
        : { text: 'Find the faulty part and tap it to pull it out. The X-ray lens shows what turns inside.', tone: 'plain' };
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

/** The medallions' enabled state: the phase's, less what the day's workshop condition takes away (the Helper when it is out, the lens once Low lamp's use is spent). */
export function controlStates(s: RaceState, sending: boolean): ControlStates {
  const on = phaseControls(s, sending);
  return { ...on, helper: on.helper && s.condition !== 'no_helper', xray: on.xray && !(s.lampSpent && !s.xray) };
}

/** The medallions' enabled state for a phase. `sending` is true between the Finish tap and the card. */
function phaseControls(s: RaceState, sending: boolean): ControlStates {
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

// ---- Guilds, the weekly Cup and the weekend duel (P1.4, P1.5, P2) ----------------------------------------------------------------

/** What each guild is known for: authored plaque text for the picker. */
export const GUILD_BLURBS: Readonly<Record<Guild, string>> = {
  brass: 'Steady hands and patient ears.',
  walnut: 'Old grain, sure joints.',
  teal: 'Cool heads and fine tolerances.',
  lamplight: 'Late hours and bright ideas.',
};

/** The guild's name as a screen reader says it: `Teal guild`. */
export const guildName = (guild: Guild): string => `${GUILD_LABELS[guild]} guild`;

/** One line of the day's guild table: every guild is listed, so a guild that has not scored yet still has its place. */
export interface GuildRow {
  guild: Guild;
  label: string;
  /** The day's score, or null when the guild has not scored. */
  score: number | null;
  members: number | null;
  /** 1 for the leading guild; null while the guild has not scored. */
  rank: number | null;
  mine: boolean;
}

/** The four guilds in table order: scored ones by rank (then score), the rest in the palette's order. */
export function guildRows(standings: readonly GuildStanding[] | undefined, mine: Guild | null): GuildRow[] {
  const byGuild = new Map((standings ?? []).map((s) => [s.guild, s] as const));
  const scored = [...byGuild.values()].sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || b.score - a.score);
  const order = [...scored.map((s) => s.guild), ...GUILDS.filter((g) => !byGuild.has(g))];
  return order.map((guild, i) => {
    const s = byGuild.get(guild);
    return {
      guild,
      label: GUILD_LABELS[guild],
      score: s ? whole(s.score) : null,
      members: s?.members === undefined ? null : whole(s.members),
      rank: s ? (s.rank ?? i + 1) : null,
      mine: guild === mine,
    };
  });
}

/** "Teal leads today" for a table with a leader, or null while nobody has scored. */
export function leaderLine(rows: readonly GuildRow[], isToday = true): string | null {
  const lead = rows.find((r) => r.rank === 1 && r.score !== null && r.score > 0);
  return lead ? `${lead.label} leads${isToday ? ' today' : ''}` : null;
}

/** The weekly Cup as table rows, best first, with the previous week's winner marked as wearing the crown. */
export function cupRows(cup: GuildCup | undefined): { guild: Guild; label: string; total: number; crowned: boolean }[] {
  if (!cup) return [];
  return [...cup.standings]
    .sort((a, b) => b.total - a.total)
    .map((s) => ({ guild: s.guild, label: GUILD_LABELS[s.guild], total: whole(s.total), crowned: s.guild === cup.crowned }));
}

/** "Week 50" from `2026-W50`. */
export function weekLabel(week: string): string {
  const m = /W(\d{1,2})$/.exec(week);
  return m ? `Week ${Number(m[1])}` : week;
}

export interface DuelView {
  a: { guild: Guild; label: string; score: number; share: number };
  b: { guild: Guild; label: string; score: number; share: number };
  /** The headline: who leads, who won, or that it is level. */
  line: string;
  closed: boolean;
}

/** The weekend duel as two bars that share the width in proportion to the scores (half and half at 0 : 0). */
export function duelView(duel: GuildDuel): DuelView {
  const sa = whole(duel.scoreA);
  const sb = whole(duel.scoreB);
  const sum = sa + sb;
  const shareA = sum === 0 ? 0.5 : sa / sum;
  const label = (g: Guild): string => GUILD_LABELS[g];
  let line: string;
  if (duel.winner) line = `${label(duel.winner)} won the weekend.`;
  else if (sa === sb) line = 'Dead level so far.';
  else line = `${label(sa > sb ? duel.a : duel.b)} leads by ${Math.abs(sa - sb)}.`;
  return {
    a: { guild: duel.a, label: label(duel.a), score: sa, share: shareA },
    b: { guild: duel.b, label: label(duel.b), score: sb, share: 1 - shareA },
    line,
    closed: duel.winner !== undefined,
  };
}

// ---- Days and the season (P1.10) --------------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** 0 (Sunday) to 6 (Saturday) for a UTC day key, or -1 when the key is not a date. */
export function weekdayOf(day: DayKey): number {
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) ? -1 : new Date(t).getUTCDay();
}

/** True on a Friday (UTC): the day Saboteur designs are taken (P2). */
export const isFriday = (day: DayKey): boolean => weekdayOf(day) === 5;

/** The UTC day key `n` days before `day`. */
export function daysBefore(day: DayKey, n: number): DayKey {
  const t = Date.parse(`${day}T00:00:00Z`) - n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

export interface CalendarCell {
  day: DayKey;
  /** The weekday's first letter, for the header row. */
  initial: string;
  /** `Mon 7 Dec`, for the screen reader and the tooltip. */
  label: string;
  /** The day of the month. */
  date: number;
  raced: boolean;
  today: boolean;
}

/** The 14-day calendar, oldest first, ending on `today`. `last14` is the server's flags; a short list is padded with "did not race" at the old end. */
export function calendarCells(last14: readonly boolean[] | undefined, today: DayKey): CalendarCell[] {
  if (Number.isNaN(Date.parse(`${today}T00:00:00Z`))) return [];
  const flags = [...(last14 ?? [])].slice(-14);
  while (flags.length < 14) flags.unshift(false);
  return flags.map((raced, i) => {
    const day = daysBefore(today, 13 - i);
    const d = new Date(`${day}T00:00:00Z`);
    const wd = WEEKDAYS[d.getUTCDay()] ?? 'Sun';
    return {
      day,
      initial: wd.slice(0, 1),
      label: `${wd} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''}`,
      date: d.getUTCDate(),
      raced: raced === true,
      today: i === 13,
    };
  });
}

export interface StatTile {
  id: 'days' | 'streak' | 'best' | 'average';
  label: string;
  value: string;
}

/** The four plates on the season panel. A figure the server did not send reads as a dash. */
export function statTiles(stats: StatsResponse): StatTile[] {
  return [
    { id: 'days', label: 'Days raced', value: String(whole(stats.daysRaced)) },
    { id: 'streak', label: 'Best streak', value: String(whole(stats.longestStreak)) },
    { id: 'best', label: 'Best score', value: stats.best > 0 ? String(whole(stats.best)) : '-' },
    { id: 'average', label: 'Average', value: stats.average === undefined || stats.daysRaced < 1 ? '-' : String(whole(stats.average)) },
  ];
}

/** The line under the calendar: "9 of the last 14 days". */
export function calendarLine(cells: readonly CalendarCell[]): string {
  const n = cells.filter((c) => c.raced).length;
  return n === 0 ? 'No races in the last 14 days.' : `Raced ${n} of the last 14 days.`;
}

// ---- Ghost replay (P1.12) ---------------------------------------------------------------------------------------------------------

export interface ReplayCompare {
  top: string;
  yours: string | null;
  /** Whole seconds between the two, never negative. */
  gapSeconds: number | null;
  /** "You were 6 s slower than the top run." */
  verdict: string;
}

/** Your time beside the top run's. `yourMs` is absent for a viewer without a finished run on that day. */
export function replayCompare(topMs: number | undefined, yourMs: number | undefined): ReplayCompare {
  const top = topMs === undefined ? '-' : formatTime(topMs);
  if (topMs === undefined || yourMs === undefined) return { top, yours: yourMs === undefined ? null : formatTime(yourMs), gapSeconds: null, verdict: '' };
  const gap = Math.round(Math.abs(yourMs - topMs) / 1000);
  const verdict =
    gap === 0 ? 'Level with the top run.' : yourMs > topMs ? `You were ${gap} s slower than the top run.` : `You beat the top run by ${gap} s.`;
  return { top, yours: formatTime(yourMs), gapSeconds: gap, verdict };
}

/** How far through the replay, 0 to 1 (0 when it has no length yet). */
export function replayProgress(t: number, durationMs: number): number {
  if (!Number.isFinite(t) || !Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.min(1, Math.max(0, t / durationMs));
}

// ---- Ribbons (P1.3) ---------------------------------------------------------------------------------------------------------------

/** "2 of 3 ribbons left". */
export function ribbonsLeftLine(left: number, perDay: number): string {
  const n = Math.max(0, Math.min(perDay, Math.floor(left)));
  return `${n} of ${perDay} ribbon${perDay === 1 ? '' : 's'} left`;
}

/** A build as short caption lines: `Drive gear: 24-tooth gear`. */
export function buildLines(build: Readonly<Record<string, string>>): string[] {
  return Object.entries(build)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([socket, part]) => `${socketLabel(socket)}: ${partLabel(part)}`);
}

// ---- Saboteur Saturday (P2) -----------------------------------------------------------------------------------------------------

/** One design as a sentence: `The Music Box: a worn mainspring in the Spring socket.` */
export function designLine(design: SaboteurDesign): string {
  return `${MACHINE_TITLES[design.machine] ?? 'A machine'}: a ${partLabel(design.partId).toLowerCase()} in the ${socketLabel(design.socket).toLowerCase()} socket.`;
}

const REJECTIONS: Readonly<Record<SaboteurRejection, string>> = {
  unknown: 'That choice is not on the list. Pick again.',
  unreachable: 'Hands cannot reach that socket. Pick another.',
  runs_fine: 'That part does not break the machine. Pick one that does.',
  no_fix: 'Nothing in the tray could mend that. Pick another part.',
};

/** Why the server refused a design, in the workshop's words. */
export const rejectionLine = (reason: SaboteurRejection | undefined): string =>
  (reason && REJECTIONS[reason]) ?? 'That design was not accepted. Try another.';
