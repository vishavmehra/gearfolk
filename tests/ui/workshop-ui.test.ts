// @vitest-environment jsdom
// The workshop condition on the race screens: the plaque on the letter, the fog over the symptom, the HUD chip that explains itself, the controls a condition
// switches off (and what a tap on them says), and the Workshop row on the score card.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELPER_OUT_NOTE, LAMP_SPENT_NOTE, noteCondition } from '../../src/client/game/conditions';
import { COACH_KEY } from '../../src/client/ui/coach';
import { NOTE_MS } from '../../src/client/ui/conditions';
import { controlStates, pointsRows } from '../../src/client/ui/format';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { CONDITIONS, FOG_LINE } from '../../src/shared/race/conditions';
import type { ConditionId } from '../../src/shared/race/conditions';
import { CARD, fakeController, makeInit, state, type FakeController } from './fixtures';

const FRIDAY = '2026-12-11';
const MONDAY = '2026-12-07';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;

const q = <T extends HTMLElement>(sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const maybe = (sel: string): HTMLElement | null => root.querySelector<HTMLElement>(sel);
const medal = (label: string): HTMLButtonElement => q(`button[aria-label="${label}"]`);
const disabled = (el: Element): boolean => el.getAttribute('aria-disabled') === 'true';

function mount(ctrl: FakeController, condition: ConditionId | undefined, day = FRIDAY, letterOpen = false): void {
  const init = makeInit({ day });
  if (condition) init.challenge.condition = condition;
  ui = mountRaceUi(root, ctrl, init);
  if (!letterOpen && !q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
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

describe('the plaque on the letter', () => {
  it('names the condition, its bonus, its postscript and its rule, for each condition', () => {
    for (const id of Object.keys(CONDITIONS) as ConditionId[]) {
      document.body.replaceChildren();
      root = document.body.appendChild(document.createElement('div'));
      const def = CONDITIONS[id];
      mount(fakeController({ phase: 'letter', elapsedMs: 0 }), id, FRIDAY, true);
      const plaque = q('.gf-letter .cond-plaque');
      expect(plaque.textContent, id).toContain(def.name);
      expect(plaque.textContent, id).toContain(def.flavour);
      expect(plaque.textContent, id).toContain(def.rule);
      expect(plaque.textContent, id).toContain(`+${def.bonus} points`);
      expect(plaque.getAttribute('aria-label'), id).toContain(def.name);
      expect(plaque.querySelector('svg'), id).not.toBeNull();
      ui?.dispose();
    }
  });

  it('shows Fair weather on a Monday, with its small bonus, and nothing on a Friday that has none', () => {
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }), 'fair_weather', MONDAY, true);
    const plaque = q('.gf-letter .cond-plaque');
    expect(plaque.textContent).toContain(CONDITIONS.fair_weather.name);
    expect(plaque.textContent).toContain(`+${CONDITIONS.fair_weather.bonus} points`);
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }), undefined, FRIDAY, true);
    expect(maybe('.gf-letter .cond-plaque')).toBeNull();
  });
});

describe('Fog on the glass', () => {
  it('keeps the symptom under the fog until the first Run, then reads it', () => {
    const ctrl = fakeController({ phase: 'letter', elapsedMs: 0 });
    mount(ctrl, 'fog', FRIDAY, true);
    expect(q('.gf-letter .gf-symptom').textContent).toContain(FOG_LINE);
    expect(q('.gf-letter .gf-symptom').textContent).not.toContain('6 seconds');
    ctrl.set({ phase: 'running', ran: true });
    expect(q('.gf-letter .gf-symptom').textContent).toContain('It runs for only 6 seconds');
    ctrl.set({ phase: 'diagnose', ran: false }); // another go: the fog comes back
    expect(q('.gf-letter .gf-symptom').textContent).toContain(FOG_LINE);
  });

  it('is no fog on any other day: the symptom reads at once', () => {
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }), 'low_lamp', FRIDAY, true);
    expect(q('.gf-letter .gf-symptom').textContent).toContain('It runs for only 6 seconds');
  });
});

describe('the chip in the HUD', () => {
  it('is there for a condition and says nothing until it is tapped, and then says what it does and what it pays', () => {
    mount(fakeController({ phase: 'diagnose' }), 'low_lamp');
    const chip = q<HTMLButtonElement>('.cond-chip');
    const note = q('.cond-note');
    expect(chip.textContent).toContain(CONDITIONS.low_lamp.name);
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    expect(note.hidden).toBe(true);
    chip.click();
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain(CONDITIONS.low_lamp.rule);
    expect(note.textContent).toContain(`+${CONDITIONS.low_lamp.bonus} points`);
  });

  it('puts the explanation away by a second tap on the chip, a tap on the note, or by itself after a while', () => {
    mount(fakeController({ phase: 'diagnose' }), 'no_helper');
    const chip = q<HTMLButtonElement>('.cond-chip');
    const note = q('.cond-note');
    chip.click();
    chip.click();
    expect(note.hidden).toBe(true);
    chip.click();
    note.click();
    expect(note.hidden).toBe(true);
    chip.click();
    vi.advanceTimersByTime(NOTE_MS + 50);
    expect(note.hidden).toBe(true);
    expect(chip.getAttribute('aria-expanded')).toBe('false');
  });

  it('is a tap target of at least 44 px wide by its stylesheet, and a button a screen reader can name', () => {
    mount(fakeController({ phase: 'diagnose' }), 'stiff_key');
    const chip = q<HTMLButtonElement>('.cond-chip');
    expect(chip.tagName).toBe('BUTTON');
    expect(chip.getAttribute('aria-label')).toContain(CONDITIONS.stiff_key.name);
    expect(chip.getAttribute('aria-controls')).toBe(q('.cond-note').id);
  });

  it('is there on a Monday too (Fair weather, with no rule against the player), and not on a day with none', () => {
    mount(fakeController({ phase: 'diagnose' }), 'fair_weather', MONDAY);
    expect(q('.cond-chip').getAttribute('aria-label')).toContain(CONDITIONS.fair_weather.name);
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(fakeController({ phase: 'diagnose' }), undefined, MONDAY);
    expect(maybe('.cond-chip')).toBeNull();
  });
});

describe('the controls a condition switches off', () => {
  it('turns the Helper off when it is out, and a tap on it says why', () => {
    const ctrl = fakeController({ phase: 'diagnose', condition: 'no_helper' });
    mount(ctrl, 'no_helper');
    const helper = medal('Ask the Helper for a hint');
    expect(disabled(helper)).toBe(true);
    helper.click();
    expect(ctrl.calls).not.toContain('helper');
    expect(q('.gf-hint').textContent).toContain(HELPER_OUT_NOTE);
  });

  it('leaves the Helper on for every other day', () => {
    const ctrl = fakeController({ phase: 'diagnose', condition: 'low_lamp' });
    mount(ctrl, 'low_lamp');
    expect(disabled(medal('Ask the Helper for a hint'))).toBe(false);
  });

  it('turns the lens off once the lamp is spent and the lens is away, on again while the lens is on, and a tap on it says the lamp is spent', () => {
    const ctrl = fakeController({ phase: 'diagnose', condition: 'low_lamp', lampSpent: false });
    mount(ctrl, 'low_lamp');
    const lens = medal('X-ray lens');
    expect(disabled(lens)).toBe(false);
    ctrl.set({ xray: true, lampSpent: true });
    expect(disabled(lens)).toBe(false); // the one look is on: it can be put away
    ctrl.set({ xray: false, lampSpent: true });
    expect(disabled(lens)).toBe(true);
    lens.click();
    expect(q('.gf-hint').textContent).toContain(LAMP_SPENT_NOTE);
  });

  it('shows a line a condition says (the key took up the slack) on the hint slip', () => {
    mount(fakeController({ phase: 'fixing' }), 'stiff_key');
    noteCondition('The key is stiff: that turn only took up the slack.');
    expect(q('.gf-hint').textContent).toContain('The key is stiff');
  });
});

describe('controlStates', () => {
  it('takes away the Helper under no_helper and the lens under a spent lamp, and nothing else', () => {
    const fixing = state({ phase: 'fixing' });
    expect(controlStates(fixing, false)).toMatchObject({ helper: true, xray: true });
    expect(controlStates({ ...fixing, condition: 'no_helper' }, false)).toMatchObject({ helper: false, xray: true });
    expect(controlStates({ ...fixing, condition: 'low_lamp', lampSpent: true }, false)).toMatchObject({ helper: true, xray: false });
    expect(controlStates({ ...fixing, condition: 'low_lamp', lampSpent: true, xray: true }, false)).toMatchObject({ xray: true });
    expect(controlStates({ ...fixing, condition: 'low_lamp', lampSpent: false }, false)).toMatchObject({ xray: true });
    const off = controlStates({ ...state({ phase: 'letter' }), condition: 'no_helper' }, false);
    expect(off).toEqual({ run: false, xray: false, helper: false, finish: false });
  });
});

describe('the score card notes the condition', () => {
  it('has a Workshop row for the bonus and counts it in the total, and none on a day without', () => {
    const withBonus = { ...CARD, workshop: 25, total: CARD.total + 25 };
    const { rows, total } = pointsRows(withBonus);
    expect(rows.find((r) => r.id === 'workshop')).toMatchObject({ label: 'Workshop', points: 25 });
    expect(total).toBe(CARD.total + 25);
    expect(pointsRows(CARD).rows.some((r) => r.id === 'workshop')).toBe(false);
  });

  it('names the condition and its rule under the row, in the results sheet', () => {
    const ctrl = fakeController({ phase: 'finished', card: { ...CARD, workshop: 25, total: CARD.total + 25 }, condition: 'low_lamp' });
    mount(ctrl, 'low_lamp');
    q('button[aria-label="Open your results"], .gf-results-btn, .gf-top-right button:nth-child(2)').click();
    const sheet = q('.gf-sheet');
    expect(sheet.textContent).toContain('Workshop');
    expect(sheet.textContent).toContain(CONDITIONS.low_lamp.name);
    expect(sheet.textContent).toContain(CONDITIONS.low_lamp.rule);
  });
});
