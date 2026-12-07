import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GazetteResponse, InitResponse } from '../../src/shared/api';
import { hostTown, modSettings } from '../../src/server/core/settings';
import { call } from './call';
import { DAY, fake, fakeRace, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

// The `town` mod setting (P2 "more towns"): which town this subreddit hosts, read on the server like `postHourUtc` and sent to the client only when it is not Tockton.

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.restoreAllMocks());

describe('the hosting town', () => {
  it('is Tockton when the setting is not there, and says nothing about it', async () => {
    expect(await hostTown()).toBe('tockton');
    expect(await modSettings()).toEqual({ postHourUtc: 0 });
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.settings).toEqual({ postHourUtc: 0 }); // a Tockton payload is what it was before towns
    expect('town' in (init.settings ?? {})).toBe(false);
  });

  it('is the town the mod picked, as a string or a one-item list, and the init says so', async () => {
    for (const raw of ['saltwind', ['saltwind']]) {
      fake.settings.values.town = raw;
      expect(await hostTown(), JSON.stringify(raw)).toBe('saltwind');
      expect((await call<InitResponse>('GET', '/api/init')).json.settings, JSON.stringify(raw)).toEqual({ postHourUtc: 0, town: 'saltwind' });
    }
    fake.settings.values.town = 'tockton';
    expect(await hostTown()).toBe('tockton');
    expect(await modSettings()).toEqual({ postHourUtc: 0 });
  });

  it('keeps the hour beside the town', async () => {
    fake.settings.values.postHourUtc = 9;
    fake.settings.values.town = 'saltwind';
    expect(await modSettings()).toEqual({ postHourUtc: 9, town: 'saltwind' });
  });

  it('treats a value that is not a town, or a setting that cannot be read, as Tockton', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const bad of ['atlantis', 'Saltwind', 7, null, true, [], {}, '']) {
      fake.settings.values.town = bad;
      expect(await hostTown(), JSON.stringify(bad)).toBe('tockton');
    }
    fake.settings.values.town = 'saltwind';
    fake.settings.fail = true;
    expect(await hostTown()).toBe('tockton');
    expect(err).toHaveBeenCalled();
    expect(await modSettings()).toEqual({ postHourUtc: 0 });
  });

  it('rotates by season: the first season is Tockton', async () => {
    fake.settings.values.town = 'rotate';
    expect(await hostTown()).toBe('tockton'); // SEASON is 1 (odd); an even season would be Saltwind (resolveTown, tests/shared/content/towns.test.ts)
    expect((await call<InitResponse>('GET', '/api/init')).json.settings).toEqual({ postHourUtc: 0 });
  });
});

describe('the day\'s challenge and the Gazette', () => {
  it('asks the generator for the hosting town\'s pool', async () => {
    fakeRace.challengeFor.mockClear();
    await call('GET', '/api/init');
    expect(fakeRace.challengeFor).toHaveBeenLastCalledWith(DAY, expect.any(String), 'tockton');
    fake.settings.values.town = 'saltwind';
    fakeRace.challengeFor.mockClear();
    await call('GET', '/api/init');
    expect(fakeRace.challengeFor).toHaveBeenLastCalledWith(DAY, expect.any(String), 'saltwind');
  });

  it('names the town in the Gazette response only when it is not Tockton', async () => {
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json).not.toHaveProperty('town');
    fake.settings.values.town = 'saltwind';
    expect((await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.town).toBe('saltwind');
  });
});
