// Captures the inline splash loops (P0.2): one seamless 3.5 s loop per machine, from the desktop demo (`?debug&demo=<machine>`).
// Usage: node tools/assets/capture-loops.mjs [machine ...]   (default: all eight machines)
// A loop shows the machine running at its proper speed: the splash plays it at the day's symptom rate (splash/video.ts `symptomPlayback`), and
// one machine has several faults on different days, so a loop recorded from `&fault=<repair id>` would apply the symptom twice. (`&fault=` is for watching a fault.)
// Needs `npx vite build` first (serves dist/client). Writes src/client/public/loops/<machine>.{mp4,webm,jpg} and uses ffmpeg on PATH.
// Budgets: mp4 and webm <= 300 KB each, poster <= 60 KB. The script reports sizes and exits 1 when a budget is missed.
import { chromium } from '@playwright/test';
import { createReadStream, existsSync, mkdtempSync, statSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist/client');
const outDir = join(root, 'src/client/public/loops');
const ALL = ['music_box', 'carousel', 'windmill', 'clock_tower', 'well', 'belfry', 'winch', 'lighthouse'];
const machines = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const SIZE = 720;
const RECORD_S = 4.5; // recorded tail of the session (LOOP_S is cut from it)
const LOOP_S = 3.5; // the loop length
const XFADE_S = 0.5;
const BUDGET_VIDEO = 300 * 1024;
const BUDGET_POSTER = 60 * 1024;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

// A static server for dist/client (no devvit; `vite preview` refuses the devvit plugin).
function serve() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let path = join(dist, decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) path = join(path, 'index.html');
    if (!existsSync(path) || statSync(path).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const kb = (p) => (statSync(p).size / 1024).toFixed(1);

async function record(browser, base, machine, dir) {
  const context = await browser.newContext({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1, recordVideo: { dir, size: { width: SIZE, height: SIZE } } });
  // Hidden from the first paint: the video encoder can keep frames drawn before a later style change.
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>#status, #gf-demo-hud { display: none !important; }</style>')));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/game.html?debug&demo=${machine}`, { waitUntil: 'load' });
  // The scene is ready once the renderer has drawn a few frames (swiftshader is slow: the first frames take tens of seconds).
  await page.waitForFunction(() => (window.__world?.renderer?.info?.render?.frame ?? 0) >= 30, null, { timeout: 240_000, polling: 500 });
  // The loop is the machine only: the demo's debug readout (#gf-demo-hud) and its hint (#status) are hidden for the capture; the app is not changed.
  await page.waitForTimeout(RECORD_S * 1000);
  const video = page.video();
  await context.close();
  if (errors.length) console.warn(`[${machine}] page errors: ${errors.slice(0, 3).join(' | ')}`);
  return video.path();
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const failures = [];
  try {
    for (const machine of machines) {
      const dir = mkdtempSync(join(tmpdir(), `gf-loop-${machine}-`));
      const raw = await record(browser, base, machine, dir);
      const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', raw]).toString().trim();
      const start = Math.max(0, Number(probe) - RECORD_S);
      const tail = join(dir, 'tail.mkv');
      ff(['-ss', String(start), '-i', raw, '-t', String(RECORD_S), '-an', '-vf', `scale=${SIZE}:${SIZE}`, '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', tail]);
      // Seamless loop of LOOP_S: the body, then its last XFADE_S seconds dissolved into its first XFADE_S seconds, so the end meets the start.
      const filter = [
        '[0:v]split=3[s1][s2][s3]',
        `[s1]trim=0:${LOOP_S - XFADE_S},setpts=PTS-STARTPTS[body]`,
        `[s2]trim=${LOOP_S - XFADE_S}:${LOOP_S},setpts=PTS-STARTPTS[endx]`,
        `[s3]trim=0:${XFADE_S},setpts=PTS-STARTPTS[headx]`,
        `[endx][headx]xfade=transition=fade:duration=${XFADE_S}:offset=0[blend]`,
        '[body][blend]concat=n=2:v=1:a=0,format=yuv420p[v]',
      ].join(';');
      const mp4 = join(outDir, `${machine}.mp4`);
      const webm = join(outDir, `${machine}.webm`);
      const poster = join(outDir, `${machine}.jpg`);
      // Raise the CRF until the file fits its budget (a busy machine, like the Carousel or the Clock Tower, needs more squeeze than a plain one).
      for (let crf = 28; crf <= 40; crf += 2) {
        ff(['-i', tail, '-filter_complex', filter, '-map', '[v]', '-c:v', 'libx264', '-crf', String(crf), '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4]);
        if (statSync(mp4).size <= BUDGET_VIDEO) break;
      }
      for (let crf = 38; crf <= 50; crf += 2) {
        ff(['-i', tail, '-filter_complex', filter, '-map', '[v]', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(crf), '-row-mt', '1', '-an', webm]);
        if (statSync(webm).size <= BUDGET_VIDEO) break;
      }
      ff(['-ss', String(LOOP_S / 2), '-i', tail, '-frames:v', '1', '-vf', `scale=${SIZE}:${SIZE}`, '-q:v', '10', poster]);
      await rm(dir, { recursive: true, force: true });
      const sizes = { mp4: statSync(mp4).size, webm: statSync(webm).size, poster: statSync(poster).size };
      console.log(`${machine}: mp4 ${kb(mp4)} KB, webm ${kb(webm)} KB, poster ${kb(poster)} KB`);
      if (sizes.mp4 > BUDGET_VIDEO || sizes.webm > BUDGET_VIDEO || sizes.poster > BUDGET_POSTER) failures.push(machine);
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) {
    console.error(`over budget: ${failures.join(', ')}`);
    process.exitCode = 1;
  }
}

await main();
