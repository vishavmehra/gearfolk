// Screenshots of the DOM panels from the fixture page (tests/ui/preview.html), at a phone and a desktop size.
//   npx vite --config tests/ui/vite.preview.config.ts      (one terminal, from the repo root)
//   node tests/ui/shots.ts                                  (another)
// PNGs go to notes/shots/L5 outside the repo (never committed). Prints any console error or page error the panels raise.

import { chromium } from '@playwright/test';

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5188/tests/ui/preview.html';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/L5';

const SIZES = [
  { name: '390x844', width: 390, height: 844, phone: true },
  { name: '1280x800', width: 1280, height: 800, phone: false },
];
const SCENES = ['letter', 'fixing', 'runsTrue', 'finished', 'practice', 'board', 'coach', 'loggedout'];

const browser = await chromium.launch();
let problems = 0;
for (const size of SIZES) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.phone ? 2 : 1,
    hasTouch: size.phone,
    isMobile: size.phone,
  });
  for (const scene of SCENES) {
    const page = await context.newPage();
    const report = (what: string): void => {
      problems++;
      console.log(`${what} ${scene} ${size.name}`);
    };
    page.on('pageerror', (e) => report(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') report(`console.error: ${m.text()}`);
    });
    await page.goto(`${BASE}?s=${scene}`);
    await page.waitForSelector('.gf-root');
    await page.evaluate(() => document.fonts.ready);
    // Every scene but the letter itself starts after the player has read it.
    if (scene !== 'letter' && (await page.locator('.gf-letter').isVisible())) await page.click('.gf-letter .gf-primary');
    if (scene === 'board') await page.click('.gf-top-right >> text=Board');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${scene}-${size.name}.png` });
    await page.close();
  }
  await context.close();
}
await browser.close();
console.log(problems === 0 ? 'shots done, no console errors' : `shots done, ${problems} problem(s)`);
