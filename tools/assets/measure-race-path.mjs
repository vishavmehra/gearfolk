// Measures the bytes a race first loads, per machine (P0.14, LANE L7), at the worst day.
// A day's load is what src/client/game/main.ts queues: preloadRaceWorkshop() (RACE_WORKSHOP_MODELS) and preloadRaceMachine(machineAssetIds(
// blueprint, [faultyPartId, ...tray])) for that day's challenge, plus the housing (town/machines.ts) and the library textures of the finishes
// those parts use (materials/library.json). The town is excluded. Each machine's row is its heaviest day in the first DAYS days of the season.
// Run: node tools/assets/measure-race-path.mjs
import { build } from 'esbuild';
import { readFile, stat, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pub = join(root, 'src/client/public/assets');
const MAX_MIB = 6;
const SEASON_START = '2026-12-01';
const DAYS = 400;

// Bundle the pure shared content, the challenge and the preload/asset-id helpers (no DOM, no three.js) into one module and import it.
const entry = join(root, 'tools/assets/.measure-entry.ts');
await writeFile(
  entry,
  [
    "export * from '../../src/shared/content/blueprints/index.ts';",
    "export * from '../../src/shared/content/parts/index.ts';",
    "export { challengeFor } from '../../src/shared/race/challenge.ts';",
    "export { machineAssetIds } from '../../src/client/world/parts/assets.ts';",
    "export { RACE_WORKSHOP_MODELS, raceMachineModels } from '../../src/client/world/preload.ts';",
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
  // Saltwind's two (a day's machine when the town hosts Saltwind): each housing, plus the winch drum and the lantern lens, which the part list brings in
  winch: ['saltwind/winch/winch_base.glb'],
  lighthouse: ['saltwind/lighthouse/lighthouse_base.glb'],
};

const materialsLib = JSON.parse(await readFile(join(pub, 'materials/library.json'), 'utf8'));
const partById = new Map(mod.PART_DEFINITIONS.map((p) => [p.id, p]));
const sizes = new Map();
async function sizeOf(rel) {
  if (!sizes.has(rel)) sizes.set(rel, (await stat(join(pub, rel))).size);
  return sizes.get(rel);
}

// The bytes one day's race loads on its machine.
async function loadOf(challenge) {
  const blueprint = mod.BLUEPRINTS.find((b) => b.id === challenge.machine);
  const faultyAndTray = [challenge.faultyPartId, ...challenge.tray.map((t) => t.partId)];
  const glbs = new Set(mod.RACE_WORKSHOP_MODELS.map((m) => `models/${m}`));
  for (const f of housingByMachine[blueprint.id] ?? []) glbs.add(`models/${f}`);
  for (const rel of mod.raceMachineModels(mod.machineAssetIds(blueprint, faultyAndTray))) glbs.add(`models/${rel}`);
  // Library textures: each finish's material, each file once (baseColor, normal, orm).
  const finishes = new Set(
    [...Object.values(blueprint.intended), ...faultyAndTray].map((id) => partById.get(id)?.visual.finish).filter((f) => f !== undefined),
  );
  let glbBytes = 0;
  for (const g of glbs) glbBytes += await sizeOf(g);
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
  return { id: blueprint.id, day: challenge.day, files: glbs.size, glbBytes, texBytes, total: glbBytes + texBytes };
}

// The heaviest day per machine over the season's first DAYS days.
const worst = new Map();
const start = Date.parse(`${SEASON_START}T00:00:00Z`);
for (let i = 0; i < DAYS; i++) {
  const day = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
  for (const town of ['tockton', 'saltwind']) {
    const row = await loadOf(mod.challengeFor(day, SEASON_START, town));
    if (!worst.has(row.id) || row.total > worst.get(row.id).total) worst.set(row.id, row);
  }
}
const rows = [...worst.values()];

// `--json` prints the rows for tests/assets; the table is for people.
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows));
  process.exit(0);
}
const mib = (b) => (b / 1048576).toFixed(2);
console.log('machine        files  GLB MiB  textures MiB  total MiB  worst day   <= 6 MiB');
for (const r of rows) {
  console.log(
    `${r.id.padEnd(14)} ${String(r.files).padStart(5)}  ${mib(r.glbBytes).padStart(7)}  ${mib(r.texBytes).padStart(12)}  ${mib(r.total).padStart(9)}  ${r.day}  ${r.total / 1048576 <= MAX_MIB ? 'yes' : 'NO'}`,
  );
}
if (rows.some((r) => r.total / 1048576 > MAX_MIB)) process.exitCode = 1;
