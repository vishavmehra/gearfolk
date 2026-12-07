// Pure copy and number formatting for the inline views (splash and Gazette). No DOM, no Devvit imports: unit-tested in node.

import type { DayKey, Guild, GuildStanding, InitResponse, Live } from '../../shared/api';
import { GUILD_LABELS } from '../../shared/lists';
import { DEFAULT_TOWN, townName, townOf } from '../../shared/content/towns';
import type { RepairSymptom } from '../../shared/game/content';

/** Elapsed time as `m:ss`: 41234 becomes `0:41`, 125000 becomes `2:05`. Anything that is not a finite number of milliseconds reads `0:00`. */
export function formatMs(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The splash's day line: "Day 4 · Winch". A town other than the default is named after it: "Day 4 · Winch · Saltwind". */
export function dayLine(seasonDay: number, machine: string, town?: unknown): string {
  return `Day ${seasonDay} · ${machine}${townOf(town) === DEFAULT_TOWN ? '' : ` · ${townName(town)}`}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `2026-12-08` as `Tue 8 Dec` (the UTC calendar day; fixed English names so the text never depends on the viewer's locale). */
export function dayLabel(day: DayKey): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t)) return day;
  const d = new Date(t);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The live line: "12 tinkerers raced today, best 0:41". `isToday` is false on a post pinned to an earlier day. */
export function liveLine(live: Live, isToday: boolean, preview = false): string {
  if (preview) return 'A preview: nobody races this one.';
  const when = isToday ? 'today' : 'that day';
  if (live.racers < 1) return isToday ? 'Nobody has finished yet. Be the first tinkerer.' : 'Nobody raced that day.';
  const who = live.racers === 1 ? '1 tinkerer' : `${live.racers} tinkerers`;
  const best = live.bestMs === null ? '' : `, best ${formatMs(live.bestMs)}`;
  return `${who} raced ${when}${best}`;
}

/** What the machine does wrong, in the townsfolk's plain words. The answer (which part) is never in it. */
export function symptomLine(symptom: RepairSymptom): string {
  if (symptom.kind === 'short_runtime') return `Runs for ${symptom.seconds} s, then stops.`;
  const r = symptom.ratio;
  if (r >= 1.9 && r <= 2.1) return 'Runs twice as fast as it should.';
  if (r > 1.05) return `Runs about ${r.toFixed(1)} times too fast.`;
  if (r < 0.95) return `Drags at about ${Math.round(r * 100)}% of its speed.`;
  return 'Runs a little off.';
}

/** One small line under the live line: the player's own state. `null` when there is nothing to add. */
export function startNote(init: Pick<InitResponse, 'today' | 'postDay' | 'user' | 'preview'>): string | null {
  if (init.preview) return PREVIEW_NOTE;
  if (init.user === null) return 'Log in to Reddit to rank your time. You can still practice.';
  if (init.postDay !== init.today) return 'This race is closed. Practice runs do not rank.';
  const streak = init.user.streak > 0 ? ` Streak: ${init.user.streak} ${init.user.streak === 1 ? 'day' : 'days'}.` : '';
  if (init.user.rankedDone) return `Your time is on the board.${streak}`;
  return init.user.streak > 0 ? `Race today to keep your streak (${init.user.streak}).` : null;
}

// ---- P1 and P2: guild strip and day stamp --------------------------------------------------------------------------------

/** A day with a special flavour gets a stamp on the machine's window: a label and, on Saboteur Saturday, who broke the machine. */
export interface DayStamp {
  label: string;
  /** "Fault by u/mira": only on a Saboteur Saturday whose designer is known. */
  credit?: string;
}

/** The stamp for today's post, or null on an ordinary day. Saboteur Saturday outranks the Grand Build (they never share a day). */
export function dayStamp(init: Pick<InitResponse, 'isSaboteurDay' | 'isGrandBuildDay' | 'saboteurCredit' | 'preview'>): DayStamp | null {
  if (init.preview) return { label: 'Grand Build · Preview' };
  if (init.isSaboteurDay) {
    const name = init.saboteurCredit?.trim();
    return name ? { label: 'Saboteur Saturday', credit: `Fault by u/${name}` } : { label: 'Saboteur Saturday' };
  }
  return init.isGrandBuildDay ? { label: 'Grand Build Sunday' } : null;
}

/** What the splash says about a Sunday Grand Build in place of a symptom (fixed copy: the letter above it is the day's own). */
export const GRAND_SYMPTOM = 'Grandmother’s music box lies in pieces. Build it in seven stages.';

/** What a Grand Build preview post says under the live line: it is practice, whatever the player does on it. */
export const PREVIEW_NOTE = 'Preview: practice only. Nothing here is ranked, and no streak, badge or Great Clock turn is earned.';

/** The splash's day line: "Day 8 · Music Box", and on a Grand Build Sunday "Day 8 · Grand Build Sunday". A moderator's preview has no day number: "Grand Build · Preview". */
export const dayHeading = (init: Pick<InitResponse, 'isGrandBuildDay' | 'preview'>, seasonDay: number, machine: string): string =>
  init.preview ? 'Grand Build · Preview' : `Day ${seasonDay} · ${init.isGrandBuildDay ? 'Grand Build Sunday' : machine}`;

/** The Start medallion's spoken name: it starts the build on a Grand Build Sunday and the repair on any other day. */
export const startLabel = (init: Pick<InitResponse, 'isGrandBuildDay' | 'preview'>, isToday: boolean): string => {
  if (init.preview) return 'Try the Grand Build (preview, not ranked)';
  const what = init.isGrandBuildDay ? 'build' : 'repair';
  return isToday ? `Start today's ${what}` : `Practice this ${what}`;
};

/** One guild's chip on the live strip. `score` is null when only the leader is known. */
export interface GuildChip {
  guild: Guild;
  label: string;
  score: number | null;
  /** True for the guild leading today. */
  lead: boolean;
}

/**
 * The guild chips in standings order (best first). `leading` is the live line's `leadingGuild`, which can move between standings
 * refreshes; without it the first guild leads, once it has scored. With no standings, a known leader still gets its single chip.
 */
export function guildChips(standings: readonly GuildStanding[] | undefined, leading?: Guild): GuildChip[] {
  const rows = [...(standings ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  if (rows.length === 0) return leading ? [{ guild: leading, label: GUILD_LABELS[leading], score: null, lead: true }] : [];
  const top = rows[0];
  const lead = leading ?? (top && top.score > 0 ? top.guild : undefined);
  return rows.map((r) => ({ guild: r.guild, label: GUILD_LABELS[r.guild], score: Math.round(r.score), lead: r.guild === lead }));
}

/** The strip read aloud: "Guilds today: Teal leads with 812, Brass 790." */
export function guildSummary(chips: readonly GuildChip[]): string {
  if (chips.length === 0) return '';
  const parts = chips.map((c) => (c.lead ? `${c.label} leads` : c.label) + (c.score === null ? '' : c.lead ? ` with ${c.score}` : ` ${c.score}`));
  return `Guilds today: ${parts.join(', ')}.`;
}
