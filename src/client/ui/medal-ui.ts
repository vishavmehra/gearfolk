// Medals and the Clean Repair seal as painted DOM (round 4, lane MD): the medallion glyph (brass, silver, bronze), the HUD pill that drops from Gold to Silver to
// Bronze as the clock runs, the par ledger on the letter, the strip on the score card and the small glyph on a board row. The glyphs are inline SVG: crisp at 16 px and
// at 72 px, and nothing outside the page is fetched. Every word stays real DOM text.

import '../styles/medals.css';
import type { Medal, ScoreCard } from '../../shared/api';
import { CLEAN_BONUS, medalFor, silverLimit } from '../../shared/race';
import { h } from './dom';
import { formatTime } from './format';

/** The SVG namespace, read from what the HTML parser makes of `<svg>` (so no address is written down in the app); looked up once, on first use. */
let svgNs = '';
function svgNamespace(): string {
  if (!svgNs) {
    const probe = document.createElement('template');
    probe.innerHTML = '<svg></svg>';
    svgNs = probe.content.firstElementChild?.namespaceURI ?? '';
  }
  return svgNs;
}

type Attrs = Record<string, string | number>;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: SVGElement[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(svgNamespace(), tag) as SVGElementTagNameMap[K];
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  for (const kid of kids) el.append(kid);
  return el;
}

/** The three metals: brass is the palette's own, silver and bronze are its cool and warm cousins. `lit` is the highlight, `dark` the shade and the engraving. */
const TONES: Readonly<Record<Medal, { lit: string; mid: string; dark: string }>> = {
  gold: { lit: '#f2da86', mid: '#c9a227', dark: '#7a5f12' },
  silver: { lit: '#f4f6f7', mid: '#b9c0c5', dark: '#6b747a' },
  bronze: { lit: '#e7a877', mid: '#b06a3b', dark: '#6b3a1e' },
};

const INK = '#2a1a0f';
const TEAL = '#1f5c5c';
const CREAM = '#f2e6cf';

/** The medal's name in a sentence ("Gold medal"). */
export const MEDAL_NAMES: Readonly<Record<Medal, string>> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

let serial = 0;

/** A cog with `n` teeth, as the path of its outline. */
function cogPath(cx: number, cy: number, n: number, outer: number, inner: number): string {
  const step = (Math.PI * 2) / n;
  const at = (r: number, a: number): string => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * step - Math.PI / 2;
    pts.push(at(inner, a - 0.3 * step), at(outer, a - 0.16 * step), at(outer, a + 0.16 * step), at(inner, a + 0.3 * step));
  }
  return `M${pts.join(' L')} Z`;
}

/**
 * A painted medallion: a metal disc with a rim, an inner ring, a cog and a lit edge, and with `ribbon` two teal tails under it. `label` makes it an image for
 * assistive tech; without one it is decoration (the words that go with it say the same).
 */
export function medalGlyph(medal: Medal, opts: { label?: string; ribbon?: boolean } = {}): SVGSVGElement {
  const tone = TONES[medal];
  const id = `gf-medal-${++serial}`;
  const tall = opts.ribbon === true;
  const root = svg('svg', { viewBox: tall ? '0 0 64 88' : '0 0 64 64', class: `gf-medalglyph gf-medalglyph--${medal}${tall ? ' has-ribbon' : ''}`, focusable: 'false' });
  if (opts.label) {
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', opts.label);
  } else root.setAttribute('aria-hidden', 'true');
  const stop = (offset: number, colour: string): SVGElement => svg('stop', { offset, 'stop-color': colour });
  root.append(svg('defs', {}, svg('radialGradient', { id, cx: '38%', cy: '30%', r: '75%' }, stop(0, tone.lit), stop(0.55, tone.mid), stop(1, tone.dark))));
  if (tall) {
    root.append(
      svg('path', { d: 'M17 46 H33 V86 L25 78 L17 86 Z', fill: TEAL, stroke: INK, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
      svg('path', { d: 'M31 46 H47 V86 L39 78 L31 86 Z', fill: '#2f7a7a', stroke: INK, 'stroke-width': 2, 'stroke-linejoin': 'round' })
    );
  }
  root.append(
    svg('circle', { cx: 32, cy: 32, r: 29, fill: `url(#${id})`, stroke: INK, 'stroke-width': 3 }),
    svg('circle', { cx: 32, cy: 32, r: 22, fill: 'none', stroke: tone.dark, 'stroke-width': 1.6, opacity: 0.75 }),
    svg('path', { d: cogPath(32, 32, 8, 14, 10), fill: tone.dark, stroke: INK, 'stroke-width': 1.2, 'stroke-linejoin': 'round', opacity: 0.92 }),
    svg('circle', { cx: 32, cy: 32, r: 4, fill: tone.lit, stroke: INK, 'stroke-width': 1.2 }),
    svg('path', { d: 'M11 24 A23 23 0 0 1 26 10', fill: 'none', stroke: '#ffffff', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.55 })
  );
  return root;
}

/** The Clean Repair seal: a teal seal stitched in cream, with a check. */
export function cleanSeal(opts: { label?: string } = {}): SVGSVGElement {
  const root = svg('svg', { viewBox: '0 0 64 64', class: 'gf-cleanseal', focusable: 'false' });
  if (opts.label) {
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', opts.label);
  } else root.setAttribute('aria-hidden', 'true');
  root.append(
    svg('circle', { cx: 32, cy: 32, r: 30, fill: TEAL, stroke: INK, 'stroke-width': 2.5 }),
    svg('circle', { cx: 32, cy: 32, r: 25, fill: 'none', stroke: CREAM, 'stroke-width': 1.8, 'stroke-dasharray': '3.2 2.8' }),
    svg('path', { d: 'M19 33 L28 42 L46 22', fill: 'none', stroke: CREAM, 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  );
  return root;
}

// ---- The HUD pill -----------------------------------------------------------------------------------------------------------

export interface MedalPill {
  el: HTMLElement;
  /** The medal still in reach after `ms` of the race: Gold until par, Silver until 1.5 times par, then Bronze. */
  setTime(ms: number): void;
  /** Fixes the medal the finished run earned (the server's word, which can differ from the local clock's by a second); null lets the clock drive it again. */
  settle(medal: Medal | null): void;
}

/** The medallion beside the HUD clock. It drops a metal when the time passes par, and again at 1.5 times par; the drop is a short slide, not played with reduced motion. */
export function createMedalPill(par: number): MedalPill {
  const el = h('span', 'gf-medalpill');
  el.setAttribute('role', 'img');
  let shown: Medal | null = null;
  let settled = false;
  let lastMs = 0;
  const show = (medal: Medal): void => {
    if (medal === shown) return;
    const drop = shown !== null;
    shown = medal;
    el.dataset.medal = medal;
    el.setAttribute('aria-label', settled ? `${MEDAL_NAMES[medal]} medal earned` : `On pace for ${MEDAL_NAMES[medal]}. Par ${formatTime(par)}`);
    el.replaceChildren(medalGlyph(medal));
    if (drop) {
      el.classList.remove('is-dropping');
      void el.offsetWidth; // restart the animation
      el.classList.add('is-dropping');
    }
  };
  show(medalFor(0, par));
  return {
    el,
    setTime(ms) {
      lastMs = ms;
      if (!settled) show(medalFor(ms, par));
    },
    settle(medal) {
      if (medal === null) {
        if (!settled) return;
        settled = false;
        shown = null; // relabel, and no drop to show
        show(medalFor(lastMs, par));
        return;
      }
      if (settled && shown === medal) return;
      settled = true;
      shown = null;
      show(medal);
      el.classList.remove('is-dropping');
    },
  };
}

// ---- The letter's par ledger ------------------------------------------------------------------------------------------------

/** The par and what each medal asks, and the Clean Repair bonus, for the letter card. */
export function createParLedger(par: number): HTMLElement {
  const entry = (medal: Medal, by: string): HTMLElement =>
    h('li', `gf-par-medal gf-par-medal--${medal}`, medalGlyph(medal), h('span', 'gf-par-words', h('b', '', MEDAL_NAMES[medal]), ' ', h('small', '', by)));
  const ledger = h(
    'section',
    'gf-par',
    h('p', 'gf-par-head', h('strong', '', `Par ${formatTime(par)}`), ' Beat the clock for a medal.'),
    h('ul', 'gf-par-medals', entry('gold', `by ${formatTime(par)}`), entry('silver', `by ${formatTime(silverLimit(par))}`), entry('bronze', 'any finish')),
    h('p', 'gf-par-clean', cleanSeal(), h('span', '', h('b', '', 'Clean Repair '), `+${CLEAN_BONUS} points for no X-ray, no Helper and a single Run.`))
  );
  ledger.setAttribute('aria-label', 'Par time and medals');
  return ledger;
}

// ---- The score card's strip -------------------------------------------------------------------------------------------------

export interface MedalStrip {
  el: HTMLElement;
  /** Shows the medal, the par and the seal of `card`, or hides the strip for a card that carries none. */
  set(card: ScoreCard | undefined): void;
}

/** The strip at the top of the score card: the medal on its ribbon, what it was won against, and the Clean Repair seal when the run had one. */
export function createMedalStrip(): MedalStrip {
  const el = h('section', 'gf-medalstrip');
  el.hidden = true;
  return {
    el,
    set(card) {
      const medal = card?.medal;
      el.hidden = !card || !medal;
      if (!card || !medal) return;
      const par = card.par;
      const name = `${MEDAL_NAMES[medal]} medal`;
      el.className = `gf-medalstrip is-${medal}`;
      el.replaceChildren(
        medalGlyph(medal, { ribbon: true, label: name }),
        h(
          'div',
          'gf-medaltext',
          h('h3', 'gf-medalname', name),
          h('p', 'gf-medalnote', par === undefined ? 'Your time against the day\'s par.' : `${formatTime(card.ms)} against a par of ${formatTime(par)}.`),
          ...(par !== undefined && medal !== 'gold' ? [h('p', 'gf-medalnote gf-medalnote--next', nextMedalLine(medal, par))] : [])
        ),
        ...(card.clean ? [h('div', 'gf-cleanbox', cleanSeal({ label: 'Clean Repair seal' }), h('span', 'gf-cleanname', 'Clean Repair'))] : [])
      );
    },
  };
}

/** What would have earned the next medal up, in a short line. */
export function nextMedalLine(medal: Medal, par: number): string {
  return medal === 'silver' ? `Gold needs ${formatTime(par)} or less.` : `Silver needs ${formatTime(silverLimit(par))} or less; Gold ${formatTime(par)}.`;
}

// ---- A board row ------------------------------------------------------------------------------------------------------------

/** The small medal beside a time on the board: `ms` against `par` (the board's day's par), with a label for assistive tech. */
export function boardMedal(ms: number, par: number): SVGSVGElement {
  const medal = medalFor(ms, par);
  return medalGlyph(medal, { label: `${MEDAL_NAMES[medal]} medal` });
}
