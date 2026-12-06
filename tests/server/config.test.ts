import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const cfg = JSON.parse(readFileSync(new URL('../../devvit.json', import.meta.url), 'utf8')) as {
  name: string;
  post: { entrypoints: Record<string, { entry: string; inline?: boolean }> };
  scheduler: { tasks: Record<string, { endpoint: string; cron?: string }> };
  settings: { subreddit: Record<string, { type: string; defaultValue: number; validationEndpoint: string }> };
};

describe('devvit.json (P1.11, P2)', () => {
  it('keeps the app id and opens old posts in the full game through _direct_launch', () => {
    expect(cfg.name).toBe('gearfolk-race');
    expect(cfg.post.entrypoints._direct_launch).toEqual({ entry: cfg.post.entrypoints.game!.entry });
    expect(cfg.post.entrypoints._direct_launch!.entry).toBe('game.html');
  });

  it('declares the midnight rollover as a cron and the race post as a one-off task, all behind /internal/', () => {
    expect(cfg.scheduler.tasks.rollover).toEqual({ endpoint: '/internal/cron/rollover', cron: '0 0 * * *' });
    expect(cfg.scheduler.tasks['race-post']).toEqual({ endpoint: '/internal/cron/race-post' }); // no cron: only runJob starts it
    for (const t of Object.values(cfg.scheduler.tasks)) expect(t.endpoint.startsWith('/internal/')).toBe(true);
  });

  it('has one numeric mod setting for the race post hour, validated by the server', () => {
    expect(cfg.settings.subreddit.postHourUtc).toMatchObject({ type: 'number', defaultValue: 0, validationEndpoint: '/internal/settings/validate-post-hour' });
    expect(Object.keys(cfg.settings.subreddit)).toEqual(['postHourUtc']); // no free-text setting
  });
});
