import { describe, expect, it } from 'vitest';
import { STARTUP_MODELS, TOWN_MODELS } from '../src/client/world/preload';
import { DRESSING_MODEL_PATHS } from '../src/client/world/town/dressing-table';
import { TOWN_MODEL_PATHS } from '../src/client/world/town/scene';
import { LANTERN_MODEL_PATH } from '../src/client/world/town/workshop';

// @types/node is not installed (tsconfig lists no node types) but Vitest runs in Node: reach fs through a typed shim.
interface NodeFs {
  readFileSync(path: URL): Uint8Array<ArrayBuffer>;
  existsSync(path: URL): boolean;
}
const fs = (await import('node:fs' as string)) as NodeFs;
const repo = (p: string): URL => new URL(`../${p}`, import.meta.url);

/** The GLBs the flow UI loads when it installs (its `GLB` table), read from the source so a new entry fails this test. */
const flowUiGlbs = (): string[] => {
  const source = new TextDecoder().decode(fs.readFileSync(repo('src/client/world/ui/flow-ui.ts')));
  const table = /const GLB = \{([^}]*)\} as const;/.exec(source)?.[1] ?? '';
  return [...table.matchAll(/'([^']+\.glb)'/g)].map((m) => m[1]);
};

describe('STARTUP_MODELS and TOWN_MODELS (src/preload.ts)', () => {
  it('name files that exist, once each, and share none', () => {
    for (const path of [...STARTUP_MODELS, ...TOWN_MODELS]) expect(fs.existsSync(repo(`src/client/public/assets/models/${path}`)), path).toBe(true);
    expect(new Set([...STARTUP_MODELS, ...TOWN_MODELS]).size).toBe(STARTUP_MODELS.length + TOWN_MODELS.length);
  });

  it('STARTUP_MODELS is every GLB the flow UI loads before the page is usable (the trunk and the workshop), so none is fetched late and none for nothing', () => {
    expect(flowUiGlbs().length).toBeGreaterThan(0);
    expect([...STARTUP_MODELS].sort()).toEqual([...flowUiGlbs()].sort());
  });

  it('TOWN_MODELS is every GLB `installTown` and the workshop lantern load: what a first-time player downloads after the page is usable', () => {
    const stand = 'tockton/environment/tockton_base_round.glb'; // IWSDK's critical asset (src/assets.ts), loaded inside World.create
    const wanted = [...Object.values(TOWN_MODEL_PATHS), ...Object.values(DRESSING_MODEL_PATHS), LANTERN_MODEL_PATH].filter((p) => p !== stand);
    expect([...TOWN_MODELS].sort()).toEqual([...new Set(wanted)].sort());
  });
});
