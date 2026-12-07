// Builds every diagram: `node diagrams/src/build.mjs [NN ...]` writes diagrams/NN-name.svg and renders diagrams/NN-name.png at 2x
// with the installed Chromium (the game's own fonts are embedded in each SVG, so the SVG and the PNG look the same).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..');
const fonts = join(here, '..', '..', 'src', 'client', 'public', 'fonts');
const face = (family, file, weight) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(fonts, file)).toString('base64')}) format('woff2');}`;
const fontCss = [
  face('Elsie', 'elsie-400.woff2', 400),
  face('Cabin', 'cabin-400.woff2', 400),
  face('Cabin', 'cabin-700.woff2', 700),
].join('');

const want = process.argv.slice(2);
const files = readdirSync(here).filter(
  (f) =>
    /^\d\d-.*\.mjs$/.test(f) &&
    (want.length === 0 || want.some((w) => f.startsWith(w)))
);
const browser = await chromium.launch();
let bad = 0;
for (const f of files) {
  const d = (await import(pathToFileURL(join(here, f)).href)).default();
  const name = f.replace(/\.mjs$/, '');
  const svg = d.svg(fontCss);
  writeFileSync(join(out, `${name}.svg`), svg);
  for (const w of d.warnings) {
    console.warn('WARN', w);
    bad++;
  }
  const page = await browser.newPage({
    viewport: { width: d.w, height: d.h },
    deviceScaleFactor: 2,
  });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:#FAF3E3">${svg.replace(/^<\?xml[^>]*>\s*/, '')}</body></html>`
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(out, `${name}.png`),
    clip: { x: 0, y: 0, width: d.w, height: d.h },
  });
  await page.close();
  console.log('built', name);
}
await browser.close();
if (bad) console.log(`${bad} text-fit warning(s)`);
