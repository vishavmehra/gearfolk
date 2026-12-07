// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharpEyeOption, SharpEyeResponse } from '../../src/shared/sharp-eye';
import { chipView, chooserNote, crowdLine, partName, sharpEyeLine } from '../../src/client/ui/sharp-eye';
import { mountSharpEye } from '../../src/client/splash/sharp-eye';
import { drawCondition } from '../../src/client/splash/conditions';
import { challengeFor } from '../../src/shared/race';
import { glyphFor } from '../../src/client/splash/sharp-eye-glyphs';
import { pointsRows } from '../../src/client/ui/format';
import type { ScoreCard } from '../../src/shared/api';

const OPTIONS: SharpEyeOption[] = [
  { id: 'governor_wheel', family: 'spur_gear' },
  { id: 'main_spring', family: 'spring' },
  { id: 'arbor', family: 'shaft' },
  { id: 'cylinder_wheel', family: 'spur_gear' },
];
const open = (): SharpEyeResponse => ({ day: '2026-12-14', status: 'open', options: OPTIONS });
const locked = (guess = 'arbor'): SharpEyeResponse => ({ day: '2026-12-14', status: 'locked', options: OPTIONS, guess });
const revealed = (guess: string | undefined, over: Partial<NonNullable<SharpEyeResponse['reveal']>> = {}): SharpEyeResponse => ({
  day: '2026-12-14',
  status: 'revealed',
  options: OPTIONS,
  ...(guess ? { guess } : {}),
  reveal: { answer: 'main_spring', called: guess === 'main_spring', bonus: guess === 'main_spring' ? 40 : 0, ...over },
});

describe('the words of Sharp Eye', () => {
  it('names the tab for each state, and says what the player needs to hear', () => {
    expect(chipView(null)).toBeNull();
    expect(chipView({ day: 'd', status: 'off' })).toBeNull();
    expect(chipView(open())).toMatchObject({ tone: 'open', line1: 'Sharp Eye', line2: 'Make a guess' });
    expect(chipView(locked())).toMatchObject({ tone: 'locked', line2: 'Your call: Arbor' });
    expect(chipView({ day: 'd', status: 'locked', options: OPTIONS })).toBeNull(); // the run started with no guess: nothing to show
    expect(chipView(revealed('main_spring'))).toMatchObject({ tone: 'win', line1: 'Sharp Eye: you called it', line2: '+40 points' });
    expect(chipView(revealed('arbor'))).toMatchObject({ tone: 'miss', line1: 'Not this time:', line2: 'it was the main spring' });
    expect(chipView(revealed(undefined))).toMatchObject({ tone: 'info', line2: 'It was the main spring' });
  });

  it('adds the crowd after the close: "41% called it"', () => {
    const crowd = { pct: 41, guesses: 29 };
    expect(crowdLine(crowd)).toBe('41% called it');
    expect(chipView(revealed('main_spring', { crowd }))?.line2).toBe('+40 points · 41% called it');
    expect(chipView(revealed('arbor', { crowd }))?.spoken).toBe('Not this time: it was the main spring. 41% called it.');
    expect(chipView(revealed('main_spring', { bonus: 0, crowd }))?.line2).toBe('41% called it'); // the day closed before the player raced: no points to name
  });

  it('writes the score card line, the part names and the note under the chips', () => {
    expect(sharpEyeLine({ called: true, bonus: 40, answer: 'main_spring' })).toBe('Sharp Eye: you called it.');
    expect(sharpEyeLine({ called: false, bonus: 0, answer: 'cylinder_wheel' })).toBe('Not this time: it was the cylinder wheel.');
    expect(partName('SOCKET_DriveGear')).toBe('drive gear');
    expect(chooserNote(locked())).toMatch(/Locked in/);
    expect(chooserNote(revealed('arbor'))).toBe('Not this time: it was the main spring.');
  });

  it('counts the bonus as its own row on the points table, so no "Other" line appears', () => {
    const card: ScoreCard = { fix: 300, speed: 200, precision: 100, thrift: 80, total: 720, ms: 40_000, ranked: true, practice: false, sharpEye: { called: true, bonus: 40, answer: 'main_spring' } };
    const { rows, total } = pointsRows(card);
    expect(rows.find((r) => r.id === 'sharp')).toMatchObject({ label: 'Sharp Eye', points: 40, max: 50 });
    expect(rows.some((r) => r.id === 'other')).toBe(false);
    expect(rows.reduce((n, r) => n + r.points, 0)).toBe(total);
    expect(pointsRows({ ...card, total: 680, sharpEye: { called: false, bonus: 0, answer: 'arbor' } }).rows.some((r) => r.id === 'sharp')).toBe(false);
  });

  it('draws a glyph for every family and a fallback for an unknown part, with no text and no URL in it', () => {
    for (const family of ['spur_gear', 'bevel_gear', 'spring', 'shaft', 'governor', 'escapement', 'pendulum', 'ratchet', 'flywheel', 'part'] as const) {
      const svg = glyphFor(family);
      expect(svg, family).toMatch(/^<svg viewBox="0 0 32 32"/);
      expect(svg, family).not.toMatch(/<text|https?:/);
    }
  });
});

describe('the card', () => {
  let stage: HTMLElement;
  const tab = (): HTMLButtonElement => stage.querySelector<HTMLButtonElement>('.sharp-tab')!;
  const overlay = (): HTMLElement => document.querySelector<HTMLElement>('.sharp')!;
  const chips = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.sharp-chip')];
  const go = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.sharp-go')!;
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    document.body.innerHTML = '<section class="stage" id="stage"></section>';
    stage = document.getElementById('stage')!;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows nothing, and takes no room, when Sharp Eye is off for this viewer', async () => {
    const eye = mountSharpEye({ stage, load: async () => ({ day: 'd', status: 'off' }) });
    await eye.start('Runs slow.');
    expect(tab().hidden).toBe(true);
    expect(stage.classList.contains('has-sharp')).toBe(false);
    expect(overlay().hidden).toBe(true);
  });

  it('makes a guess by taps: the tab opens the chooser, a chip picks, Lock in sends it, and the tab then shows the locked call', async () => {
    const send = vi.fn(async (pick: string) => locked(pick));
    const eye = mountSharpEye({ stage, load: async () => open(), send });
    await eye.start('Runs about 0.5 times too fast.');
    expect(tab().hidden).toBe(false);
    expect(tab().textContent).toContain('Make a guess');
    expect(stage.classList.contains('has-sharp')).toBe(true);

    tab().click();
    expect(overlay().hidden).toBe(false);
    expect(overlay().querySelector('.sharp-q')?.textContent).toBe('Runs about 0.5 times too fast. Which part is at fault?');
    expect(chips().map((c) => c.querySelector('.sharp-name')?.textContent)).toEqual(['Governor wheel', 'Main spring', 'Arbor', 'Cylinder wheel']);
    expect(chips().every((c) => c.querySelector('svg'))).toBe(true);
    expect(go().getAttribute('aria-disabled')).toBe('true'); // nothing picked yet

    go().click();
    expect(send).not.toHaveBeenCalled();
    chips()[2]!.click();
    expect(chips()[2]!.getAttribute('aria-pressed')).toBe('true');
    chips()[1]!.click(); // changing the mind is free until Lock in
    expect(chips().map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false']);
    expect(go().getAttribute('aria-disabled')).toBe('false');
    go().click();
    await settle();
    expect(send).toHaveBeenCalledExactlyOnceWith('main_spring');

    expect(tab().textContent).toContain('locked in');
    expect(tab().textContent).toContain('Your call: Main spring');
    expect(go().hidden).toBe(true);
    chips()[0]!.click(); // locked: a tap on another chip changes nothing
    expect(chips().map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false']);
    expect(chips().every((c) => c.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('puts the answer nowhere in the page until the reveal', async () => {
    const eye = mountSharpEye({ stage, load: async () => locked('arbor') });
    await eye.start('Runs slow.');
    tab().click();
    expect(document.body.innerHTML).not.toMatch(/Faulty|is-answer|you called it|Not this time/);
  });

  it('reveals the call and marks the faulty part, with the crowd once the day has closed', async () => {
    const eye = mountSharpEye({ stage, load: async () => revealed('arbor', { crowd: { pct: 41, guesses: 29 } }) });
    await eye.start('Runs slow.');
    expect(tab().className).toContain('sharp-tab--miss');
    expect(tab().textContent).toContain('it was the main spring');
    expect(tab().getAttribute('aria-label')).toBe('Not this time: it was the main spring. 41% called it.');
    tab().click();
    const answer = chips().find((c) => c.classList.contains('is-answer'));
    expect(answer?.querySelector('.sharp-name')?.textContent).toBe('Main spring');
    expect(answer?.textContent).toContain('Faulty');
    expect(chips().find((c) => c.classList.contains('is-pick'))?.querySelector('.sharp-name')?.textContent).toBe('Arbor');
    expect(overlay().querySelector('.sharp-note')?.textContent).toContain('41% called it');
  });

  it('celebrates a correct call', async () => {
    const eye = mountSharpEye({ stage, load: async () => revealed('main_spring') });
    await eye.start('Runs slow.');
    expect(tab().className).toContain('sharp-tab--win');
    expect(tab().textContent).toContain('Sharp Eye: you called it');
    expect(tab().textContent).toContain('+40 points');
  });

  it('says so and lets the player tap again when the guess does not go through, and takes the server\'s word on a 409', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string }) => (init?.method === 'POST' ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => open() })));
    const eye = mountSharpEye({ stage });
    await eye.start('Runs slow.');
    tab().click();
    chips()[0]!.click();
    go().click();
    await settle();
    expect(overlay().querySelector('.sharp-note')?.textContent).toMatch(/did not go through/);
    expect(go().getAttribute('aria-disabled')).toBe('false'); // the pick is kept
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { method?: string }) => (init?.method === 'POST' ? { ok: false, status: 409, json: async () => ({}) } : { ok: true, status: 200, json: async () => locked('arbor') })));
    go().click();
    await settle();
    await settle();
    expect(tab().textContent).toContain('Your call: Arbor');
  });

  it('closes on the cross, the backdrop and Escape, and hands focus back to the tab', async () => {
    const eye = mountSharpEye({ stage, load: async () => open() });
    await eye.start('Runs slow.');
    for (const close of [() => overlay().querySelector<HTMLElement>('.sharp-x')!.click(), () => overlay().click(), () => overlay().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
      tab().click();
      expect(overlay().hidden).toBe(false);
      close();
      expect(overlay().hidden).toBe(true);
      expect(document.activeElement).toBe(tab());
    }
  });

  it('shares the window\'s corner with the workshop plaque: one corner, holding both', async () => {
    drawCondition(challengeFor('2026-12-14', '2026-12-06'), stage); // a Monday: Fair weather
    const eye = mountSharpEye({ stage, load: async () => open() });
    await eye.start('Runs slow.');
    const corner = stage.querySelector('.stage-corner')!;
    expect(stage.querySelectorAll('.stage-corner')).toHaveLength(1);
    expect([...corner.children].map((c) => c.className.split(' ')[0]).sort()).toEqual(['cond-tag', 'sharp-tab']);
    expect(corner.contains(tab())).toBe(true);
  });

  it('asks again for a locked guess when nudged, but not too often, and not before a guess exists', async () => {
    const load = vi.fn(async () => locked('arbor'));
    const eye = mountSharpEye({ stage, load });
    eye.nudge();
    expect(load).not.toHaveBeenCalled();
    await eye.start('Runs slow.');
    expect(load).toHaveBeenCalledTimes(1);
    eye.nudge(); // inside the gap since the last read
    expect(load).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
    eye.nudge();
    expect(load).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('survives a failed read: the tab stays hidden and the page is untouched', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const eye = mountSharpEye({ stage, load: async () => Promise.reject(new Error('down')) });
    await eye.start('Runs slow.');
    expect(tab().hidden).toBe(true);
    warn.mockRestore();
  });
});

describe('the layout rules', () => {
  const css = readFileSync(resolve(__dirname, '../../src/client/splash/sharp-eye.css'), 'utf8');
  const rule = (selector: string): string => new RegExp(`${selector.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it('keeps every target at least 44 px', () => {
    expect(rule('.sharp-tab')).toMatch(/min-height:\s*44px/);
    expect(rule('.sharp-chip')).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/);
    expect(rule('.sharp-x')).toMatch(/width:\s*44px[^}]*height:\s*44px/);
    expect(rule('.sharp-foot')).toMatch(/min-height:\s*44px/);
  });

  it('puts the tab inside the machine\'s window, out of the grid, so the Start medallion and the rows stay where they were', () => {
    const splash = readFileSync(resolve(__dirname, '../../src/client/splash/splash.css'), 'utf8');
    expect(/\.stage-corner\s*\{([^}]*)\}/.exec(splash)?.[1]).toMatch(/position:\s*absolute/); // the corner the tab shares with the workshop plaque
    expect(rule('.sharp-tab')).not.toMatch(/position:\s*absolute/);
    expect(rule('.sharp')).toMatch(/position:\s*fixed/);
  });

  it('uses only the palette: no gradient, no blur', () => {
    expect(css).not.toMatch(/gradient|blur|backdrop-filter/);
  });
});
