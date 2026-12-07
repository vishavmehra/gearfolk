import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitResponse, TownResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playOn, playRanked } from './call';
import { DAY, fake, logout, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/town (P1.8)', () => {
  it('has every district asleep until someone finishes, and names the plot today\'s challenge wakes', async () => {
    logout();
    expect((await call<TownResponse>('GET', '/api/town')).json).toMatchObject({ day: DAY, awake: {}, todayMachine: 'belfry' }); // plus the Great Clock (great-clock.test.ts)
  });

  it('wakes a district on the first ranked finish of its machine and keeps the day it woke', async () => {
    await playRanked(1, 20_000);
    expect((await call<TownResponse>('GET', '/api/town')).json.awake).toEqual({ belfry: DAY });
    await playOn(addDays(DAY, 1), 2, 20_000);
    expect((await call<TownResponse>('GET', '/api/town')).json.awake).toEqual({ belfry: DAY });
  });

  it('does not wake a district for a practice run, and ignores anything that is not a machine', async () => {
    logout();
    await call('POST', '/api/race/finish', { day: DAY, build: { s1: 'p_good' }, swaps: 0, runs: 0, helper: false });
    await fake.redis.hSet('town', { ghost: DAY, carousel: 'not a day' });
    expect((await call<TownResponse>('GET', '/api/town')).json.awake).toEqual({});
  });

  it('rides along with the init, and holds no user data, so it needs no expiry', async () => {
    await playRanked(1, 20_000);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.town).toMatchObject({ day: DAY, awake: { belfry: DAY }, todayMachine: 'belfry' });
    expect(fake.redis.ttl.get('town')).toBeUndefined();
    expect(JSON.stringify(await fake.redis.hGetAll('town'))).not.toContain('t2_');
  });
});
