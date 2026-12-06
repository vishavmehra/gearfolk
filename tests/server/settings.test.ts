import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call } from './call';
import { at, DAY, fake, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);
const racePosts = () => fake.reddit.posts.filter((p) => p.postData?.kind === 'race');
const rollover = () => {
  at(`${NEXT}T00:00:00.000Z`);
  return call<{ status: string }>('POST', '/internal/cron/rollover');
};

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('the race post hour (P2)', () => {
  it('posts at midnight with the Gazette when the mod has not chosen an hour', async () => {
    await rollover();
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
    expect(fake.scheduler.runJob).not.toHaveBeenCalled();
  });

  it('leaves a later hour to a one-off job, and the job posts once, and only for today', async () => {
    fake.settings.values.postHourUtc = 14;
    expect((await rollover()).json.status).toBe('done');
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY]); // the Gazette is up, the race is not
    expect(fake.reddit.posts.filter((p) => p.postData?.kind === 'gazette')).toHaveLength(1);
    expect(fake.scheduler.jobs).toEqual([{ name: 'race-post', data: { day: NEXT }, runAt: new Date(`${NEXT}T14:00:00.000Z`) }]);

    at(`${NEXT}T14:00:05.000Z`);
    const body = { name: 'race-post', data: { day: NEXT } };
    expect((await call<{ status: string }>('POST', '/internal/cron/race-post', body)).json.status).toBe('done');
    expect((await call<{ status: string }>('POST', '/internal/cron/race-post', body)).json.status).toBe('already done');
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
    expect((await call<{ status: string }>('POST', '/internal/cron/race-post', { data: { day: DAY } })).json.status).toBe('ignored'); // a stale job
    expect((await call<{ status: string }>('POST', '/internal/cron/race-post', {})).json.status).toBe('ignored');
    expect(racePosts()).toHaveLength(2);
  });

  it('posts at once when the hour has already passed (a late midnight job) or the scheduler refuses', async () => {
    fake.settings.values.postHourUtc = 14;
    at(`${NEXT}T15:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT]);
    expect(fake.scheduler.runJob).not.toHaveBeenCalled();

    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fake.scheduler.fail = true;
    at(`${addDays(NEXT, 1)}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    expect(racePosts().map((p) => p.postData?.day)).toEqual([DAY, NEXT, addDays(NEXT, 1)]); // the fixed midnight job is the fallback
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('treats a setting that cannot be read, or is not an hour from 0 to 23, as midnight', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bad: unknown[] = [24, -1, 7.5, 'noon', null, 'fail'];
    let day = DAY;
    for (const value of bad) {
      day = addDays(day, 1);
      if (value === 'fail') fake.settings.fail = true;
      else fake.settings.values.postHourUtc = value;
      at(`${day}T00:00:00.000Z`);
      await call('POST', '/internal/cron/rollover');
      expect(racePosts().some((p) => p.postData?.day === day)).toBe(true);
    }
    expect(fake.scheduler.runJob).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('shows the hour in the init and validates it', async () => {
    fake.settings.values.postHourUtc = 9;
    expect((await call<InitResponse>('GET', '/api/init')).json.settings).toEqual({ postHourUtc: 9 });
    const ok = async (value: unknown) => (await call<{ success: boolean }>('POST', '/internal/settings/validate-post-hour', { value, isEditing: true })).json.success;
    expect(await ok(0)).toBe(true);
    expect(await ok(14)).toBe(true);
    expect(await ok(23)).toBe(true);
    expect(await ok(24)).toBe(false);
    expect(await ok(1.5)).toBe(false);
    expect(await ok('9')).toBe(false);
    expect(await ok(undefined)).toBe(false);
  });
});
