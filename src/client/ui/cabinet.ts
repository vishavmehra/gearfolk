// The Tinkerer's cabinet (client): a glass-fronted case of painted medallions in the Season pane, and the "New badge" moment on the score card.
// The catalogue is `shared/badges.ts` (authored words only); the server says which badges a player holds. Taps only: a medallion is a button that reads its
// story on the plaque beneath the case. Lit brass medallions are earned; dim silhouettes are not, and show their hint when tapped.

import '../styles/cabinet.css';
import type { CabinetBadgeId, CabinetEarned, CabinetTier } from '../../shared/badges';
import { CABINET_BADGES, cabinetBadge } from '../../shared/badges';
import type { DayKey } from '../../shared/api';
import { button, h } from './dom';
import type { PaneCtx } from './pane';

/** The most "New badge" rows the score card draws: the rest are counted. */
const MOST_NEW = 3;
const RAYS = 10;

// ---- The medallion ---------------------------------------------------------------------------------------------------------------

/** What each glyph draws, on a 48 x 48 face: strokes only, so the stylesheet inks them. Authored here, never from a payload. */
const GLYPHS: Readonly<Record<CabinetBadgeId, string>> = {
  // a cog
  'first-repair': '<circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="2.4"/><path d="M24 8v6M24 34v6M8 24h6M34 24h6M12.7 12.7l4.2 4.2M31.1 31.1l4.2 4.2M35.3 12.7l-4.2 4.2M16.9 31.1l-4.2 4.2"/>',
  // a bell
  'week-streak': '<path d="M13 34h22l-3-5v-8a8 8 0 0 0-16 0v8z"/><path d="M20.5 38a3.5 3.5 0 0 0 7 0M24 9v4"/>',
  // a stopwatch
  'swift-hands': '<circle cx="24" cy="27" r="13"/><path d="M24 27v-8M19 8h10M24 8v6M36 14l3-3"/>',
  // a medal on its ribbon, with a star
  'medal-gold': '<path d="M15 6l6 14M33 6l-6 14"/><circle cx="24" cy="30" r="11"/><path d="M24 24l2 4.2 4.6.6-3.3 3.2.8 4.6-4.1-2.2-4.1 2.2.8-4.6-3.3-3.2 4.6-.6z"/>',
  // a sparkle
  'clean-repair': '<path d="M22 6l3.4 12.6L38 22l-12.6 3.4L22 38l-3.4-12.6L6 22l12.6-3.4z"/><path d="M37 30v10M32 35h10"/>',
  // an eye
  'sharp-eye': '<path d="M5 24c6-9 12-13 19-13s13 4 19 13c-6 9-12 13-19 13S11 33 5 24z"/><circle cx="24" cy="24" r="6"/><circle cx="24" cy="24" r="1.8"/>',
  // a repeat
  encore: '<path d="M11 25a13 13 0 0 1 22-9"/><path d="M34 7v10H24"/><path d="M37 23a13 13 0 0 1-22 9"/><path d="M14 41V31h10"/>',
  // waves
  saltwind: '<path d="M5 16q3.5-5 7 0t7 0t7 0t7 0t7 0M5 26q3.5-5 7 0t7 0t7 0t7 0t7 0M5 36q3.5-5 7 0t7 0t7 0t7 0t7 0"/>',
  // a skyline
  'all-machines': '<path d="M6 40h36M10 40V26h9v14M20 40V12h10v28M31 40V24h7v16M24 18h2M24 24h2M24 30h2"/>',
  // three steps and a star
  podium: '<path d="M7 40V30h11v10zM18 40V21h12v19zM30 40V27h11v13z"/><path d="M24 6l1.8 3.8 4.2.6-3 2.9.7 4.2-3.7-2-3.7 2 .7-4.2-3-2.9 4.2-.6z"/>',
  // a music box
  'grand-build': '<path d="M7 25h34v15H7zM7 25l4-9h26l4 9"/><path d="M24 25v-9M18 33h12M13 8v6M35 8v6"/>',
  // a clock face
  'great-clock': '<circle cx="24" cy="24" r="16"/><path d="M24 14v10l7 5M24 6v2M42 24h-2M24 42v-2M6 24h2"/>',
  // a crown
  'guild-crown': '<path d="M7 36l2-20 10 9 5-14 5 14 10-9 2 20z"/><path d="M7 41h34"/>',
  // a bolt
  'saboteur-pick': '<path d="M28 5L10 27h12l-3 16 19-24H26z"/>',
};

const TIER_CLASS: Readonly<Record<CabinetTier, string>> = { 1: 'gf-medal--brass', 2: 'gf-medal--teal', 3: 'gf-medal--lamp' };
const TIER_WORD: Readonly<Record<CabinetTier, string>> = { 1: 'Brass rim', 2: 'Teal enamel rim', 3: 'Gilt rim' };

/** A painted medallion for one badge: a rimmed disc with rivets, a cream face and its glyph. `lit` is a badge the player holds; the rest are silhouettes. Decorative: the buttons that hold it carry the words. */
export function medallionFor(id: CabinetBadgeId, lit: boolean, opts: { burst?: boolean } = {}): HTMLElement {
  const badge = cabinetBadge(id);
  const rivets = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return `<circle cx="${(32 + Math.cos(a) * 26).toFixed(2)}" cy="${(32 + Math.sin(a) * 26).toFixed(2)}" r="1.5"/>`;
  }).join('');
  const rays = opts.burst
    ? `<g class="gf-medal-rays">${Array.from({ length: RAYS }, (_, i) => {
        const a = (i / RAYS) * Math.PI * 2;
        const p = (r: number): string => `${(32 + Math.cos(a) * r).toFixed(2)} ${(32 + Math.sin(a) * r).toFixed(2)}`;
        return `<path d="M${p(35)}L${p(41)}"/>`;
      }).join('')}</g>`
    : '';
  const el = h('span', `gf-medal ${TIER_CLASS[badge.tier]} ${lit ? 'is-lit' : 'is-dim'}`);
  el.innerHTML =
    `<svg viewBox="0 0 64 64" focusable="false" aria-hidden="true">${rays}<circle class="gf-medal-rim" cx="32" cy="32" r="30"/>` +
    `<g class="gf-medal-rivets">${rivets}</g><circle class="gf-medal-face" cx="32" cy="32" r="21"/>` +
    `<g class="gf-medal-glyph" transform="translate(8 8)">${GLYPHS[id]}</g></svg>`;
  return el;
}

/** "Dec 8": the day a badge was earned (the game's words are English), always the UTC day it is keyed by. */
export function sinceWord(day: DayKey): string {
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? day : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// ---- The case --------------------------------------------------------------------------------------------------------------------

export interface Cabinet {
  el: HTMLElement;
  /** Draws the case for the badges the player holds. */
  draw(earned: CabinetEarned): void;
}

/** The glass-fronted case: every badge of the catalogue as a tappable medallion, and a plaque that reads the one that is selected. */
export function createCabinet(): Cabinet {
  let earned: CabinetEarned = {};
  let selected: CabinetBadgeId | null = null;

  const lede = h('p', 'gf-lede', '');
  const grid = h('ul', 'gf-cab-grid');
  const plaqueName = h('strong', 'gf-cab-name', '');
  const plaqueHint = h('span', 'gf-cab-hint', '');
  const plaqueState = h('em', 'gf-cab-state', '');
  const plaque = h('div', 'gf-cab-plaque', plaqueName, plaqueHint, plaqueState);
  plaque.setAttribute('role', 'status');
  const glass = h('div', 'gf-cab-glass', grid);
  const el = h('section', 'gf-cabinet', h('h3', 'gf-h3', 'The Tinkerer’s cabinet'), lede, glass, plaque);
  el.setAttribute('aria-label', 'The Tinkerer’s cabinet');

  const buttons = new Map<CabinetBadgeId, HTMLButtonElement>();
  for (const b of CABINET_BADGES) {
    const btn = h('button', 'gf-badge');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      selected = selected === b.id ? null : b.id;
      paint();
    });
    buttons.set(b.id, btn);
    grid.append(h('li', 'gf-cab-cell', btn));
  }

  function paint(): void {
    const count = CABINET_BADGES.filter((b) => earned[b.id] !== undefined).length;
    lede.textContent =
      count === 0
        ? 'Nothing in the case yet. Every medallion is a goal: tap one to read what it asks.'
        : `${count} of ${CABINET_BADGES.length} in the case. Tap a medallion to read its story.`;
    for (const b of CABINET_BADGES) {
      const btn = buttons.get(b.id)!;
      const day = earned[b.id];
      const lit = day !== undefined;
      btn.className = `gf-badge${lit ? ' is-lit' : ' is-dim'}${selected === b.id ? ' is-selected' : ''}`;
      btn.setAttribute('aria-pressed', String(selected === b.id));
      btn.setAttribute('aria-label', lit ? `${b.name}, in the cabinet since ${sinceWord(day)}` : `${b.name}, not earned yet. Tap for its hint.`);
      btn.replaceChildren(medallionFor(b.id, lit), h('span', 'gf-badge-name', b.name));
    }
    const pick = selected ? cabinetBadge(selected) : null;
    const day = selected ? earned[selected] : undefined;
    plaque.classList.toggle('is-empty', pick === null);
    plaqueName.textContent = pick ? pick.name : 'The glass is clean';
    plaqueHint.textContent = pick ? pick.hint : 'Lit brass is a badge you have won. The dim ones are still waiting.';
    plaqueState.textContent = pick ? (day !== undefined ? `In the cabinet since ${sinceWord(day)}. ${TIER_WORD[pick.tier]}.` : `Not earned yet. ${TIER_WORD[pick.tier]}.`) : '';
    plaqueState.hidden = pick === null;
  }

  paint();
  return {
    el,
    draw(next) {
      earned = next;
      paint();
    },
  };
}

// ---- The new-badge moment --------------------------------------------------------------------------------------------------------

export interface NewBadge {
  el: HTMLElement;
  /** Shows the badges this finish earned, or hides the moment when there are none. */
  show(ids: readonly CabinetBadgeId[]): void;
}

/** The "New badge" moment on the score card: a lit medallion drops onto the paper with a ring of rays (still, when the player asks for less motion), and a way to the cabinet. */
export function createNewBadge(ctx: Pick<PaneCtx, 'open'>): NewBadge {
  const el = h('section', 'gf-newbadge');
  el.setAttribute('role', 'status');
  el.hidden = true;
  return {
    el,
    show(ids) {
      const known = ids.filter((id) => CABINET_BADGES.some((b) => b.id === id));
      el.hidden = known.length === 0;
      if (known.length === 0) {
        el.replaceChildren();
        return;
      }
      const rows = known.slice(0, MOST_NEW).map((id) => {
        const b = cabinetBadge(id);
        return h(
          'div',
          'gf-newbadge-row',
          h('span', 'gf-newbadge-medal', medallionFor(id, true, { burst: true })),
          h('div', 'gf-newbadge-text', h('p', 'gf-newbadge-eyebrow', 'New badge'), h('p', 'gf-newbadge-name', b.name), h('p', 'gf-newbadge-hint', b.hint))
        );
      });
      const more = known.length - MOST_NEW;
      el.replaceChildren(
        ...rows,
        ...(more > 0 ? [h('p', 'gf-note gf-note--left', `and ${more} more in the cabinet.`)] : []),
        button('gf-ghost gf-ghost--small gf-newbadge-open', 'Open the cabinet', () => ctx.open('stats'))
      );
    },
  };
}
