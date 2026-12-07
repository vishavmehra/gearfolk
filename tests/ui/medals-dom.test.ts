// @vitest-environment jsdom
// Medals, par and the Clean Repair seal in the panels: the par on the letter and the HUD, the medal that drops as the clock runs, the strip and the bonus row on the
// score card, and the small medal on a board row. A fake controller, a stubbed API, the real panels.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScoreCard } from '../../src/shared/api';
import { COACH_KEY } from '../../src/client/ui/coach';
import { pointsRows } from '../../src/client/ui/format';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { CLEAN_BONUS, medalFor, parFor, silverLimit } from '../../src/shared/race';
import { BOARD, CARD, fakeController, makeInit, PRACTICE_CARD, type FakeController } from './fixtures';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;

const q = <T extends HTMLElement>(sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const text = (sel: string): string => (q(sel).textContent ?? '').replace(/\s+/g, ' ').trim();

const init = makeInit();
const PAR = parFor(init.challenge);

/** The fixtures' card with a medal over it, as the server lays it. */
const medalled = (over: Partial<ScoreCard> = {}): ScoreCard => ({ ...CARD, par: PAR, medal: 'gold', ...over });
const CLEAN: ScoreCard = medalled({ clean: CLEAN_BONUS, total: CARD.total + CLEAN_BONUS });

function mount(ctrl: FakeController, dismissLetter = true): void {
  ui = mountRaceUi(root, ctrl, init);
  if (dismissLetter && !q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
}

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the par the fixtures\' day has', () => {
  it('is a whole 5 s, and its Silver limit is 1.5 times it', () => {
    expect(PAR).toBe(50_000);
    expect(silverLimit(PAR)).toBe(75_000);
  });
});

describe('the letter', () => {
  it('shows the par, what each medal asks, and the Clean Repair bonus', () => {
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }), false);
    const par = text('.gf-letter .gf-par');
    expect(par).toContain('Par 0:50');
    expect(par).toContain('Gold by 0:50');
    expect(par).toContain('Silver by 1:15');
    expect(par).toContain('Bronze any finish');
    expect(par).toMatch(/Clean Repair \+50 points for no X-ray, no Helper and a single Run/);
    expect(q('.gf-letter .gf-par').getAttribute('aria-label')).toBe('Par time and medals');
  });
});

describe('the HUD', () => {
  it('shows the par as a chip beside the Ranked chip, and a medal beside the clock that starts Gold', () => {
    mount(fakeController({ phase: 'fixing', elapsedMs: 0 }));
    expect(text('.gf-chip--par')).toBe('Par 0:50');
    expect(q('.gf-chips').children).toHaveLength(2);
    const pill = q('.gf-medalpill');
    expect(pill.dataset.medal).toBe('gold');
    expect(pill.getAttribute('role')).toBe('img');
    expect(pill.getAttribute('aria-label')).toBe('On pace for Gold. Par 0:50');
  });

  it('drops from Gold to Silver at par and to Bronze at 1.5 times par, each drop with its own animation class', () => {
    const ctrl = fakeController({ phase: 'fixing', elapsedMs: 0 });
    mount(ctrl);
    const pill = q('.gf-medalpill');
    ctrl.set({ elapsedMs: 49_000 });
    expect(pill.dataset.medal).toBe('gold');
    expect(pill.classList.contains('is-dropping')).toBe(false);
    ctrl.set({ elapsedMs: 51_000 });
    expect(pill.dataset.medal).toBe('silver');
    expect(pill.getAttribute('aria-label')).toBe('On pace for Silver. Par 0:50');
    expect(pill.classList.contains('is-dropping')).toBe(true);
    ctrl.set({ elapsedMs: 74_000 });
    expect(pill.dataset.medal).toBe('silver');
    ctrl.set({ elapsedMs: 76_000 });
    expect(pill.dataset.medal).toBe('bronze');
    ctrl.set({ elapsedMs: 900_000 });
    expect(pill.dataset.medal).toBe('bronze'); // never below Bronze
  });

  it('settles on the medal the card earned when the run finishes, and lets the clock drive it again for a practice go', () => {
    const ctrl = fakeController({ phase: 'fixing', elapsedMs: 80_000 });
    mount(ctrl);
    const pill = q('.gf-medalpill');
    expect(pill.dataset.medal).toBe('bronze');
    ctrl.set({ phase: 'finished', card: medalled({ medal: 'silver' }), elapsedMs: 80_000 });
    expect(pill.dataset.medal).toBe('silver'); // the server's word, not the local clock's
    expect(pill.getAttribute('aria-label')).toBe('Silver medal earned');
    ctrl.set({ phase: 'fixing', card: undefined, elapsedMs: 0 });
    expect(pill.dataset.medal).toBe('gold');
    expect(pill.getAttribute('aria-label')).toBe('On pace for Gold. Par 0:50');
  });
});

describe('the score card', () => {
  it('shows a Gold medal with its time against par, and the Clean Repair seal and the bonus row for a clean run', () => {
    mount(fakeController({ phase: 'finished', card: CLEAN }));
    const strip = q('.gf-medalstrip');
    expect(strip.hidden).toBe(false);
    expect(strip.classList.contains('is-gold')).toBe(true);
    expect(text('.gf-medalname')).toBe('Gold medal');
    expect(text('.gf-medalnote')).toBe('0:41 against a par of 0:50.');
    expect(q('.gf-medalstrip .gf-medalglyph').getAttribute('aria-label')).toBe('Gold medal');
    expect(q('.gf-medalstrip .gf-cleanseal').getAttribute('aria-label')).toBe('Clean Repair seal');
    expect(text('.gf-cleanname')).toBe('Clean Repair');
    expect(root.querySelector('.gf-medalnote--next')).toBeNull(); // nothing is above Gold
    expect(text('.gf-row--clean')).toContain('Clean Repair');
    expect(text('.gf-row--clean')).toContain('50 of 50');
  });

  it('keeps the table adding up to the total with the bonus row in it', () => {
    mount(fakeController({ phase: 'finished', card: CLEAN }));
    const pts = [...root.querySelectorAll('.gf-rows:not(.gf-rows--pending) .gf-row-pts')].map((e) => Number((e.firstChild as Text).data));
    expect(pts.reduce((a, b) => a + b, 0)).toBe(CLEAN.total);
    expect(text('.gf-total strong')).toBe(String(CLEAN.total));
  });

  it('shows Silver and what Gold needed, with no seal and no bonus row, for a run that used the lens', () => {
    mount(fakeController({ phase: 'finished', card: medalled({ medal: 'silver', ms: 61_000 }) }));
    expect(text('.gf-medalname')).toBe('Silver medal');
    expect(text('.gf-medalnote')).toBe('1:01 against a par of 0:50.');
    expect(text('.gf-medalnote--next')).toBe('Gold needs 0:50 or less.');
    expect(root.querySelector('.gf-cleanbox')).toBeNull();
    expect(root.querySelector('.gf-row--clean')).toBeNull();
  });

  it('shows Bronze and what Silver and Gold needed', () => {
    mount(fakeController({ phase: 'finished', card: medalled({ medal: 'bronze', ms: 120_000 }) }));
    expect(text('.gf-medalname')).toBe('Bronze medal');
    expect(text('.gf-medalnote--next')).toBe('Silver needs 1:15 or less; Gold 0:50.');
  });

  it('earns a medal in practice too, with the bonus in the table, and says it is not on the board', () => {
    mount(fakeController({ phase: 'finished', card: { ...PRACTICE_CARD, par: PAR, medal: 'gold', clean: CLEAN_BONUS, total: PRACTICE_CARD.total + CLEAN_BONUS }, ranked: false }));
    expect(text('.gf-medalname')).toBe('Gold medal');
    expect(root.querySelector('.gf-row--clean')).not.toBeNull();
    expect(text('.gf-standing')).toMatch(/Practice run/);
  });

  it('hides the strip for a card that carries no medal (an older server)', () => {
    mount(fakeController({ phase: 'finished', card: CARD }));
    expect(q('.gf-medalstrip').hidden).toBe(true);
  });
});

describe('pointsRows', () => {
  it('lists the Clean Repair row after Style, capped at the bonus, and the rows add up to the total', () => {
    const card: ScoreCard = { ...CARD, flourish: 20, clean: CLEAN_BONUS, total: CARD.total + 20 + CLEAN_BONUS };
    const { rows, total } = pointsRows(card);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift', 'flourish', 'clean']);
    expect(rows.find((r) => r.id === 'clean')).toEqual({ id: 'clean', label: 'Clean Repair', points: CLEAN_BONUS, max: CLEAN_BONUS });
    expect(rows.reduce((s, r) => s + r.points, 0)).toBe(total);
  });
  it('has no row, and no gap, for a card without the bonus', () => {
    const { rows } = pointsRows(CARD);
    expect(rows.map((r) => r.id)).toEqual(['fix', 'speed', 'precision', 'thrift']);
  });
});

describe('the board', () => {
  it('gives each row a medal for its time against the day\'s par', () => {
    mount(fakeController({ phase: 'fixing' }));
    q<HTMLButtonElement>('.gf-top-right button:last-child').click(); // Board
    const rows = [...q('ol.gf-board').querySelectorAll<HTMLElement>('li')].filter((li) => li.querySelector('.gf-ms'));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    const word = (ms: number): string => `${medalFor(ms, PAR)[0].toUpperCase()}${medalFor(ms, PAR).slice(1)} medal`;
    for (const li of rows) {
      const entry = BOARD.find((r) => li.textContent?.includes(`u/${r.name}`));
      expect(entry, li.textContent ?? '').toBeDefined();
      expect(li.querySelector('.gf-ms svg')?.getAttribute('aria-label')).toBe(word(entry?.ms ?? 0));
    }
    expect(rows.map((li) => li.querySelector('.gf-ms svg')?.getAttribute('aria-label')).slice(0, 6)).toEqual([
      'Gold medal',
      'Gold medal',
      'Gold medal',
      'Gold medal',
      'Silver medal',
      'Silver medal',
    ]);
    expect(rows[0].querySelector('.gf-ms')?.textContent).toBe('0:31');
  });
});
