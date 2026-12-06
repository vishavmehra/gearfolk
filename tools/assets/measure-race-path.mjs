// Measures the bytes a race first loads, per machine (P0.14, LANE L7).
// What a race loads: STARTUP_MODELS (preload.ts), the machine's housing GLBs (town/machines.ts), its parts' GLBs (parts/models.ts), and the
// library textures of the finishes its parts use (materials/library.json). The town is excluded. Run: node tools/assets/measure-race-path.mjs
import { build } from 'esbuild';
import { readFile, stat, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pub = join(root, 'src/client/public/assets');
const MAX_MIB = 6;

// Bundle the pure shared content and the preload list (no DOM, no three.js) into one module and import it.
const entry = join(root, 'tools/assets/.measure-entry.ts');
await writeFile(
  entry,
  [
    "export * from '../../src/shared/content/blueprints/index.ts';",
    "export * from '../../src/shared/content/parts/index.ts';",
    "export { STARTUP_MODELS, TOWN_MODELS } from '../../src/client/world/preload.ts';",
  ].join('\n'),
);
const out = join(tmpdir(), `gf-measure-${process.pid}.mjs`);
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
} finally {
  await rm(entry, { force: true });
}
const mod = await import(`data:text/javascript;base64,${Buffer.from(await readFile(out)).toString('base64')}`);
await rm(out, { force: true });

// Housing GLBs per machine: the paths machines.ts loads by name (`${MODELS}<folder>/<file>.glb`), plus the Well and Belfry housings.
const machinesSrc = await readFile(join(root, 'src/client/world/town/machines.ts'), 'utf8');
const housingByMachine = {
  music_box: ['tockton/music_box/music_box_case.glb'],
  carousel: [...new Set([...machinesSrc.matchAll(/`\$\{MODELS\}(carousel\/[\w]+\.glb)`/g)].map((m) => `tockton/${m[1]}`))],
  windmill: [...new Set([...machinesSrc.matchAll(/`\$\{MODELS\}(windmill\/[\w]+\.glb)`/g)].map((m) => `tockton/${m[1]}`))],
  clock_tower: ['tockton/clock_tower/clock_tower_base.glb', 'tockton/clock_tower/clock_tower_shell.glb'],
  well: ['tockton/well/well_base.glb'],
  belfry: ['tockton/belfry/belfry_base.glb', 'tockton/belfry/belfry_vane.glb'],
};

const materialsLib = JSON.parse(await readFile(join(pub, 'materials/library.json'), 'utf8'));

async function sizeOf(rel) {
  return (await stat(join(pub, rel))).size;
}

const rows = [];
for (const blueprint of mod.BLUEPRINTS) {
  const id = blueprint.id;
  const glbs = new Set(mod.STARTUP_MODELS.map((m) => `models/${m}`));
  for (const f of housingByMachine[id] ?? []) glbs.add(`models/${f}`);
  // Housing GLB by asset id (MODEL_PATHS), then every part the blueprint names (intended build, tray, decoys) through its asset id.
  const housing = mod.MODEL_PATHS[blueprint.housing.assetId];
  if (housing) glbs.add(`models/${housing}`);
  const blueprintJson = JSON.stringify(blueprint);
  const finishes = new Set();
  for (const part of mod.PART_DEFINITIONS) {
    if (!blueprintJson.includes(`"${part.id}"`)) continue;
    const rel = mod.MODEL_PATHS[part.visual.assetId];
    if (rel) glbs.add(`models/${rel}`);
    finishes.add(part.visual.finish);
  }
  let glbBytes = 0;
  for (const g of glbs) glbBytes += await sizeOf(g);
  // Library textures: each finish's material, each file once (baseColor, normal, orm).
  let texBytes = 0;
  const seenTex = new Set();
  for (const finish of finishes) {
    const mat = materialsLib.materials?.[finish];
    if (!mat) continue;
    for (const kind of Object.values(mat.textures ?? {})) {
      const rel = `materials/${kind.file}`;
      if (seenTex.has(rel)) continue;
      seenTex.add(rel);
      texBytes += await sizeOf(rel);
    }
  }
  rows.push({ id, files: glbs.size, glbBytes, texBytes, total: glbBytes + texBytes });
}

// `--json` prints the rows for tests/assets; the table is for people.
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows));
  process.exit(0);
}
const mib = (b) => (b / 1048576).toFixed(2);
console.log('machine        files  GLB MiB  textures MiB  total MiB  <= 6 MiB');
for (const r of rows) {
  console.log(
    `${r.id.padEnd(14)} ${String(r.files).padStart(5)}  ${mib(r.glbBytes).padStart(7)}  ${mib(r.texBytes).padStart(12)}  ${mib(r.total).padStart(9)}  ${r.total / 1048576 <= MAX_MIB ? 'yes' : 'NO'}`,
  );
}
if (rows.some((r) => r.total / 1048576 > MAX_MIB)) process.exitCode = 1;
