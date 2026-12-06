import { describe, expect, it } from 'vitest';
import { planRace } from '../../src/client/game/race-plan';
import { RACE_WORKSHOP_MODELS, raceMachineModels, STARTUP_MODELS, TOWN_MODELS } from '../../src/client/world/preload';
import { machineAssetIds } from '../../src/client/world/parts/assets';
import { ALL_REPAIRS, challengeOf } from './fixture';

// P0.14: the race fetches the workshop first and then only the race machine's own files, never the town.

interface NodeFs {
  existsSync(path: URL): boolean;
}
const fs = (await import('node:fs' as string)) as NodeFs;
const model = (p: string): URL => new URL(`../../src/client/public/assets/models/${p}`, import.meta.url);

describe('the race preload lists (P0.14)', () => {
  it('names the workshop files the bench stands on, and they exist', () => {
    expect(RACE_WORKSHOP_MODELS.length).toBeGreaterThan(0);
    for (const path of RACE_WORKSHOP_MODELS) expect(fs.existsSync(model(path)), path).toBe(true);
  });

  it('puts none of the town in the race workshop list', () => {
    for (const path of RACE_WORKSHOP_MODELS) expect(TOWN_MODELS, path).not.toContain(path);
  });

  it('does not add the trunk, the envelope or the parcel to the race list', () => {
    for (const path of RACE_WORKSHOP_MODELS) expect(path).not.toMatch(/trunk|envelope|parcel|letter/);
  });

  it('keeps the workshop files within what the story already preloads (nothing new to fetch)', () => {
    for (const path of RACE_WORKSHOP_MODELS) expect([...STARTUP_MODELS, ...TOWN_MODELS], path).toContain(path);
  });

  it.each(ALL_REPAIRS)('preloads only the %s machine files, none of them town files, and every one exists', (id) => {
    const challenge = challengeOf(id);
    const plan = planRace(challenge, 999, () => true);
    const paths = raceMachineModels(machineAssetIds(plan.blueprint, plan.trayIds));
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(fs.existsSync(model(path)), path).toBe(true);
      expect(path, path).not.toMatch(/^tockton\/(town|environment|buildings|props)\//);
    }
    expect(new Set(paths).size).toBe(paths.length);
  });
});
