// The Gazette as HTML text: a compact summary for the inline post, the full edition for expanded mode. Pure (no DOM), so the tests render it
// from a fixture. Every dynamic string goes through `esc`; the output carries no link, no form field, no inline style and no inline handler.

import type { BoardRow, GazetteData, GazetteHonour, Guild, GuildStanding, LeagueRow, LeagueTown, PartClass } from '../../shared/api';
import { townName } from '../../shared/content/towns';
import { gaugeFill, gazetteLine } from '../../shared/great-clock';
import type { TownId } from '../../shared/content/towns';
import { BADGES, GUILD_LABELS } from '../../shared/lists';
import { dayLabel, formatMs } from '../splash/format';
import { MACHINE_NAMES } from '../world/ui/copy';
import { partLabel } from '../ui/format';
import { medalHtml } from './medal';

export { partLabel };

export type GazetteMode = 'inline' | 'expanded';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escapes text for use inside HTML element content or a quoted attribute. */
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

const guildName = (guild: Guild): string => GUILD_LABELS[guild] ?? String(guild);
const who = (name: string): string => `u/${esc(name)}`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const machineName = (g: GazetteData): string => MACHINE_NAMES[g.machine] ?? 'the machine';

// ---- Small pieces --------------------------------------------------------------------------------------------------------

const CLASS_TAGS: Record<PartClass, { text: string; tone: string }> = {
  exact: { text: 'Intended', tone: 'exact' },
  near: { text: 'Near fix', tone: 'near' },
  wrong: { text: 'Other', tone: 'wrong' },
};

/** A horizontal bar for a share from 0 to 1, drawn as SVG (an attribute carries the width, so no inline style is needed). */
function bar(fraction: number, tone: string): string {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  const width = f === 0 ? 0 : Math.max(2, Math.round(f * 1000) / 10);
  return `<svg class="gz-bar gz-bar-${tone}" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect width="${width}" height="10"/></svg>`;
}

const pip = (guild: Guild): string => `<i class="gz-pip gz-pip-${esc(guild)}" aria-hidden="true"></i>`;
const crown = '<svg class="gz-crown" viewBox="0 0 24 16" aria-hidden="true" focusable="false"><path d="M2 14 1 4l6 4 5-7 5 7 6-4-1 10z"/></svg>';

const section = (title: string, body: string, cls = ''): string =>
  body === '' ? '' : `<section class="gz-section${cls ? ` ${cls}` : ''}"><h2 class="gz-h2">${esc(title)}</h2>${body}</section>`;

const note = (text: string): string => `<p class="gz-text gz-quiet">${esc(text)}</p>`;

/** A line with a medal, a name and a figure. */
const line = (g: GazetteData, name: string, figure: string): string =>
  `<li class="gz-line">${medalHtml(name, g.snoovatars?.[name])}<span class="gz-name">${who(name)}</span><span class="gz-fig">${esc(figure)}</span></li>`;

// ---- Masthead and podium -------------------------------------------------------------------------------------------------

const masthead = (g: GazetteData, town?: TownId): string => `<header class="gz-mast">
  <p class="gz-kicker">${esc(townName(town))}, daily</p>
  <h1 class="gz-title">The Gearfolk Gazette</h1>
  <p class="gz-dateline">${esc(dayLabel(g.day))} · ${esc(machineName(g))} · ${plural(g.racers, 'tinkerer', 'tinkerers')} raced</p>
</header>`;

const podiumRow = (g: GazetteData, row: BoardRow): string =>
  `<li class="gz-row gz-row-${Math.min(row.rank, 3)}"><span class="gz-rank">${row.rank}</span>${medalHtml(row.name, g.snoovatars?.[row.name])}<span class="gz-name">${who(row.name)}</span><span class="gz-pts">${row.total}<small> pts</small></span><span class="gz-time">${formatMs(row.ms)}</span></li>`;

const podium = (g: GazetteData): string =>
  g.podium.length === 0
    ? '<p class="gz-empty">Nobody finished the repair. The workshop lamp stays lit.</p>'
    : `<ol class="gz-podium" aria-label="Podium">${g.podium.slice(0, 3).map((row) => podiumRow(g, row)).join('')}</ol>`;

const honour = (title: string, h: GazetteHonour | null, figure: (v: number) => string): string =>
  h === null
    ? ''
    : `<div class="gz-honour"><h3 class="gz-h3">${esc(title)}</h3><p class="gz-who">${who(h.name)}</p><p class="gz-fig">${esc(figure(h.value))}</p></div>`;

// ---- The expanded edition's sections -------------------------------------------------------------------------------------

/** "How the subreddit solved it": the top parts people seated, as shares. Hidden when the server sent nothing; a quiet line when nobody has finished. */
function solved(g: GazetteData): string {
  if (g.solutions === undefined) return '';
  const rows = [...g.solutions].sort((a, b) => b.share - a.share).slice(0, 5);
  if (rows.length === 0) return g.racers > 0 ? note('No finished builds to count yet.') : '';
  const items = rows
    .map((s) => {
      const tag = s.class === undefined ? null : CLASS_TAGS[s.class];
      const pct = `${Math.round(Math.min(1, Math.max(0, s.share)) * 100)}%`;
      return `<li class="gz-solve"><span class="gz-solve-part">${esc(partLabel(s.partId))}${tag ? `<span class="gz-tag gz-tag-${tag.tone}">${tag.text}</span>` : ''}</span><span class="gz-fig">${pct}</span>${bar(s.share, tag?.tone ?? 'wrong')}</li>`;
    })
    .join('');
  return `<ol class="gz-list gz-solves" aria-label="Share of players by part">${items}</ol>`;
}

/** The rarest build and everyone who found one. */
function rare(g: GazetteData): string {
  const finders = [...new Set([...(g.rareBuild ? [g.rareBuild.name] : []), ...(g.rareFinders ?? [])])];
  if (finders.length === 0) return '';
  const lead = g.rareBuild ? `<p class="gz-text">${who(g.rareBuild.name)} found the rarest build of the day.</p>` : '';
  const chips = finders.map((name) => `<li class="gz-chip">${medalHtml(name, g.snoovatars?.[name])}<span class="gz-name">${who(name)}</span></li>`).join('');
  return `${lead}<ul class="gz-chips" aria-label="Rare build finders">${chips}</ul>`;
}

const standingRow = (s: GuildStanding, lead: boolean, figure: string): string =>
  `<li class="gz-guild${lead ? ' gz-lead' : ''}">${pip(s.guild)}<span class="gz-gcell"><span class="gz-name">${esc(guildName(s.guild))}</span>${lead ? '<span class="gz-tag gz-tag-lead">Leads</span>' : ''}${s.members === undefined ? '' : `<small class="gz-members">${esc(plural(s.members, 'finisher', 'finishers'))}</small>`}</span><span class="gz-fig">${esc(figure)}</span></li>`;

/** The day's guild table. */
function guilds(g: GazetteData): string {
  if (g.guilds === undefined) return '';
  if (g.guilds.length === 0) return g.racers > 0 ? note('No guild has scored yet. Join one from your score card.') : '';
  const rows = [...g.guilds].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const topScore = rows[0]?.score ?? 0;
  return `<ol class="gz-list gz-guilds" aria-label="Guild standings">${rows.map((s, i) => standingRow(s, i === 0 && topScore > 0, `${s.score} pts`)).join('')}</ol>`;
}

const weekLabel = (week: string): string => {
  const m = /^\d{4}-W(\d{2})$/.exec(week);
  return m ? `Week ${Number(m[1])}` : week;
};

/** The weekly Guild Cup: this week's totals and the guild wearing last week's crown. */
function cup(g: GazetteData): string {
  const c = g.cup;
  if (c === undefined) return '';
  const crowned = c.crowned ? `<p class="gz-crowned">${crown}<span>${esc(guildName(c.crowned))} wears the crown this week.</span></p>` : '';
  const rows = [...c.standings].sort((a, b) => b.total - a.total);
  const body =
    rows.length === 0
      ? note('No guild has scored for the Cup yet this week.')
      : `<ol class="gz-list gz-guilds" aria-label="Cup standings, ${esc(weekLabel(c.week))}">${rows.map((s, i) => standingRow({ guild: s.guild, score: s.total }, i === 0 && s.total > 0, `${s.total} pts`)).join('')}</ol>`;
  return `<p class="gz-sub">${esc(weekLabel(c.week))}</p>${crowned}${body}`;
}

/** The weekend duel: two guilds, two bars. */
function duel(g: GazetteData): string {
  const d = g.duel;
  if (d === undefined) return '';
  const top = Math.max(d.scoreA, d.scoreB, 1);
  const side = (guild: Guild, score: number): string =>
    `<li class="gz-side${d.winner === guild ? ' gz-won' : ''}">${pip(guild)}<span class="gz-name">${esc(guildName(guild))}</span><span class="gz-fig">${score} pts</span>${bar(score / top, d.winner === guild ? 'exact' : 'near')}</li>`;
  const verdict = d.winner
    ? `${guildName(d.winner)} won the weekend.`
    : d.scoreA === d.scoreB
      ? 'Dead level so far.'
      : `${guildName(d.scoreA > d.scoreB ? d.a : d.b)} is ahead so far.`;
  return `<p class="gz-sub">Weekend of ${esc(dayLabel(d.weekend))}</p><ul class="gz-list gz-duel" aria-label="${esc(guildName(d.a))} against ${esc(guildName(d.b))}">${side(d.a, d.scoreA)}${side(d.b, d.scoreB)}</ul><p class="gz-text gz-verdict">${esc(verdict)}</p>`;
}

/** The crowd's ribbon winners. */
function ribbons(g: GazetteData): string {
  const rows = g.ribbonsPodium ?? [];
  return rows.length === 0 ? '' : `<ol class="gz-list" aria-label="Ribbons podium">${rows.slice(0, 3).map((r) => line(g, r.name, plural(r.value, 'ribbon', 'ribbons'))).join('')}</ol>`;
}

/** The one-day category badges. */
function badges(g: GazetteData): string {
  const rows = g.badges ?? [];
  if (rows.length === 0) return '';
  const label = (id: string): string => BADGES.find((b) => b.id === id)?.label ?? id;
  return `<ul class="gz-list gz-badges">${rows
    .map((b) => `<li class="gz-line">${medalHtml(b.name, g.snoovatars?.[b.name])}<span class="gz-name">${who(b.name)}</span><span class="gz-tag gz-tag-badge">${esc(label(b.badge))}</span></li>`)
    .join('')}</ul>`;
}

/** Who designed Saturday's fault. */
/** The Great Clock of the day's week: what it stood at and what the town wore for it, with a bar. */
function greatClock(g: GazetteData): string {
  const c = g.greatClock;
  return c === undefined ? '' : `<p class="gz-text gz-clock">${esc(gazetteLine(c))}</p>${bar(gaugeFill(c), c.milestone === 3 ? 'exact' : 'near')}`;
}

function saboteur(g: GazetteData): string {
  const s = g.saboteur;
  if (s === undefined) return '';
  const machine = MACHINE_NAMES[s.machine] ?? 'the machine';
  return `<p class="gz-text">Designed by ${who(s.credit)}, picked by ${esc(plural(s.votes, 'vote', 'votes'))}. The fault was in the ${esc(machine)}.</p>`;
}

// ---- The Town League -----------------------------------------------------------------------------------------------------

const TOWN_NAMES: Record<LeagueTown, string> = { tockton: 'Tockton', saltwind: 'Saltwind' };

/** The town as a small painted plaque: brass rim, enamel face, two rivets (the face and rivets are CSS). */
const townPlaque = (town: LeagueTown): string => `<span class="gz-tplaque gz-tplaque-${town === 'saltwind' ? 'saltwind' : 'tockton'}">${esc(TOWN_NAMES[town] ?? TOWN_NAMES.tockton)}</span>`;

function leagueRow(own: string, r: LeagueRow): string {
  const you = r.subreddit === own;
  return `<tr class="gz-lg-row${you ? ' gz-lg-you' : ''}"><th scope="row"><span class="gz-rank">${r.rank}</span></th><td class="gz-lg-sub"><span class="gz-lg-name">r/${esc(r.subreddit)}</span>${you ? '<span class="gz-tag gz-tag-lead">You</span>' : ''}<span class="gz-lg-meta">${townPlaque(r.town)}<small class="gz-members">${esc(plural(r.finishers, 'finisher', 'finishers'))} this week</small></span></td><td class="gz-lg-pts">${r.score}</td></tr>`;
}

/** "The Town League": the week's top ten subreddits as an antique ledger, with this one's rank. Shown even for one row, with a line about more towns joining. */
function townLeague(g: GazetteData): string {
  const l = g.league;
  if (l === undefined || l.rows.length === 0) return '';
  const label = `Town League standings, ${weekLabel(l.week)}`;
  const head = '<thead><tr><th scope="col">No.</th><th scope="col">Subreddit and town</th><th scope="col">Points</th></tr></thead>';
  const gap = l.you ? `<tr class="gz-lg-gap" aria-hidden="true"><td colspan="3">…</td></tr>${leagueRow(l.subreddit, l.you)}` : '';
  const standing = l.rank !== undefined && l.towns > 1 ? `<p class="gz-text gz-verdict">r/${esc(l.subreddit)} ranks ${l.rank} of ${l.towns} towns this week.</p>` : '';
  const more = l.towns <= 1 ? note('More towns join as other subreddits install Gearfolk.') : '';
  return `<p class="gz-sub">${esc(weekLabel(l.week))}</p><table class="gz-ledger" aria-label="${esc(label)}">${head}<tbody>${l.rows.map((r) => leagueRow(l.subreddit, r)).join('')}${gap}</tbody></table>${standing}${more}`;
}

// ---- Inline highlight ----------------------------------------------------------------------------------------------------

/** The one extra line on the inline summary. Priority: the Saboteur credit, then a rare build, then the leading guild. */
export function highlight(g: GazetteData): { kind: 'saboteur' | 'rare' | 'guild'; label: string; text: string } | null {
  if (g.saboteur) return { kind: 'saboteur', label: 'Saboteur Saturday', text: `fault by u/${g.saboteur.credit}` };
  const finders = [...new Set([...(g.rareBuild ? [g.rareBuild.name] : []), ...(g.rareFinders ?? [])])];
  const first = finders[0];
  if (first !== undefined) return { kind: 'rare', label: 'Rare build', text: finders.length > 1 ? `u/${first} and ${plural(finders.length - 1, 'other', 'others')}` : `found by u/${first}` };
  const lead = (g.guilds ?? []).find((s) => (s.rank ?? 1) === 1 && s.score > 0) ?? (g.guilds ?? []).find((s) => s.score > 0);
  if (lead) return { kind: 'guild', label: 'Guilds', text: `${guildName(lead.guild)} led with ${lead.score}` };
  return null;
}

// ---- The two editions ----------------------------------------------------------------------------------------------------

/** The inline summary: the masthead, the podium, one highlight and the button that opens the full edition. */
function inline(g: GazetteData, town?: TownId): string {
  const h = highlight(g);
  return `<article class="gz gz-inline paper" id="gz-sheet">
${masthead(g, town)}
${podium(g)}
${h ? `<p class="gz-high gz-high-${h.kind}"><strong>${esc(h.label)}</strong> <span>${esc(h.text)}</span></p>` : ''}
<button class="plaque gz-open" id="gz-open" type="button">Read the full Gazette</button>
</article>`;
}

/** The full edition. */
function expanded(g: GazetteData, town?: TownId): string {
  const honours = honour('Fastest Hands', g.fastestHands, formatMs) + honour('Truest Tick', g.truestTick, (v) => `precision ${v}`);
  const streaks = g.streaks.map((s) => `<li class="gz-streak"><span class="gz-name">${who(s.name)}</span><span class="gz-fig">${esc(plural(s.value, 'day', 'days'))}</span></li>`).join('');
  const body = [
    section('The Great Clock', greatClock(g), 'gz-greatclock'),
    section('How the subreddit solved it', solved(g), 'gz-solved'),
    section('Rare build', rare(g)),
    section('The guilds', guilds(g)),
    section('Weekly Guild Cup', cup(g)),
    section('Weekend duel', duel(g)),
    section('The Town League', townLeague(g), 'gz-league'),
    section('Ribbons podium', ribbons(g)),
    section('Badges of the day', badges(g)),
    section('Streak honours', streaks === '' ? '' : `<ol class="gz-list">${streaks}</ol>`),
    section('Saboteur Saturday', saboteur(g)),
    section('Town notes', g.townTeaser === '' ? '' : `<p class="gz-text gz-town">${esc(g.townTeaser)}</p>`),
  ].join('\n');
  return `<article class="gz gz-expanded paper" id="gz-sheet">
${masthead(g, town)}
${section('The podium', podium(g))}
${honours === '' ? '' : `<section class="gz-section gz-honours" aria-label="Honours">${honours}</section>`}
<div class="gz-cols">
${body}
</div>
</article>`;
}

/** The Gazette for `mode`. `town` is the town the server says this subreddit hosts (absent: Tockton). */
export function renderGazette(g: GazetteData, mode: GazetteMode, town?: TownId): string {
  return mode === 'inline' ? inline(g, town) : expanded(g, town);
}

/** Shown while the day's Gazette has not been written yet (`gazette: null`). */
export function renderPending(town?: TownId): string {
  return `<article class="gz gz-pending paper" id="gz-sheet">
<header class="gz-mast"><p class="gz-kicker">${esc(townName(town))}, daily</p><h1 class="gz-title">The Gearfolk Gazette</h1></header>
<p class="gz-empty">The presses are warming. This edition is still being set in type; come back soon.</p>
</article>`;
}

/** Shown when the Gazette could not be fetched. The retry button has id `gz-retry`. */
export function renderError(): string {
  return `<article class="gz gz-pending paper" id="gz-sheet">
<header class="gz-mast"><p class="gz-kicker">Daily edition</p><h1 class="gz-title">The Gearfolk Gazette</h1></header>
<p class="gz-empty">The Gazette is delayed on the road.</p>
<button class="plaque gz-open" id="gz-retry" type="button">Try again</button>
</article>`;
}
