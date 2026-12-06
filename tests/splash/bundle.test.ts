// The inline entries must stay light: the splash is the feed view, so it may not pull three.js or the IWSDK, and it must stay at or under
// 60 KB gzip. This builds the two inline pages with Vite (the same source graph the Devvit build compiles, without its game plugins) and
// reads the manifest, so a stray import shows up here and not on a phone.

import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';

const CLIENT = resolve(__dirname, '../../src/client');
const LIMIT_BYTES = 60 * 1024;
const HEAVY = /[\\/]node_modules[\\/](three|super-three|@iwsdk|@pmndrs|@preact|@lit|elics|zod)[\\/]|[\\/]world[\\/](?!ui[\\/])/;

type ManifestEntry = { file: string; src?: string; isEntry?: boolean; imports?: string[]; css?: string[]; assets?: string[] };
type Chunk = { type: 'chunk'; fileName: string; code: string; moduleIds: string[] };
type Asset = { type: 'asset'; fileName: string; source: string | Uint8Array };

let output: (Chunk | Asset)[] = [];
let manifest: Record<string, ManifestEntry> = {};

beforeAll(async () => {
  const result = (await build({
    root: CLIENT,
    configFile: false,
    logLevel: 'silent',
    base: './',
    build: {
      write: false,
      manifest: true,
      target: 'esnext',
      copyPublicDir: false,
      emptyOutDir: false,
      rollupOptions: { input: { splash: resolve(CLIENT, 'splash.html'), gazette: resolve(CLIENT, 'gazette.html') } },
    },
  })) as unknown as { output: (Chunk | Asset)[] };
  output = result.output;
  const asset = output.find((o): o is Asset => o.type === 'asset' && o.fileName.endsWith('manifest.json'));
  manifest = JSON.parse(String(asset?.source ?? '{}')) as Record<string, ManifestEntry>;
}, 120_000);

/** Every JS and CSS file a page loads: its entry, its static imports (transitively) and their stylesheets. */
function closure(page: string): string[] {
  const seen = new Set<string>();
  const files = new Set<string>();
  const visit = (key: string): void => {
    if (seen.has(key)) return;
    seen.add(key);
    const entry = manifest[key];
    if (!entry) return;
    if (/\.(js|css)$/.test(entry.file)) files.add(entry.file);
    for (const css of entry.css ?? []) files.add(css);
    for (const imp of entry.imports ?? []) visit(imp);
  };
  visit(page);
  return [...files];
}

const gzipOf = (file: string): number => {
  const o = output.find((x) => x.fileName === file);
  const bytes = o?.type === 'chunk' ? o.code : String((o as Asset | undefined)?.source ?? '');
  return gzipSync(bytes, { level: 9 }).length;
};

it('the heavy-module filter recognises three.js, the IWSDK and the game world', () => {
  for (const id of ['/r/node_modules/three/build/three.module.js', String.raw`C:\r\node_modules\@iwsdk\core\index.js`, '/r/src/client/world/gameplay.ts']) expect(HEAVY.test(id), id).toBe(true);
  expect(HEAVY.test('/r/src/client/world/ui/paint.ts')).toBe(false);
});

describe.each(['splash.html', 'gazette.html'])('%s', (page) => {
  it('is an entry in the manifest with at least one script', () => {
    expect(manifest[page]).toBeDefined();
    expect(closure(page).some((f) => f.endsWith('.js'))).toBe(true);
  });

  it('pulls in no three.js, IWSDK or game-world module', () => {
    const files = new Set(closure(page));
    const modules = output.filter((o): o is Chunk => o.type === 'chunk' && files.has(o.fileName)).flatMap((o) => o.moduleIds);
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter((id) => HEAVY.test(id))).toEqual([]);
    // Only the DOM painters of the world UI (pure canvas drawing) may come along.
    expect(modules.some((id) => /[\\/]world[\\/]ui[\\/]paint\.ts$/.test(id))).toBe(true);
  });

  it(`weighs at most 60 KB gzip (JS and CSS together)`, () => {
    const sizes = closure(page).map((f) => ({ f, gz: gzipOf(f) }));
    const total = sizes.reduce((sum, s) => sum + s.gz, 0);
    expect(total, JSON.stringify(sizes)).toBeLessThanOrEqual(LIMIT_BYTES);
  });
});
