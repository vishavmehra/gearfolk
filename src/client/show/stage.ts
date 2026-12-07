// The opening-night overlay: a DOM theatre laid over the splash or the game. `playShow` builds it, follows the show's timeline from the server clock
// (so a post opened mid-show joins at the right scene) and removes itself at the end or when the player taps. CSS (`show.css`) does all the moving.

import '../styles/tokens.css';
import './show.css';
import { medalHtml, watchMedals } from '../gazette/medal';
import { paintPaper, paintPlaque } from '../ui/paint-dom';
import { SHOW_TIMELINE, showClock } from '../../shared/show';
import type { Show, ShowPhase } from '../../shared/show';

export interface PlayOptions {
  /** Where the overlay mounts (the page's body). */
  host: HTMLElement;
  /** Server time in epoch ms: the page's clock plus its offset from the server's. */
  clock: () => number;
  /** The fanfare as the curtain rises: given only by the expanded game, never by the inline splash. */
  fanfare?: () => void;
  /** The lit window of the town the curtain rises on (the splash's machine window); the page outside it is dimmed. Without it the page stays lit. */
  spot?: () => DOMRect | null;
  /** Called once when the show is over or skipped. */
  onClose?: (why: 'skip' | 'end') => void;
}

export interface ShowHandle {
  /** The overlay's root element. */
  readonly element: HTMLElement;
  /** Ends the show now (a skip). Safe to call twice. */
  close(): void;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** Velvet strips per curtain half, and the bulbs of the footlights. */
const STRIPS = 9;
const BULBS = 9;
/** A late joiner is not given the fanfare once the curtain has been rising this long. */
const FANFARE_WINDOW_MS = 2_000;
const RISE_AT = SHOW_TIMELINE.find((p) => p.phase === 'rise')!.at;
/** The closing fade (matches `.show` transition). */
const FADE_MS = 300;

/** The scalloped pelmet and its brass trim: flat shapes in one SVG that stretches to the width (the shapes are fills only, so stretching cannot thicken a line). */
const PELMET = (() => {
  const scallops = (y: number, drop: number): string => {
    let d = `M0 0H100V${y}`;
    for (let i = 0; i < 12; i++) d += `a4.1667 ${drop} 0 0 1 -8.3333 0`;
    return `${d}Z`;
  };
  return `<svg class="show-pelmet" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${scallops(24, 14)}" fill="#c9a227"/><path d="${scallops(21, 13)}" fill="#174747"/></svg>`;
})();

/** The brass bead-and-tassel fringe along the hem of a curtain half. `id` keeps the two patterns apart. */
const hem = (id: string): string =>
  `<svg class="show-hem" height="16" aria-hidden="true" focusable="false"><defs><pattern id="${id}" width="9" height="16" patternUnits="userSpaceOnUse"><rect x="3.5" y="0" width="2" height="11" fill="#7a5f12"/><circle cx="4.5" cy="12.5" r="2.6" fill="#c9a227"/></pattern></defs><rect width="100%" height="16" fill="url(#${id})"/></svg>`;

const strips = (): string => '<i></i>'.repeat(STRIPS);

/** The overlay's HTML. Every player-supplied string is escaped (names go through `medalHtml`, which escapes and only trusts https images). */
function markup(show: Show): string {
  const title = `Opening night, ${show.town}, season ${show.season}`;
  const seats = show.top
    .map(
      (g, i) =>
        `<li class="show-seat${i === 0 ? ' is-first' : ''}" style="--i:${i}"><i class="show-rank">${i + 1}</i>${medalHtml(g.name, g.snoovatarUrl)}<span class="show-name">${esc(g.name)}</span></li>`
    )
    .join('');
  const house =
    show.top.length > 0
      ? `<ul class="show-house" aria-label="In the stalls tonight: the season's best">${seats}</ul>`
      : '<ul class="show-house" aria-label="The stalls are open"><li class="show-empty">The stalls are open. Race to take a seat next season.</li></ul>';
  return (
    `<div class="show-spot" aria-hidden="true"></div>` +
    `<div class="show-stage">` +
    `<div class="show-cloth is-l" aria-hidden="true">${strips()}${hem('show-hem-l')}</div>` +
    `<div class="show-cloth is-r" aria-hidden="true">${strips()}${hem('show-hem-r')}</div>` +
    PELMET +
    `<div class="show-rail" aria-hidden="true"></div>` +
    `<div class="show-plaque" role="heading" aria-level="1" aria-label="${esc(title)}"><span class="show-kicker" aria-hidden="true">Opening Night</span><span class="show-sub" aria-hidden="true">${esc(show.town)} · Season ${show.season}</span></div>` +
    `<div class="show-card"><small>Curtain call</small><b>Season ${show.season + 1} begins tomorrow</b><em>Thank you, ${esc(show.town)}.</em></div>` +
    `</div>` +
    `<div class="show-foot" aria-hidden="true">${Array.from({ length: BULBS }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>` +
    house +
    `<button class="show-skip" type="button" aria-label="Skip opening night">Skip</button>`
  );
}

/** Plays `show` over `opts.host` from wherever the clock says it has got to. */
export function playShow(show: Show, opts: PlayOptions): ShowHandle {
  const root = document.createElement('div');
  root.className = 'show';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', `Opening night, ${show.town}, season ${show.season}. Tap to skip.`);
  root.dataset.phase = showClock(show, opts.clock()).phase;
  root.innerHTML = markup(show);
  const joinedAt = opts.clock() - show.startAt;
  if (joinedAt > 500) root.classList.add('is-snap'); // a late joiner starts in the scene on stage: nothing slides in from the beginning
  opts.host.append(root);

  const plaque = root.querySelector<HTMLElement>('.show-plaque')!;
  const card = root.querySelector<HTMLElement>('.show-card')!;
  const spot = root.querySelector<HTMLElement>('.show-spot')!;
  const skip = root.querySelector<HTMLButtonElement>('.show-skip')!;
  const stopMedals = watchMedals(root);

  const paint = (): void => {
    paintPlaque(plaque, { label: '' }); // the painted brass; the words on it are DOM text
    paintPaper(card, { rule: false });
    const rect = opts.spot?.() ?? null;
    spot.hidden = rect === null;
    if (rect) Object.assign(spot.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  };
  paint();
  const resizer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => paint());
  resizer?.observe(plaque);
  resizer?.observe(root);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let phase: ShowPhase | null = null;

  const close = (why: 'skip' | 'end'): void => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    resizer?.disconnect();
    stopMedals();
    root.removeEventListener('click', onTap);
    document.removeEventListener('keydown', onKey);
    root.classList.add('is-closing'); // the fade; the overlay no longer catches taps
    setTimeout(() => root.remove(), FADE_MS);
    opts.onClose?.(why);
  };
  const onTap = (e: Event): void => {
    e.stopPropagation();
    close('skip');
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close('skip');
  };
  root.addEventListener('click', onTap);
  document.addEventListener('keydown', onKey);

  const step = (): void => {
    if (closed) return;
    const c = showClock(show, opts.clock());
    if (c.phase === 'over') return close('end');
    if (c.phase !== 'waiting' && c.phase !== phase) {
      phase = c.phase;
      root.dataset.phase = c.phase;
      if (c.phase === 'rise' && opts.fanfare && opts.clock() - show.startAt - RISE_AT < FANFARE_WINDOW_MS) opts.fanfare();
    }
    timer = setTimeout(step, Math.max(16, c.next));
  };
  step();
  if (root.classList.contains('is-snap')) setTimeout(() => root.classList.remove('is-snap'), 80);
  skip.focus({ preventScroll: true });

  return { element: root, close: () => close('skip') };
}
