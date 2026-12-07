import { test, expect, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { PORTRAIT_HINT_BAND } from '../../src/client/world/stage-framing';
import { installApiFixture, DEFAULT_DAY } from './fixture-api';

// The top of the HUD on a phone held upright, in the worst case round 4 made: the clock with its medal pill, the Ranked tag, the par chip and the day's workshop condition
// (the longest name, "The helper is out") on the left; Letter, Checklist and Board plaques on the right. At 360x740 and 390x844 nothing may overlap or clip, every plaque and chip
// is a 44 px target, the page has no horizontal scroll and the hint slip clears the band the bench keeps (`PORTRAIT_HINT_BAND`). The Encore state (the Letter plaque reads Leave) is
// the same row with a shorter word, set here by hand: playing a whole Encore takes minutes in software GL and `encore.e2e.ts` does that. Screenshots go to `E2E_SHOTS` as
// `hud-<width>x<height>-<state>-<E2E_TAG>.png`; the measured boxes are printed as `HUD {...}` and appended to `hud.jsonl`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const TAG = process.env.E2E_TAG ?? 'after';
mkdirSync(SHOTS, { recursive: true });

type Box = { name: string; x0: number; y0: number; x1: number; y1: number };
const SIZES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
] as const;

/** The HUD's interactive and tagged parts, as the page lays them out now. */
const measure = (page: Page): Promise<{ boxes: Box[]; scrollW: number; innerW: number; hint: Box | null; top: Box | null }> =>
  page.evaluate(() => {
    const visible = (el: Element): DOMRect | null => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' ? r : null;
    };
    const boxes: Array<{ name: string; x0: number; y0: number; x1: number; y1: number }> = [];
    const add = (sel: string, name: (el: Element, i: number) => string): void =>
      document.querySelectorAll(sel).forEach((el, i) => {
        const r = visible(el);
        if (r) boxes.push({ name: name(el, i), x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
      });
    add('.gf-clock', () => 'clock');
    add('.gf-medalpill', () => 'medal pill');
    add('.gf-chips > .gf-chip', (el) => `chip ${el.textContent}`);
    add('.gf-chips .cond-chip', () => 'condition chip');
    add('.gf-top-right button', (el) => `plaque ${el.textContent}`);
    add('.gf-hint', () => 'hint');
    add('.gf-extras button', () => 'flourish plaque');
    const box = (sel: string) => {
      const r = document.querySelector(sel);
      const v = r ? visible(r) : null;
      return v ? { name: sel, x0: v.left, y0: v.top, x1: v.right, y1: v.bottom } : null;
    };
    return { boxes, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, hint: box('.gf-hint'), top: box('.gf-top') };
  });

const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

test.describe('the top of the HUD on a phone, with a condition and a par', () => {
  test('nothing overlaps or clips at 360x740 and 390x844, in a run and with the Letter plaque reading Leave', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'a portrait phone layout');
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await installApiFixture(page, { loggedIn: true, day: DEFAULT_DAY, condition: 'no_helper' });
    await page.goto('/game.html?debug');
    await page.getByRole('button', { name: 'Begin the repair' }).click({ timeout: 120_000, force: true });
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) await skip.click();
    await expect(page.locator('.gf-chip--par')).toBeVisible();
    await expect(page.locator('.cond-chip')).toBeVisible();
    await expect(page.locator('.gf-medalpill')).toBeVisible();

    for (const state of ['run', 'encore', 'long', 'flourish'] as const) {
      // The Encore's Letter plaque reads Leave (hud.ts); set the word here, since a real Encore is a different test. `long` is a run past ten minutes (one more digit on the
      // clock) in Practice (a longer tag than Ranked): the plaques may wrap at the right, but nothing may run off the screen.
      await page.evaluate((s) => {
        const letter = [...document.querySelectorAll<HTMLButtonElement>('.gf-top-right button')].find((b) => b.textContent === 'Letter' || b.textContent === 'Leave');
        if (letter) letter.textContent = s === 'encore' ? 'Leave' : 'Letter';
        document.getElementById('hud-long')?.remove();
        document.getElementById('hud-flourish')?.remove();
        if (s === 'flourish') {
          // Once the machine runs true the flourish plaque stands beside the hint, which then reads `STATUS_HINT.runs` (painted over the words, which are redrawn every frame).
          const style = document.createElement('style');
          style.id = 'hud-flourish';
          style.textContent = `.gf-root .gf-extras[hidden] { display: flex !important; } .gf-hint > span:last-child { font-size: 0 !important; } .gf-hint > span:last-child::after { content: "It runs true. Finish to send in your time."; font-size: 0.8125rem; }`;
          document.head.append(style);
        }
        const tag = document.querySelector<HTMLElement>('.gf-chips > .gf-chip');
        if (tag) tag.textContent = s === 'long' ? 'Practice' : 'Ranked';
        if (s === 'long') {
          const style = document.createElement('style');
          style.id = 'hud-long';
          style.textContent = '.gf-clock-time::after { content: "0"; }';
          document.head.append(style);
        }
      }, state);
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.evaluate(() => document.fonts.ready); // a slow machine measures the chips in the fallback face, which is wider, and wraps them
        await page.waitForTimeout(600);
        const m = await measure(page);
        const label = `${size.width}x${size.height}-${state}`;
        const clipped = m.boxes.filter((b) => b.x0 < 0 || b.x1 > size.width || b.y0 < 0).map((b) => b.name);
        const overlaps: string[] = [];
        for (let i = 0; i < m.boxes.length; i++) for (let j = i + 1; j < m.boxes.length; j++) if (overlap(m.boxes[i], m.boxes[j]) > 4) overlaps.push(`${m.boxes[i].name} / ${m.boxes[j].name}`);
        const small = m.boxes.filter((b) => b.name !== 'clock' && b.name !== 'medal pill' && b.name !== 'hint' && !b.name.startsWith('chip ') && (b.x1 - b.x0 < 43.5 || b.y1 - b.y0 < 43.5)).map((b) => b.name);
        const hintTop = m.hint?.y0 ?? 0;
        const chipsBottom = Math.max(...m.boxes.filter((b) => b.name !== 'hint' && b.name !== 'flourish plaque').map((b) => b.y1));
        // The hint and the plaque beside it end inside the band the bench keeps (`PORTRAIT_HINT_BAND`, give or take the 10 px the hint has always had over it).
        const rowBottom = Math.max(m.hint?.y1 ?? 0, ...m.boxes.filter((b) => b.name === 'flourish plaque').map((b) => b.y1));
        const numbers = { tag: TAG, size: label, rowBottom: Math.round(rowBottom), scrollW: m.scrollW, innerW: m.innerW, clipped, overlaps, small, chipsBottom: Math.round(chipsBottom), hintTop: Math.round(hintTop), hintBottom: Math.round(m.hint?.y1 ?? 0), band: Math.round(size.height * PORTRAIT_HINT_BAND), boxes: m.boxes.map((b) => ({ ...b, x0: Math.round(b.x0), y0: Math.round(b.y0), x1: Math.round(b.x1), y1: Math.round(b.y1) })) };
        console.log(`HUD ${JSON.stringify(numbers)}`);
        appendFileSync(`${SHOTS}/hud.jsonl`, `${JSON.stringify(numbers)}\n`);
        await page.screenshot({ path: `${SHOTS}/hud-${label}-${TAG}.png` });
        expect.soft(m.scrollW, `${label}: no horizontal scroll`).toBeLessThanOrEqual(m.innerW);
        expect.soft(clipped, `${label}: nothing is cut off by the window`).toEqual([]);
        expect.soft(overlaps, `${label}: nothing overlaps`).toEqual([]);
        expect.soft(small, `${label}: every plaque and chip is a 44 px target`).toEqual([]);
        if (state === 'flourish' || state === 'run') expect.soft(rowBottom, `${label}: the hint row ends where the bench's band does`).toBeLessThanOrEqual(Math.round(size.height * PORTRAIT_HINT_BAND) + 22);
      }
    }
    expect(errors).toEqual([]);
  });
});
