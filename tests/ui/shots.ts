// Screenshots of the DOM panels from the fixture page (tests/ui/preview.html), at a phone and a desktop size.
//   npx vite --config tests/ui/vite.preview.config.ts --port 5290     (one terminal, from the repo root)
//   PREVIEW_URL=http://localhost:5290/tests/ui/preview.html node tests/ui/shots.ts   (another)
// PNGs go to SHOTS_DIR (default notes/shots/U) outside the repo, never committed. Prints any console error or page error the panels raise.

import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5290/tests/ui/preview.html';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/U';
const ONLY = process.env.ONLY?.split(',');

const SIZES = [
  { name: '390x844', width: 390, height: 844, phone: true },
  { name: '1280x800', width: 1280, height: 800, phone: false },
];

interface Shot {
  name: string;
  query: string;
  /** What to do before the picture: clicks, waits, state pushes. */
  steps?: (page: Page) => Promise<void>;
  /** Scroll the sheet's content to the bottom first. */
  bottom?: boolean;
  wait?: number;
}

const tile = (page: Page, text: string): Promise<void> => page.locator('.gf-tile', { hasText: text }).first().click();
const opt = (page: Page, text: string): Promise<void> => page.locator('.gf-opt', { hasText: text }).first().click();

const SHOTS: Shot[] = [
  { name: 'score-rich', query: 's=rich' },
  { name: 'score-rich-bottom', query: 's=rich', bottom: true },
  { name: 'score-closed', query: 's=closed' },
  { name: 'remind-off', query: 's=rich', bottom: true },
  { name: 'remind-on', query: 's=rich&remind=on', bottom: true },
  {
    name: 'remind-tapped',
    query: 's=rich',
    bottom: true,
    steps: async (p) => {
      await p.locator('.gf-remind').click();
      await p.waitForSelector('.gf-remind[aria-pressed="true"]');
    },
  },
  {
    name: 'remind-refused',
    query: 's=rich&remind=refuse',
    bottom: true,
    steps: async (p) => {
      await p.locator('.gf-remind').click();
      await p.waitForSelector('.gf-remind-block', { state: 'hidden' });
    },
  },
  { name: 'score-plain', query: 's=finished' },
  { name: 'board', query: 's=fixing&tab=board' },
  { name: 'guild-picker', query: 's=fixing&tab=guild', wait: 700 },
  { name: 'guild-picker-bottom', query: 's=fixing&tab=guild', bottom: true, wait: 700 },
  { name: 'guild-member', query: 's=member&tab=guild', wait: 700 },
  { name: 'guild-duel', query: 's=duel&tab=guild', wait: 700, bottom: true },
  { name: 'stats', query: 's=fixing&tab=stats', wait: 700 },
  { name: 'stats-bottom', query: 's=fixing&tab=stats', wait: 700, bottom: true },
  { name: 'stats-error', query: 's=fixing&tab=stats&fail=stats', wait: 700 },
  { name: 'stats-loading', query: 's=fixing&tab=stats&slow=1', wait: 500 },
  { name: 'ribbons', query: 's=rich', steps: (p) => tile(p, 'Ribbons gallery'), wait: 700 },
  { name: 'ribbons-bottom', query: 's=rich', steps: (p) => tile(p, 'Ribbons gallery'), wait: 700, bottom: true },
  { name: 'ribbons-locked', query: 's=rich&fail=ribbons', steps: (p) => tile(p, 'Ribbons gallery'), wait: 700 },
  { name: 'saboteur-empty-steps', query: 's=friday&tab=saboteur', wait: 700 },
  {
    name: 'saboteur-design',
    query: 's=friday&tab=saboteur',
    wait: 700,
    steps: async (p) => {
      await p.waitForSelector('.gf-opt');
      await opt(p, 'The Windmill');
      await opt(p, 'Drive gear');
      await opt(p, '36-tooth');
    },
    bottom: true,
  },
  { name: 'saboteur-votes', query: 's=friday&tab=saboteur', wait: 700, bottom: true },
  { name: 'friday-board', query: 's=friday&tab=board' },
  { name: 'saturday-letter', query: 's=saturday' },
  { name: 'runsTrue', query: 's=runsTrue' },
  {
    name: 'decor',
    query: 's=runsTrue',
    steps: async (p) => {
      await p.getByRole('button', { name: 'Add a flourish' }).click();
      await opt(p, 'Tiny bell');
      await p.evaluate(() => window.__ctrl.set({ decor: { a1: 'lamp' } }));
    },
  },
  {
    name: 'replay',
    query: 's=rich',
    steps: async (p) => {
      await tile(p, 'Watch the top run');
      await p.waitForTimeout(500);
      await p.evaluate(() => window.__ctrl.set({ replayState: { playing: true, done: false, t: 14_200, durationMs: 31_400 } }));
    },
  },
  {
    name: 'replay-done',
    query: 's=rich',
    steps: async (p) => {
      await tile(p, 'Watch the top run');
      await p.waitForTimeout(500);
      await p.evaluate(() => window.__ctrl.set({ replayState: { playing: false, done: true, t: 31_400, durationMs: 31_400 } }));
    },
  },
  { name: 'town', query: 's=rich', steps: async (p) => void (await tile(p, 'See Tockton')), wait: 700 },
  {
    name: 'view',
    query: 's=rich',
    steps: async (p) => {
      await tile(p, 'Ribbons gallery');
      await p.waitForSelector('.gf-rcard');
      await p.locator('.gf-rcard', { hasText: 'the_long_spring' }).getByRole('button', { name: 'View' }).click();
    },
    wait: 700,
  },
];

const browser = await chromium.launch();
let problems = 0;
for (const size of SIZES) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.phone ? 2 : 1,
    hasTouch: size.phone,
    isMobile: size.phone,
  });
  for (const shot of SHOTS) {
    if (ONLY && !ONLY.includes(shot.name)) continue;
    const page = await context.newPage();
    const report = (what: string): void => {
      problems++;
      console.log(`${what} ${shot.name} ${size.name}`);
    };
    page.on('pageerror', (e) => report(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') report(`console.error: ${m.text()}`);
    });
    await page.goto(`${BASE}?${shot.query}`);
    await page.waitForSelector('.gf-root');
    await page.evaluate(() => document.fonts.ready);
    // Every scene but the letters starts after the player has read the letter.
    if (!shot.name.includes('letter') && (await page.locator('.gf-letter').isVisible())) await page.click('.gf-letter .gf-primary');
    const tab = new URLSearchParams(shot.query).get('tab');
    if (tab) await page.evaluate((t) => window.__ui.open(t as 'board'), tab);
    await shot.steps?.(page);
    await page.waitForTimeout(shot.wait ?? 500);
    if (shot.bottom) await page.evaluate(() => document.querySelectorAll('.gf-content').forEach((el) => (el.scrollTop = el.scrollHeight)));
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/ui-${shot.name}-${size.name}.png` });
    if (size.phone) {
      // Tap targets: every visible button should be at least 44 CSS px each way (the fixture page's own stand-ins are skipped).
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.gf-root button, .gf-root [role="tab"]')]
          .filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0)
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
          .map(({ el, r }) => `${el.className || el.tagName} "${(el.textContent ?? '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`)
      );
      for (const s of small) report(`tap target under 44px: ${s}`);
    }
    await page.close();
  }
  await context.close();
}
await browser.close();
console.log(problems === 0 ? 'shots done, no console errors' : `shots done, ${problems} problem(s)`);
