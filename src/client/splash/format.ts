// Pure copy and number formatting for the inline views (splash and Gazette). No DOM, no Devvit imports: unit-tested in node.

import type { DayKey, InitResponse, Live } from '../../shared/api';
import type { RepairSymptom } from '../../shared/game/content';

/** Elapsed time as `m:ss`: 41234 becomes `0:41`, 125000 becomes `2:05`. Anything that is not a finite number of milliseconds reads `0:00`. */
export function formatMs(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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
export function liveLine(live: Live, isToday: boolean): string {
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
export function startNote(init: Pick<InitResponse, 'today' | 'postDay' | 'user'>): string | null {
  if (init.user === null) return 'Log in to Reddit to rank your time. You can still practice.';
  if (init.postDay !== init.today) return 'This race is closed. Practice runs do not rank.';
  const streak = init.user.streak > 0 ? ` Streak: ${init.user.streak} ${init.user.streak === 1 ? 'day' : 'days'}.` : '';
  if (init.user.rankedDone) return `Your time is on the board.${streak}`;
  return init.user.streak > 0 ? `Race today to keep your streak (${init.user.streak}).` : null;
}
