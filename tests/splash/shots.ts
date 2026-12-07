// Screenshots of the inline splash and the Gazette from fixture data, at the two feed heights, a phone and a desktop.
//   npx vite --config tests/splash/vite.preview.config.ts      (one terminal, from the repo root)
//   node tests/splash/shots.ts                                  (another)
// PNGs go to notes/shots/U outside the repo (never committed). Every /api call is answered from the fixtures; the loops' stills come from the
// public folder. Prints any console or page error, and checks that Start sits inside the inline card and that nothing scrolls inline.

import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';

// Node loads the fixtures as TypeScript (type stripping needs the extension, which `tsc` would refuse in an import path, so it goes through a URL).
const { GAZETTE, INIT, RICH_GAZETTE } = (await import(new URL('./fixtures.ts', import.meta.url).href)) as typeof import('./fixtures');

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5291';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/U';
const PUBLIC = 'src/client/public';

const SPLASH_SIZES = [
  { w: 390, h: 320 },
  { w: 390, h: 512 },
  { w: 390, h: 844 },
  { w: 1280, h: 800 },
];
const GUILDS = [
  { guild: 'teal', score: 812, members: 12, rank: 1 },
  { guild: 'brass', score: 790, members: 9, rank: 2 },
  { guild: 'walnut', score: 640, members: 1, rank: 3 },
  { guild: 'lamplight', score: 0, members: 0, rank: 4 },
];
const SPLASH_INITS = {
  normal: { ...INIT, challenge: { ...INIT.challenge, machine: 'music_box' }, live: { racers: 41, bestMs: 41_000, leadingGuild: 'teal' }, guilds: GUILDS },
  saboteur: {
    ...INIT,
    challenge: { ...INIT.challenge, machine: 'carousel', symptom: { kind: 'speed_ratio', ratio: 2 } },
    live: { racers: 41, bestMs: 41_000, leadingGuild: 'teal' },
    guilds: GUILDS,
    isSaboteurDay: true,
    saboteurCredit: 'brass_owl',
  },
  grand: { ...INIT, challenge: {
      ...INIT.challenge,
      day: '2026-12-13',
      machine: 'music_box',
      letter: { sender: 'Mira', message: "It is Grand Build Sunday, and half of Tockton has come to watch. Grandmother's music box lies in pieces on the bench, every part cleaned and laid out in its place. Build it from the frame to the winding key, one stage at a time, and let us hear it sing." },
      symptom: { kind: 'speed_ratio', ratio: 1 },
      grand: { stages: 7 },
    }, live: { racers: 3, bestMs: 90_000 }, isGrandBuildDay: true, guilds: [] },
} as const;

const browser = await chromium.launch();
let problems = 0;

async function open(width: number, height: number, url: string, init: object | null, gazette: object | null): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 700 ? 2 : 1, hasTouch: width < 700, isMobile: width < 700 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report(`pageerror: ${e.message}`, url));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && !m.text().includes('ERR_FAILED') && report(`console.error: ${m.text()}`, url));
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if ((path === '/api/init' || path === '/api/init/inline') && init) return route.fulfill({ json: init });
    if (path === '/api/gazette') return route.fulfill({ json: { gazette } });
    return route.fulfill({ status: 404, json: { error: 'not in the fixture' } });
  });
  await page.route('**/loops/*', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    return route.fulfill({ path: `${PUBLIC}/loops/${file}` });
  });
  // The avatar addresses in the fixtures are made up: answer them with a plain bust, so the shot shows what a loaded image looks like (and no real request leaves the machine).
  await page.route('https://i.redd.it/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#7fa8a3"/><circle cx="32" cy="25" r="11" fill="#f2e6cf"/><path d="M10 64c2-17 12-23 22-23s20 6 22 23z" fill="#f2e6cf"/></svg>',
    })
  );
  await page.goto(`${BASE}${url}`);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
function report(what: string, where: string): void {
  problems++;
  console.log(`${what} (${where})`);
}

for (const [name, init] of Object.entries(SPLASH_INITS)) {
  for (const { w, h } of SPLASH_SIZES) {
    if (name === 'grand' && w !== 390) continue;
    const page = await open(w, h, '/src/client/splash.html', init, null);
    await page.waitForSelector('#live-text:not(:has-text("Waking"))');
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      const video = document.querySelector('video');
      video?.pause(); // a still frame, so the shots do not differ run to run
      if (video) video.currentTime = 1;
    });
    await page.waitForTimeout(300);
    const start = await page.locator('#start').boundingBox();
    if (!start || start.y + start.height > h || start.height < 44) report(`Start is outside the card or too small: ${JSON.stringify(start)}`, `${name} ${w}x${h}`);
    const scrolls = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
    if (scrolls) report('the page is taller than its frame (it would scroll)', `${name} ${w}x${h}`);
    await page.screenshot({ path: `${OUT}/splash-${name}-${w}x${h}.png` });
    await page.context().close();
  }
}

for (const [label, data] of [['rich', RICH_GAZETTE], ['plain', GAZETTE]] as const) {
  for (const { w, h } of [{ w: 390, h: 320 }, { w: 390, h: 512 }]) {
    const page = await open(w, h, '/src/client/gazette.html?mode=inline', null, data);
    await page.waitForSelector('#gz-open');
    await page.waitForTimeout(400);
    const open_ = await page.locator('#gz-open').boundingBox();
    if (!open_ || open_.y + open_.height > h || open_.height < 44) report(`the open button is outside the frame or too small: ${JSON.stringify(open_)}`, `gazette ${label} ${w}x${h}`);
    if (await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1)) report('the inline Gazette is taller than its frame', `gazette ${label} ${w}x${h}`);
    await page.screenshot({ path: `${OUT}/gazette-inline-${label}-${w}x${h}.png` });
    await page.context().close();
  }
}
for (const [label, data] of [['rich', RICH_GAZETTE], ['plain', GAZETTE]] as const) {
  for (const { w, h } of [{ w: 390, h: 844 }, { w: 1280, h: 800 }]) {
    const page = await open(w, h, '/src/client/gazette.html?mode=expanded', null, data);
    await page.waitForSelector('.gz-expanded');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/gazette-expanded-${label}-${w}x${h}.png`, fullPage: true });
    await page.context().close();
  }
}
await browser.close();
console.log(problems === 0 ? 'shots done, no problems' : `shots done, ${problems} problem(s)`);
