// @vitest-environment jsdom
// The repair checklist: the steps for a repair day and a Grand Build Sunday, crossing and uncrossing, keeping (per day and machine, one versioned key), the count,
// focus and Escape, the HUD's Checklist plaque, and the scroll painter that shows the same steps on the 3D bench.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Challenge, DayKey } from '../../src/shared/api';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { challengeFor, grandChallenge, grandStages, stageTitle } from '../../src/shared/race';
import { createChecklist, SCROLL_CUE, type Checklist } from '../../src/client/ui/checklist';
import { CHECKLIST_KEY, checklistFor, readCrossed, writeCrossed, type Keeping } from '../../src/client/ui/checklist-steps';
import { Skins } from '../../src/client/ui/dom';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { COACH_KEY } from '../../src/client/ui/coach';
import { store } from '../../src/client/ui/storage';
import { paintChecklistScroll, SCROLL_TEXT_MIN } from '../../src/client/world/ui/paint';
import { resolveDown, resolvePointer, type Hit } from '../../src/client/touch/resolve';
import { fakeCanvas } from './fake-canvas';
import { fakeController, makeInit } from './fixtures';

const SEASON_START: DayKey = '2026-12-06';
const GRAND_DAY: DayKey = '2026-12-13'; // a Sunday
const addDays = (day: DayKey, n: number): DayKey => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10) as DayKey;
const dayOfMachine = (machine: string): DayKey => {
  for (let n = 0; n < 60; n++) {
    const day = addDays(SEASON_START, n);
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 && challengeFor(day, SEASON_START).machine === machine) return day;
  }
  throw new Error(`no ${machine} day in 60 days`);
};
const repair = (machine = 'music_box'): Challenge => challengeFor(dayOfMachine(machine), SEASON_START);
const grand = (): Challenge => grandChallenge(GRAND_DAY, SEASON_START);

/** A store in memory: the checklist asks for `get` and `set` and nothing more. */
const memory = (): Keeping & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

describe('the steps', () => {
  it('lists the seven things a repair asks, in the order they are done, in the game\'s words', () => {
    const plan = checklistFor(repair('music_box'));
    expect(plan.kind).toBe('repair');
    expect(plan.heading).toBe('Repair checklist');
    expect(plan.steps.map((s) => s.id)).toEqual(['read', 'run1', 'xray', 'pull', 'seat', 'run2', 'finish']);
    const words = plan.steps.map((s) => s.title).join(' | ');
    for (const word of ['letter', 'Run', 'X-ray', 'faulty part', 'tray', 'Finish']) expect(words, word).toContain(word);
    expect(plan.steps.every((s) => s.title !== '' && s.hint !== '' && s.short !== '')).toBe(true);
    expect(new Set(plan.steps.map((s) => s.id)).size).toBe(7);
  });

  it('makes the X-ray lens optional and says what the Clean Repair bonus asks, with the short line for the scroll', () => {
    const xray = checklistFor(repair('music_box')).steps[2];
    expect(xray.id).toBe('xray');
    expect(xray.title).toMatch(/^Optional/);
    expect(xray.title).toContain('X-ray');
    expect(xray.hint).toContain('Clean Repair');
    expect(xray.hint).toMatch(/skip the lens/i);
    expect(xray.short).toBe('X-ray (optional)');
  });

  it('says on a Low lamp day that the lens works once, and on a Helper-out day that the Helper is out (no hint from it either)', () => {
    const lamp = checklistFor({ ...repair('music_box'), condition: 'low_lamp' }).steps;
    expect(lamp[2].hint).toContain('works once');
    expect(lamp[2].hint).toContain('Clean Repair');
    expect(lamp[2].short).toBe('X-ray (once only)');
    expect(lamp[5].hint).toContain('Helper can give a hint'); // the Helper is still there on a Low lamp day
    const out = checklistFor({ ...repair('music_box'), condition: 'no_helper' }).steps;
    expect(out[2].hint).toContain('The Helper is out today');
    expect(out[2].hint).toContain('Clean Repair');
    expect(out[5].hint).not.toContain('can give a hint');
    expect(out[5].hint).toContain('Helper is out');
    expect(checklistFor({ ...repair('music_box'), condition: 'fog' }).steps[2].hint).not.toContain('Helper is out');
  });

  it('winds the key before Run on a machine that has one, and just says Run on one that does not', () => {
    expect(checklistFor(repair('music_box')).steps[1].title).toMatch(/^Wind the key and press Run/);
    expect(checklistFor(repair('windmill')).steps[1].title).toMatch(/^Press Run/);
    expect(checklistFor(repair('windmill')).steps[5].title).toBe('Press Run again');
  });

  it('gives the day\'s symptom and the machine in the heading lines', () => {
    const c = repair('music_box');
    const plan = checklistFor(c);
    expect(plan.eyebrow).toContain(`Repair no. ${c.seasonDay}`);
    expect(plan.eyebrow).toContain('The Music Box');
    expect(plan.job.length).toBeGreaterThan(10);
  });

  it('keeps every short line short enough to set in large type on the 3D scroll', () => {
    for (const plan of [checklistFor(repair('music_box')), checklistFor(grand())]) {
      expect(plan.steps.length).toBe(7);
      for (const step of plan.steps) expect(step.short.length, step.short).toBeLessThanOrEqual(17);
    }
  });

  it('lists the Grand Build\'s seven stages by the names the stage plaque uses', () => {
    const c = grand();
    const plan = checklistFor(c);
    const stages = grandStages(c.machine).stages;
    expect(plan.kind).toBe('grand');
    expect(plan.steps).toHaveLength(7);
    expect(plan.steps.map((s) => s.id)).toEqual(stages.map((s) => s.id));
    stages.forEach((stage, i) => {
      expect(plan.steps[i].title).toBe(`Stage ${i + 1}: ${stageTitle(stage.id, stage.name)}`);
    });
    expect(plan.steps[0].title).toBe('Stage 1: the frame');
    expect(plan.steps[2].hint).toBe('Parts: Music box cylinder.');
    expect(plan.steps[0].hint, 'two of a part are counted, not listed twice').toBe('Parts: 2 x Support bracket.');
    expect(plan.steps[0].short).toBe('Frame');
    expect(plan.steps[6].hint).toContain('wind the key and press Run');
    expect(plan.heading).toBe('Build checklist');
  });

  it('lists the machine\'s parts, naming a part the player may change by its job and not its name', () => {
    const c = repair('music_box');
    const bp = getBlueprint(c.machine);
    const plan = checklistFor(c);
    expect(bp).toBeDefined();
    expect(plan.parts).toHaveLength(bp!.sockets.filter((s) => s.family !== 'fastener').length);
    expect(plan.parts.every((p) => p.label.length > 0)).toBe(true);
    expect(plan.partsNote).not.toBeNull();
    // A Grand Build has no answer to hide: every part is named.
    const g = checklistFor(grand());
    expect(g.parts.length).toBeGreaterThan(0);
    expect(g.partsNote).toBeNull();
  });
});

describe('keeping the crossed steps', () => {
  it('keeps them under one small versioned key, per day and machine', () => {
    const k = memory();
    const a = checklistFor(repair('music_box'));
    const b = checklistFor(repair('carousel'));
    writeCrossed(a, new Set(['read', 'xray']), k);
    writeCrossed(b, new Set(['finish']), k);
    expect([...k.map.keys()]).toEqual([CHECKLIST_KEY]);
    expect(CHECKLIST_KEY).toMatch(/:v1$/);
    expect([...readCrossed(a, k)].sort()).toEqual(['read', 'xray']);
    expect([...readCrossed(b, k)]).toEqual(['finish']);
    expect(k.map.get(CHECKLIST_KEY)!.length).toBeLessThan(400);
  });

  it('forgets a day when nothing is crossed, ignores ids that are not steps, and never throws on a bad value', () => {
    const k = memory();
    const a = checklistFor(repair('music_box'));
    writeCrossed(a, new Set(['read']), k);
    writeCrossed(a, new Set(), k);
    expect(readCrossed(a, k).size).toBe(0);
    k.map.set(CHECKLIST_KEY, JSON.stringify({ v: 1, days: { [a.key]: ['read', 'nonsense', 7] } }));
    expect([...readCrossed(a, k)]).toEqual(['read']);
    for (const bad of ['{', 'null', '[]', JSON.stringify({ v: 2, days: { [a.key]: ['read'] } }), JSON.stringify({ v: 1, days: [] }), JSON.stringify({ v: 1, days: { [a.key]: 'read' } })]) {
      k.map.set(CHECKLIST_KEY, bad);
      expect(readCrossed(a, k).size, bad).toBe(0);
    }
  });

  it('keeps the newest twelve days and lets the oldest go', () => {
    const k = memory();
    const plans = Array.from({ length: 15 }, (_, n) => checklistFor(challengeFor(addDays(SEASON_START, n), SEASON_START)));
    plans.forEach((p) => writeCrossed(p, new Set(['read']), k));
    const kept = Object.keys((JSON.parse(k.map.get(CHECKLIST_KEY)!) as { days: Record<string, string[]> }).days);
    expect(kept).toHaveLength(12);
    expect(kept).toEqual(plans.slice(-12).map((p) => p.key));
  });
});

describe('the sheet', () => {
  let skins: Skins;
  let host: HTMLElement;
  let sheet: Checklist | undefined;
  const q = <T extends HTMLElement>(sel: string): T => {
    const el = host.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const steps = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('.gf-ck-step')];
  const mount = (c: Challenge = repair(), keeping: Keeping = memory(), onClosed = (): void => undefined): Checklist => {
    sheet = createChecklist(skins, c, onClosed, keeping);
    host.append(sheet.el);
    return sheet;
  };

  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    document.body.replaceChildren();
    host = document.body.appendChild(document.createElement('div'));
    skins = new Skins();
  });
  afterEach(() => {
    sheet?.dispose();
    sheet = undefined;
    skins.dispose();
  });

  it('is a dialog that opens on the steps with nothing crossed, "0 of 7 done"', () => {
    const s = mount();
    expect(s.isOpen()).toBe(false);
    s.open();
    expect(s.isOpen()).toBe(true);
    const dialog = q('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe(q('h2').id);
    expect(q('h2').textContent).toBe('Repair checklist');
    expect(steps()).toHaveLength(7);
    expect(steps().every((b) => b.getAttribute('role') === 'checkbox' && b.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(q('.gf-ck-count-text').textContent).toBe('0 of 7 done');
    expect(host.querySelectorAll('.gf-ck-part').length).toBe(checklistFor(repair()).parts.length);
  });

  it('crosses a step on a tap, and a second tap takes the line back; the count follows', () => {
    const s = mount();
    s.open();
    steps()[1].click();
    expect(steps()[1].getAttribute('aria-checked')).toBe('true');
    expect(steps()[1].classList.contains('is-done')).toBe(true);
    expect(q('.gf-ck-count-text').textContent).toBe('1 of 7 done');
    steps()[4].click();
    expect(q('.gf-ck-count-text').textContent).toBe('2 of 7 done');
    steps()[1].click();
    expect(steps()[1].getAttribute('aria-checked')).toBe('false');
    expect(steps()[1].classList.contains('is-done')).toBe(false);
    expect(q('.gf-ck-count-text').textContent).toBe('1 of 7 done');
    expect(q<HTMLElement>('.gf-ck-bar-fill').style.width).toBe('14%');
  });

  it('finds the crossed steps as they were after a reload, for that day and machine only', () => {
    const keeping = memory();
    const c = repair();
    const first = mount(c, keeping);
    steps()[0].click();
    steps()[5].click();
    first.dispose();
    host.replaceChildren();
    const again = mount(c, keeping);
    expect(steps().map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false', 'false', 'true', 'false']);
    expect(q('.gf-ck-count-text').textContent).toBe('2 of 7 done');
    again.dispose();
    host.replaceChildren();
    mount(repair('carousel'), keeping);
    expect(steps().every((b) => b.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  it('hands the bench\'s scroll the same steps, crossed or not, and says when they change', () => {
    const s = mount();
    const heard = vi.fn();
    const off = s.onChange(heard);
    expect(s.view().rows).toHaveLength(7);
    expect(s.view().cue).toBe(SCROLL_CUE);
    expect(s.view().rows.every((r) => !r.done)).toBe(true);
    steps()[2].click();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(s.view().rows.map((r) => r.done)).toEqual([false, false, true, false, false, false, false]);
    s.reset();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(s.view().rows.every((r) => !r.done)).toBe(true);
    s.reset(); // nothing to take back: nobody is told
    expect(heard).toHaveBeenCalledTimes(2);
    off();
    steps()[0].click();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('takes focus on opening, closes on Escape, and gives focus back to what opened it', () => {
    const opener = host.appendChild(document.createElement('button'));
    opener.textContent = 'Checklist';
    const closed = vi.fn();
    const s = mount(repair(), memory(), closed);
    opener.focus();
    s.open();
    expect(document.activeElement).toBe(q('.gf-ck-sheet'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(s.isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(closed).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // no longer listening
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the sheet while it is open', () => {
    const outside = host.appendChild(document.createElement('button'));
    const s = mount();
    outside.focus();
    s.open();
    const stops = [...q('.gf-ck-sheet').querySelectorAll<HTMLElement>('button')];
    expect(stops[0].classList.contains('gf-close')).toBe(true);
    expect(stops).toHaveLength(1 + 7 + 1); // close, the steps, Back to the bench
    const tab = (shiftKey: boolean): boolean => !document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    stops[stops.length - 1].focus();
    expect(tab(false)).toBe(true); // handled: the browser's own Tab is stopped
    expect(document.activeElement).toBe(stops[0]);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(stops[stops.length - 1]);
    stops[3].focus();
    tab(false);
    expect(document.activeElement).toBe(stops[4]);
    expect(document.activeElement).not.toBe(outside);
  });

  it('closes from the close button, from Back to the bench and from a tap on the dark margin, and leaves the crossed steps alone', () => {
    const s = mount();
    for (const close of [() => q<HTMLButtonElement>('.gf-close').click(), () => q<HTMLButtonElement>('.gf-ck-back').click(), () => s.el.click()]) {
      s.open();
      steps()[0].click();
      close();
      expect(s.isOpen()).toBe(false);
      steps()[0].click(); // put it back for the next round
      expect(s.view().rows[0].done).toBe(false);
    }
    s.open();
    q('.gf-ck-sheet').click(); // a tap on the paper does not close it
    expect(s.isOpen()).toBe(true);
  });

  it('labels its controls for assistive tech: the close button, the dialog and the count', () => {
    mount().open();
    expect(q('.gf-close').getAttribute('aria-label')).toBe('Close the checklist');
    expect(q('.gf-ck-count-text').getAttribute('aria-live')).toBe('polite');
    expect(q('.gf-ck-seal').getAttribute('role')).toBe('img');
  });
});

describe('the bench scroll painter', () => {
  const face = (done: number[] = []) => {
    const rows = checklistFor(repair()).steps.map((s, i) => ({ label: s.short, done: done.includes(i) }));
    return { heading: 'Repair checklist', rows, cue: SCROLL_CUE };
  };
  const paint = (f = face(), w = 672, h = 900) => {
    const c = fakeCanvas(w, h);
    paintChecklistScroll(c.getContext('2d') as CanvasRenderingContext2D, w, h, f);
    return c;
  };

  it('sets every step in large type, inside the paper, none dropped', () => {
    const c = paint();
    const labels = checklistFor(repair()).steps.map((s) => s.short);
    for (const label of labels) {
      const call = c.calls.find((t) => t.text === label);
      expect(call, label).toBeDefined();
      expect(call!.size, label).toBeGreaterThanOrEqual(SCROLL_TEXT_MIN * 1.5); // 24 design px, scaled 672/448
      expect(call!.weight).toBe(700);
      expect(call!.text.length * call!.size * 0.55, label).toBeLessThanOrEqual(672 - 80 * 1.5 - 22 * 1.5);
    }
    expect(c.calls.some((t) => t.text === 'Repair checklist')).toBe(true);
    expect(c.calls.some((t) => t.text === SCROLL_CUE)).toBe(true);
  });

  it('is much bigger type than the parts list it replaces (29 design px rows of 12)', () => {
    const rows = paint().calls.filter((t) => checklistFor(repair()).steps.some((s) => s.short === t.text));
    expect(rows.length).toBe(7);
    expect(Math.min(...rows.map((r) => r.size)) / 1.5).toBeGreaterThanOrEqual(28);
  });

  it('counts what is crossed off at the foot, for the same steps the sheet crosses', () => {
    expect(paint(face([])).calls.some((t) => t.text === '0 of 7 done')).toBe(true);
    expect(paint(face([0, 3, 6])).calls.some((t) => t.text === '3 of 7 done')).toBe(true);
    // Crossed rows are numbered by a check, not a number: three fewer numerals.
    const numerals = (c: ReturnType<typeof paint>): number => c.calls.filter((t) => /^[1-7]$/.test(t.text)).length;
    expect(numerals(paint(face([]))) - numerals(paint(face([0, 3, 6])))).toBe(3);
  });

  it('paints at the sheet\'s own density as well as at the design size', () => {
    expect(() => paint(face([1]), 448, 600)).not.toThrow();
    expect(paint(face(), 448, 600).calls.find((t) => t.text === 'Finish')!.size).toBeGreaterThanOrEqual(SCROLL_TEXT_MIN);
  });
});

describe('the HUD plaque', () => {
  let ui: RaceUiHandle | undefined;
  let root: HTMLElement;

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

  const plaque = (name: string): HTMLButtonElement => {
    const b = [...root.querySelectorAll<HTMLButtonElement>('.gf-top-right button')].find((x) => x.textContent === name);
    if (!b) throw new Error(`no ${name} plaque`);
    return b;
  };
  const overlay = (): HTMLElement => root.querySelector<HTMLElement>('.gf-ck') as HTMLElement;
  const begin = (): void => root.querySelector<HTMLButtonElement>('.gf-letter .gf-primary')?.click();

  it('stands beside Letter and Board, and opens the sheet without touching the race', () => {
    const ctrl = fakeController({ phase: 'diagnose' });
    ui = mountRaceUi(root, ctrl, makeInit());
    begin();
    const names = [...root.querySelectorAll('.gf-top-right button')].filter((b) => !(b as HTMLElement).hidden).map((b) => b.textContent);
    expect(names).toEqual(['Letter', 'Checklist', 'Board']);
    const before = ctrl.calls.length;
    const clock = root.querySelector('.gf-clock-time')?.textContent;
    expect(overlay().hidden).toBe(true);
    plaque('Checklist').click();
    expect(overlay().hidden).toBe(false);
    expect(ctrl.calls.length, 'no run, X-ray, Helper, finish or restart').toBe(before);
    expect(ctrl.current().phase).toBe('diagnose');
    expect(root.querySelector('.gf-clock-time')?.textContent).toBe(clock);
  });

  it('is the one sheet the scroll opens too, and the scroll reads the same steps', () => {
    ui = mountRaceUi(root, fakeController({ phase: 'diagnose' }), makeInit());
    begin();
    const heard = vi.fn();
    ui.onChecklist(heard);
    ui.openChecklist();
    expect(overlay().hidden).toBe(false);
    (root.querySelectorAll('.gf-ck-step')[2] as HTMLButtonElement).click();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ui.checklistView().rows[2].done).toBe(true);
    expect(root.querySelector('.gf-ck-count-text')?.textContent).toBe('1 of 7 done');
  });

  it('is not opened over the opening letter, or once the run is done, and the clock on it keeps time', () => {
    const ctrl = fakeController({ phase: 'letter', elapsedMs: 0 });
    ui = mountRaceUi(root, ctrl, makeInit());
    ui.openChecklist();
    expect(overlay().hidden, 'the letter is open').toBe(true);
    begin();
    ctrl.set({ phase: 'diagnose', elapsedMs: 41_000 });
    ui.openChecklist();
    expect(overlay().hidden).toBe(false);
    expect(root.querySelector('.gf-ck-clock')?.textContent).toBe('0:41');
    ctrl.set({ phase: 'finished', card: { fix: 300, speed: 200, precision: 100, thrift: 50, total: 650, ms: 41_000, ranked: true, practice: false } });
    expect(overlay().hidden, 'the results come first').toBe(true);
    expect(plaque('Results').hidden).toBe(false);
    expect([...root.querySelectorAll('.gf-top-right button')].find((b) => b.textContent === 'Checklist')?.hasAttribute('hidden')).toBe(true);
  });

  it('starts the list clean on Practice again', () => {
    const ctrl = fakeController({ phase: 'diagnose' });
    ui = mountRaceUi(root, ctrl, makeInit());
    begin();
    ui.openChecklist();
    (root.querySelectorAll('.gf-ck-step')[0] as HTMLButtonElement).click();
    expect(ui.checklistView().rows[0].done).toBe(true);
    ctrl.set({ phase: 'finished', card: { fix: 300, speed: 200, precision: 100, thrift: 50, total: 650, ms: 41_000, ranked: true, practice: false } });
    ctrl.practiceAgain!();
    expect(ui.checklistView().rows.every((r) => !r.done)).toBe(true);
  });
});

describe('a tap on the scroll (the touch resolver)', () => {
  const scroll = (distPx = 0): Hit => ({ kind: 'plaque', name: 'UI_Checklist', distPx });
  const run: Hit = { kind: 'plaque', name: 'UI_Run', distPx: 0 };
  const key: Hit = { kind: 'key', partId: 'winding_key', socket: 'winding_key', distPx: 0 };
  const part: Hit = { kind: 'part', partId: 'spring_a', socket: null, distPx: 6 };

  it('opens the sheet from a tap on bare paper', () => {
    expect(resolvePointer([scroll()], null)).toEqual({ type: 'press', name: 'UI_Checklist' });
  });

  it('does not open from a tap just beside the paper', () => {
    expect(resolvePointer([scroll(7)], null)).toEqual({ type: 'clear' });
  });

  it('never takes a tap from the winding key, a part, or another plaque lying over or near it', () => {
    expect(resolvePointer([scroll(), key], null)).toEqual({ type: 'wind', units: 1 });
    expect(resolvePointer([scroll(), part], null)).toEqual({ type: 'select', partId: 'spring_a', ref: undefined });
    expect(resolvePointer([scroll(), run], null)).toEqual({ type: 'press', name: 'UI_Run' });
  });

  it('lets a press that starts on the scroll still become a drag of the key or a part, as a press on a plain plaque does not', () => {
    expect(resolveDown([scroll(), key])).toEqual({ type: 'key', partId: 'winding_key', socket: 'winding_key', ref: undefined });
    expect(resolveDown([scroll()])).toBeNull();
    expect(resolveDown([run, key])).toBeNull();
  });
});
