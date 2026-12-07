// @vitest-environment jsdom
// The Tinkerer's cabinet in a DOM: the glass-fronted grid in the Season pane (lit and dim medallions, the hint on tap), and the "New badge" moment on the score
// card. Layout is not measured here (jsdom has none): the e2e spec measures the tap targets in a real browser.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CABINET_BADGES, cabinetBadge } from '../../src/shared/badges';
import type { CabinetBadgeId, CabinetEarned } from '../../src/shared/badges';
import { COACH_KEY } from '../../src/client/ui/coach';
import { createCabinet, medallionFor } from '../../src/client/ui/cabinet';
import { store } from '../../src/client/ui/storage';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { CARD, fakeController, makeInit, type FakeController } from './fixtures';
import { RICH_CARD, serveApi, STATS } from './p1-fixtures';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;
let fetchMock: ReturnType<typeof vi.fn>;

const q = <T extends HTMLElement>(sel: string, within: ParentNode = root): T => {
  const el = within.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const all = <T extends HTMLElement>(sel: string, within: ParentNode = root): T[] => [...within.querySelectorAll<T>(sel)];
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
};
const callsTo = (path: string): unknown[][] => fetchMock.mock.calls.filter((c) => String(c[0]).split('?')[0] === path);

const EARNED: CabinetEarned = { 'first-repair': '2026-12-08', 'swift-hands': '2026-12-09' };

function mount(ctrl: FakeController, over: Parameters<typeof serveApi>[0] = {}): void {
  fetchMock = vi.fn(serveApi({ 'GET /api/stats': () => ({ body: { ...STATS, badges: EARNED } }), ...over }));
  vi.stubGlobal('fetch', fetchMock);
  ui = mountRaceUi(root, ctrl, makeInit());
  const letter = q<HTMLElement>('.gf-letter').closest<HTMLElement>('.gf-overlay');
  if (letter && !letter.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
}
const finished = (newBadges?: CabinetBadgeId[]): FakeController => fakeController({ phase: 'finished', card: RICH_CARD, ...(newBadges ? { newBadges } : {}) }, { card: RICH_CARD });

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the cabinet grid in the Season pane', () => {
  const open = async (): Promise<HTMLElement> => {
    mount(fakeController({ phase: 'fixing' }));
    ui?.open('stats');
    await settle();
    return q('.gf-cabinet');
  };

  it('lays out every badge of the catalogue as a button, lit when earned and dim when not', async () => {
    const cab = await open();
    const buttons = all<HTMLButtonElement>('button.gf-badge', cab);
    expect(buttons).toHaveLength(CABINET_BADGES.length);
    expect(buttons.map((b) => b.querySelector('.gf-badge-name')?.textContent)).toEqual(CABINET_BADGES.map((b) => b.name));
    expect(all('.gf-badge.is-lit', cab)).toHaveLength(2);
    expect(all('.gf-badge.is-dim', cab)).toHaveLength(CABINET_BADGES.length - 2);
    expect(q('.gf-cab-grid .gf-badge.is-lit .gf-medal', cab).classList.contains('is-lit')).toBe(true);
    expect(q('.gf-lede', cab).textContent).toContain(`2 of ${CABINET_BADGES.length}`);
  });

  it('is part of the Season pane, between the calendar and the season table', async () => {
    await open();
    const pane = q('.gf-stats-pane');
    const order = [...q('.gf-season', pane).children].map((c) => c.className.split(' ')[0]);
    expect(order.indexOf('gf-cabinet')).toBeGreaterThan(order.indexOf('gf-calendar'));
    expect(order.indexOf('gf-cabinet')).toBeLessThan(order.indexOf('gf-board'));
  });

  it('names every medallion for a screen reader, earned or not, and hides the drawing', async () => {
    const cab = await open();
    const [first, , , gold] = all<HTMLButtonElement>('button.gf-badge', cab);
    expect(first?.getAttribute('aria-label')).toMatch(/^First Repair, in the cabinet since /);
    expect(gold?.getAttribute('aria-label')).toBe('Gold Medal, not earned yet. Tap for its hint.');
    for (const svg of all('svg', cab)) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('reads the hint of a dim medallion on tap, and puts it away on a second tap', async () => {
    const cab = await open();
    const gold = all<HTMLButtonElement>('button.gf-badge', cab).find((b) => b.textContent?.includes('Gold Medal'))!;
    expect(q('.gf-cab-name', cab).textContent).toBe('The glass is clean');
    gold.click();
    expect(q('.gf-cab-name', cab).textContent).toBe('Gold Medal');
    expect(q('.gf-cab-hint', cab).textContent).toBe(cabinetBadge('medal-gold').hint);
    expect(q('.gf-cab-state', cab).textContent).toContain('Not earned yet');
    expect(gold.getAttribute('aria-pressed')).toBe('true');
    expect(gold.classList.contains('is-selected')).toBe(true);
    gold.click();
    expect(gold.getAttribute('aria-pressed')).toBe('false');
    expect(q('.gf-cab-name', cab).textContent).toBe('The glass is clean');
  });

  it('moves the plaque to the medallion tapped last, and says since when a lit one is held', async () => {
    const cab = await open();
    const by = (name: string): HTMLButtonElement => all<HTMLButtonElement>('button.gf-badge', cab).find((b) => b.textContent?.includes(name))!;
    by('Encore').click();
    by('Swift Hands').click();
    expect(by('Encore').getAttribute('aria-pressed')).toBe('false');
    expect(q('.gf-cab-name', cab).textContent).toBe('Swift Hands');
    expect(q('.gf-cab-state', cab).textContent).toMatch(/^In the cabinet since Dec 9\./);
  });

  it('draws an empty cabinet in the town\'s voice when nothing has been earned', () => {
    const cab = createCabinet();
    cab.draw({});
    expect(cab.el.querySelectorAll('.gf-badge.is-lit')).toHaveLength(0);
    expect(cab.el.querySelector('.gf-lede')?.textContent).toContain('Nothing in the case yet');
  });

  it('draws a medallion with a rim, rivets, a face and a glyph for every id, in the tier\'s colour', () => {
    for (const b of CABINET_BADGES) {
      const lit = medallionFor(b.id, true);
      expect(lit.querySelector('.gf-medal-rim'), b.id).not.toBeNull();
      expect(lit.querySelectorAll('.gf-medal-rivets circle'), b.id).toHaveLength(12);
      expect(lit.querySelector('.gf-medal-glyph')?.children.length, b.id).toBeGreaterThan(0);
      expect(lit.classList.contains(b.tier === 1 ? 'gf-medal--brass' : b.tier === 2 ? 'gf-medal--teal' : 'gf-medal--lamp'), b.id).toBe(true);
    }
  });
});

describe('the new-badge moment on the score card', () => {
  it('is not there when the finish earned nothing', () => {
    mount(finished());
    expect(q<HTMLElement>('.gf-newbadge').hidden).toBe(true);
  });

  it('shows each new badge with its medallion, its name and its hint, above the time', () => {
    mount(finished(['first-repair', 'swift-hands']));
    const moment = q<HTMLElement>('.gf-newbadge');
    expect(moment.hidden).toBe(false);
    expect(moment.getAttribute('role')).toBe('status');
    const rows = all('.gf-newbadge-row', moment);
    expect(rows.map((r) => q('.gf-newbadge-name', r).textContent)).toEqual(['First Repair', 'Swift Hands']);
    expect(rows.map((r) => q('.gf-newbadge-eyebrow', r).textContent)).toEqual(['New badge', 'New badge']);
    expect(q('.gf-newbadge-hint', rows[1]!).textContent).toBe(cabinetBadge('swift-hands').hint);
    expect(all('.gf-medal.is-lit', moment)).toHaveLength(2);
    expect(all('.gf-medal-rays', moment)).toHaveLength(2); // the flourish; the stylesheet plays it only when motion is welcome
    const pane = q('.gf-sheet .gf-pane');
    const order = [...pane.children];
    expect(order.indexOf(moment)).toBeGreaterThan(order.indexOf(q('.gf-standing', pane)));
    expect(order.indexOf(moment)).toBeLessThan(order.indexOf(q('.gf-time', pane)));
  });

  it('counts the badges past the third instead of stacking them', () => {
    mount(finished(['first-repair', 'week-streak', 'swift-hands', 'saltwind', 'all-machines']));
    const moment = q('.gf-newbadge');
    expect(all('.gf-newbadge-row', moment)).toHaveLength(3);
    expect(moment.textContent).toContain('and 2 more in the cabinet.');
  });

  it('opens the cabinet in the Season pane from its button', async () => {
    mount(finished(['first-repair']));
    const open = q<HTMLButtonElement>('.gf-newbadge-open');
    expect(open.textContent).toBe('Open the cabinet');
    open.click();
    await settle();
    expect(callsTo('/api/stats')).toHaveLength(1);
    expect(q<HTMLElement>('.gf-stats-pane').hidden).toBe(false);
    expect(all('.gf-cabinet .gf-badge.is-lit')).toHaveLength(2);
  });

  it('goes when the next run begins', () => {
    const ctrl = finished(['first-repair']);
    mount(ctrl);
    expect(q<HTMLElement>('.gf-newbadge').hidden).toBe(false);
    ctrl.set({ phase: 'fixing', card: undefined, newBadges: undefined });
    expect(q<HTMLElement>('.gf-newbadge').hidden).toBe(true);
  });

  it('ignores an id that is not in the catalogue', () => {
    mount(finished(['first-repair', 'not-a-badge' as CabinetBadgeId]));
    expect(all('.gf-newbadge-row')).toHaveLength(1);
  });

  it('is not shown for a practice card that earned nothing', () => {
    mount(fakeController({ phase: 'finished', card: CARD }, { card: CARD }));
    expect(q<HTMLElement>('.gf-newbadge').hidden).toBe(true);
  });
});

describe('rules for the cabinet', () => {
  const FILES = ['src/client/ui/cabinet.ts', 'src/client/styles/cabinet.css', 'src/shared/badges.ts', 'src/server/core/badges.ts'];
  it('carries no outbound link, no free-text control and no inline handler or style attribute', () => {
    for (const f of FILES) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/https?:\/\//);
      expect(src, f).not.toMatch(/<(input|textarea|select)\b/i);
      expect(src, f).not.toMatch(/\bon(click|load|error)\s*=/i);
      expect(src, f).not.toMatch(/setAttribute\(\s*['"]style['"]/);
    }
  });
  it('keeps every medallion button at least 44 px tall and wide', () => {
    const css = readFileSync('src/client/styles/cabinet.css', 'utf8');
    const grid = /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\((\d+)px/.exec(css);
    const tall = /\.gf-badge\s*\{[^}]*min-height:\s*(\d+)px/.exec(css);
    expect(Number(grid?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(tall?.[1])).toBeGreaterThanOrEqual(44);
    expect(css).toMatch(/\.gf-newbadge \.gf-newbadge-open/); // the one button on the plate keeps the small ghost's 44 px (panes.css)
  });
  it('plays the flourish only when the player has not asked for less motion', () => {
    const css = readFileSync('src/client/styles/cabinet.css', 'utf8').replace(/\r\n/g, '\n'); // a Windows checkout may give CRLF
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/, '');
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)/);
    expect(outside.replace(/@keyframes[\s\S]*?\n\}\n/g, '')).not.toMatch(/animation:\s*gf-/); // no animation is started outside the no-preference block
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none/);
  });
});
