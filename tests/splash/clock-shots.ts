// Screenshots of the Great Clock gauge on the inline card, at the two feed heights and a desktop, for each milestone, from fixture data. Also checks that
// nothing on the card is cut off (every visible child ends inside the frame) and that the window on the machine keeps its minimum height.
//   npx vite --config tests/splash/vite.preview.config.ts --port 5391     (one terminal, from the repo root)
//   PREVIEW_URL=http://localhost:5391 node tests/splash/clock-shots.ts     (another)
// PNGs go to SHOTS_DIR (default notes/shots/GC) outside the repo, never committed.

import { chromium } from '@playwright/test';
import type { GreatClock } from '../../src/shared/great-clock';

const { INIT } = (await import(new URL('./fixtures.ts', import.meta.url).href)) as typeof import('./fixtures');

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:5391';
const OUT = process.env.SHOTS_DIR ?? 'D:/Development/AI ML/Gearfolk/notes/shots/GC';
const GUILDS = [
  { guild: 'teal', score: 812, members: 12, rank: 1 },
  { guild: 'brass', score: 790, members: 9, rank: 2 },
  { guild: 'walnut', score: 640, members: 1, rank: 3 },
  { guild: 'lamplight', score: 0, members: 0, rank: 4 },
];
const clocks: Record<string, GreatClock> = {
  m0: { week: '2026-W50', turns: 4, goals: [25, 75, 150], milestone: 0 },
  m1: { week: '2026-W50', turns: 61, goals: [25, 75, 150], milestone: 1 },
  m3: { week: '2026-W50', turns: 162, goals: [25, 75, 150], milestone: 3 },
};
// The fullest card there is: guilds strip and the player's note both showing, a stamp on the window, a long letter.
const FULL = { ...INIT, live: { racers: 41, bestMs: 41_000, leadingGuild: 'teal' }, guilds: GUILDS, isSaboteurDay: true, saboteurCredit: 'brass_owl', user: { ...INIT.user!, rankedDone: true } };

const browser = await chromium.launch();
let problems = 0;
for (const [name, clock] of Object.entries(clocks)) {
  for (const { w, h } of [{ w: 390, h: 320 }, { w: 390, h: 512 }, { w: 1280, h: 800 }]) {
    if (name !== 'm1' && w !== 390) continue;
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, hasTouch: w < 700, isMobile: w < 700 });
    const page = await context.newPage();
    page.on('pageerror', (e) => (problems++, console.log(`pageerror: ${e.message}`)));
    await page.route('**/api/**', (route) => (new URL(route.request().url()).pathname === '/api/init' ? route.fulfill({ json: { ...FULL, greatClock: clock } }) : route.fulfill({ status: 404, json: {} })));
    await page.route('**/loops/*', (route) => route.fulfill({ path: `src/client/public/loops/${new URL(route.request().url()).pathname.split('/').pop() ?? ''}` }));
    await page.goto(`${BASE}/src/client/splash.html`);
    await page.waitForSelector('#clock:not([hidden])');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('video')?.pause());
    const m = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const visible = [...document.querySelectorAll<HTMLElement>('.splash > *')].filter((e) => !e.hidden);
      return {
        stage: Math.round(box('#stage').height),
        clock: Math.round(box('#clock').height),
        text: (document.querySelector('#clock-text') as HTMLElement).scrollWidth > (document.querySelector('#clock-text') as HTMLElement).clientWidth,
        bottom: Math.max(...visible.map((e) => Math.round(e.getBoundingClientRect().bottom))),
        frame: innerHeight,
        clipped: visible.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.className.split(' ')[0]),
        overflowX: document.documentElement.scrollWidth > innerWidth,
      };
    });
    const bad = m.stage < 88 || m.bottom > m.frame || m.text || m.overflowX || m.clipped.length > 0;
    if (bad) problems++;
    console.log(`${name} ${w}x${h}: stage ${m.stage}px, gauge ${m.clock}px, content ends ${m.bottom}/${m.frame}${m.text ? ', GAUGE TEXT CLIPPED' : ''}${m.overflowX ? ', OVERFLOW-X' : ''}${m.clipped.length ? `, CLIPPED ${m.clipped.join('+')}` : ''}${bad ? '  <-- PROBLEM' : ''}`);
    await page.screenshot({ path: `${OUT}/gauge-${name}-${w}x${h}.png` });
    await context.close();
  }
}
await browser.close();
console.log(problems === 0 ? 'clock shots done, no problems' : `clock shots done, ${problems} problem(s)`);
process.exitCode = problems === 0 ? 0 : 1;
