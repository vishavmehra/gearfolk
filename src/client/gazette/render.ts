// The Gazette as HTML text: a compact podium for the inline post, the full edition for expanded mode. Pure (no DOM), so the tests render it
// from a fixture. Every dynamic string goes through `esc`; the output carries no link and no form field.

import type { BoardRow, GazetteData, GazetteHonour, Guild } from '../../shared/api';
import { dayLabel, formatMs } from '../splash/format';
import { MACHINE_NAMES } from '../world/ui/copy';

export type GazetteMode = 'inline' | 'expanded';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escapes text for use inside HTML element content or a quoted attribute. */
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

const GUILD_NAMES: Record<Guild, string> = { brass: 'Brass', walnut: 'Walnut', teal: 'Teal', lamplight: 'Lamplight' };
const who = (name: string): string => `u/${esc(name)}`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const masthead = (g: GazetteData): string => {
  const machine = MACHINE_NAMES[g.machine] ?? 'the machine';
  return `<header class="gz-mast">
  <p class="gz-kicker">Tockton, daily</p>
  <h1 class="gz-title">The Gearfolk Gazette</h1>
  <p class="gz-dateline">${esc(dayLabel(g.day))} · ${esc(machine)} · ${plural(g.racers, 'tinkerer', 'tinkerers')} raced</p>
</header>`;
};

const podiumRow = (row: BoardRow): string =>
  `<li class="gz-row gz-row-${Math.min(row.rank, 3)}"><span class="gz-rank">${row.rank}</span><span class="gz-name">${who(row.name)}</span><span class="gz-pts">${row.total}<small> pts</small></span><span class="gz-time">${formatMs(row.ms)}</span></li>`;

const podium = (rows: BoardRow[]): string =>
  rows.length === 0
    ? '<p class="gz-empty">Nobody finished the repair. The workshop lamp stays lit.</p>'
    : `<ol class="gz-podium" aria-label="Podium">${rows.slice(0, 3).map(podiumRow).join('')}</ol>`;

const honour = (title: string, h: GazetteHonour | null, figure: (v: number) => string): string =>
  h === null
    ? ''
    : `<div class="gz-honour"><h3 class="gz-h3">${esc(title)}</h3><p class="gz-who">${who(h.name)}</p><p class="gz-fig">${esc(figure(h.value))}</p></div>`;

const section = (title: string, body: string): string => (body === '' ? '' : `<section class="gz-section"><h2 class="gz-h2">${esc(title)}</h2>${body}</section>`);

/** The inline summary: the masthead, the podium and the button that opens the full edition. */
function inline(g: GazetteData): string {
  return `<article class="gz gz-inline paper" id="gz-sheet">
${masthead(g)}
${podium(g.podium)}
<button class="plaque gz-open" id="gz-open" type="button">Read the full Gazette</button>
</article>`;
}

/** The full edition. */
function expanded(g: GazetteData): string {
  const honours = honour('Fastest Hands', g.fastestHands, formatMs) + honour('Truest Tick', g.truestTick, (v) => `precision ${v}`);
  const streaks = g.streaks.map((s) => `<li class="gz-streak"><span class="gz-name">${who(s.name)}</span><span class="gz-fig">${esc(plural(s.value, 'day', 'days'))}</span></li>`).join('');
  const guilds = (g.guilds ?? []).map((x) => `<li class="gz-streak"><span class="gz-name">${esc(GUILD_NAMES[x.guild] ?? x.guild)}</span><span class="gz-fig">${x.score} pts</span></li>`).join('');
  return `<article class="gz gz-expanded paper" id="gz-sheet">
${masthead(g)}
${section('The podium', podium(g.podium))}
${honours === '' ? '' : `<section class="gz-section gz-honours" aria-label="Honours">${honours}</section>`}
${section('Streak honours', streaks === '' ? '' : `<ol class="gz-list">${streaks}</ol>`)}
${section('Rare build', g.rareBuild ? `<p class="gz-text">${who(g.rareBuild.name)} found the rarest build of the day.</p>` : '')}
${section('The guilds', guilds === '' ? '' : `<ol class="gz-list">${guilds}</ol>`)}
${section('Town notes', g.townTeaser === '' ? '' : `<p class="gz-text gz-town">${esc(g.townTeaser)}</p>`)}
</article>`;
}

/** The Gazette for `mode`. */
export function renderGazette(g: GazetteData, mode: GazetteMode): string {
  return mode === 'inline' ? inline(g) : expanded(g);
}

/** Shown while the day's Gazette has not been written yet (`gazette: null`). */
export function renderPending(): string {
  return `<article class="gz gz-pending paper" id="gz-sheet">
<header class="gz-mast"><p class="gz-kicker">Tockton, daily</p><h1 class="gz-title">The Gearfolk Gazette</h1></header>
<p class="gz-empty">The presses are warming. This edition is still being set in type; come back soon.</p>
</article>`;
}

/** Shown when the Gazette could not be fetched. The retry button has id `gz-retry`. */
export function renderError(): string {
  return `<article class="gz gz-pending paper" id="gz-sheet">
<header class="gz-mast"><p class="gz-kicker">Tockton, daily</p><h1 class="gz-title">The Gearfolk Gazette</h1></header>
<p class="gz-empty">The Gazette is delayed on the road.</p>
<button class="plaque gz-open" id="gz-retry" type="button">Try again</button>
</article>`;
}
