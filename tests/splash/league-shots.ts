// Screenshots of the Gazette's "The Town League" section from fixture data, on a phone and a desktop, for one row, three rows and a row below the top ten.
//   npx vite --config tests/splash/vite.preview.config.ts --port 5306     (one terminal, from the repo root)
//   PREVIEW_URL=http://localhost:5306 node tests/splash/league-shots.ts   (another)
// PNGs go to SHOTS_DIR (default notes/shots/LN) outside the repo, never committed.

import { chromium } from '@playwright/test';
import type { GazetteData, LeagueData } from '../../src/shared/api';

const { RICH_GAZETTE } = (await import(new URL('./fixtures.ts', import.meta.url).href)) as typeof import('./fixtures');

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5291';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/LN';

const ME = 'gearfolk_race_dev';
const three: LeagueData = {
  week: '2026-W50',
  subreddit: ME,
  towns: 3,
  rank: 2,
  rows: [
    { rank: 1, subreddit: 'saltwind_harbour', town: 'saltwind', score: 3120, finishers: 41 },
    { rank: 2, subreddit: ME, town: 'tockton', score: 2988, finishers: 12 },
    { rank: 3, subreddit: 'tick_town', town: 'tockton', score: 410, finishers: 2 },
  ],
};
const one: LeagueData = { week: '2026-W50', subreddit: ME, towns: 1, rank: 1, rows: [{ rank: 1, subreddit: ME, town: 'tockton', score: 700, finishers: 1 }] };
const below: LeagueData = {
  week: '2026-W50',
  subreddit: 'late_to_the_workshop',
  towns: 14,
  rank: 14,
  rows: Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, subreddit: ['saltwind_harbour', 'tick_town', 'the_long_spring', 'brass_owl_club', 'winders', 'pendulum_pete', 'oilcan_otto', 'cog_and_sprocket', 'mainspring', 'escapement'][i]!, town: i % 3 === 0 ? ('saltwind' as const) : ('tockton' as const), score: 3200 - i * 240, finishers: 40 - i * 3 })),
  you: { rank: 14, subreddit: 'late_to_the_workshop', town: 'tockton', score: 180, finishers: 1 },
};

const browser = await chromium.launch();
let problems = 0;
for (const [label, league] of [['three', three], ['one', one], ['below', below]] as const) {
  for (const { w, h } of [{ w: 390, h: 844 }, { w: 1280, h: 800 }]) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, hasTouch: w < 700, isMobile: w < 700 });
    const page = await context.newPage();
    page.on('pageerror', (e) => (problems++, console.log(`pageerror: ${e.message}`)));
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && !m.text().includes('ERR_FAILED') && (problems++, console.log(`console.error: ${m.text()}`)));
    const gazette: GazetteData = { ...RICH_GAZETTE, league };
    await page.route('**/api/gazette**', (route) => route.fulfill({ json: { gazette } }));
    await page.route('https://i.redd.it/**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(`${BASE}/src/client/gazette.html?mode=expanded`);
    await page.waitForSelector('.gz-league');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const sec = page.locator('.gz-league');
    await sec.scrollIntoViewIfNeeded();
    await sec.screenshot({ path: `${OUT}/league-${label}-section-${w}x${h}.png` });
    if (label === 'three') await page.screenshot({ path: `${OUT}/league-${label}-page-${w}x${h}.png`, fullPage: true });
    const rows = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.gz-ledger tbody tr:not(.gz-lg-gap)')].map((r) => Math.round(r.getBoundingClientRect().height)));
    if (rows.some((r) => r < 44)) {
      problems++;
      console.log(`a ledger row is under 44px high at ${w}x${h}: ${rows.join(',')}`);
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) {
      problems++;
      console.log(`sideways overflow at ${label} ${w}x${h}`);
    }
    await context.close();
  }
}
await browser.close();
console.log(problems === 0 ? 'league shots done, no problems' : `league shots done, ${problems} problem(s)`);
