// Screenshots of the medals, par and Clean Repair panels (lane MD) from tests/ui/medals-preview.html, at a phone and a desktop size.
//   npx vite --config tests/ui/vite.preview.config.ts --port 5291     (one terminal, from the repo root)
//   PREVIEW_URL=http://localhost:5291/tests/ui/medals-preview.html node tests/ui/medals-shots.ts   (another)
// PNGs go to SHOTS_DIR (default notes/shots/MD) outside the repo, never committed. Prints any console error or page error, and any tap target under 44 px.

import { chromium } from '@playwright/test';

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5291/tests/ui/medals-preview.html';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/MD';
const SIZES = [
  { name: '390x844', width: 390, height: 844, phone: true },
  { name: '1280x800', width: 1280, height: 800, phone: false },
];
const SHOTS = [
  { name: 'letter-par', scene: 'letter', tab: '' },
  { name: 'hud-gold', scene: 'hud-gold', tab: '' },
  { name: 'hud-silver', scene: 'hud-silver', tab: '' },
  { name: 'hud-bronze', scene: 'hud-bronze', tab: '' },
  { name: 'score-gold-clean', scene: 'score-clean', tab: '' },
  { name: 'score-silver', scene: 'score-silver', tab: '' },
  { name: 'score-bronze-practice', scene: 'score-bronze', tab: '' },
  { name: 'board-medals', scene: 'board', tab: 'board' },
];

const browser = await chromium.launch();
let problems = 0;
for (const size of SIZES) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.phone ? 2 : 1, hasTouch: size.phone, isMobile: size.phone });
  for (const shot of SHOTS) {
    const page = await context.newPage();
    const report = (what: string): void => {
      problems++;
      console.log(`${what} ${shot.name} ${size.name}`);
    };
    page.on('pageerror', (e) => report(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && report(`console.error: ${m.text()}`));
    await page.goto(`${BASE}?s=${shot.scene}`);
    await page.waitForSelector('.gf-root');
    await page.evaluate(() => document.fonts.ready);
    if (shot.scene !== 'letter' && (await page.locator('.gf-letter').isVisible())) await page.click('.gf-letter .gf-primary');
    if (shot.tab) await page.evaluate((t) => window.__ui.open(t as 'board'), shot.tab);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/ui-${shot.name}-${size.name}.png` });
    if (size.phone) {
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
