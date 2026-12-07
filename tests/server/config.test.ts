import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const cfg = JSON.parse(readFileSync(new URL('../../devvit.json', import.meta.url), 'utf8')) as {
  name: string;
  post: { entrypoints: Record<string, { entry: string; inline?: boolean }> };
  scheduler: { tasks: Record<string, { endpoint: string; cron?: string }> };
  settings: { subreddit: Record<string, { type: string; label?: string; defaultValue: unknown; validationEndpoint?: string; options?: Array<{ label: string; value: string }>; helpText?: string }> };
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

  it('has a numeric mod setting for the race post hour, validated by the server', () => {
    expect(cfg.settings.subreddit.postHourUtc).toMatchObject({ type: 'number', defaultValue: 0, validationEndpoint: '/internal/settings/validate-post-hour' });
    expect(Object.values(cfg.settings.subreddit).every((s) => s.type !== 'string' && s.type !== 'paragraph')).toBe(true); // no free-text setting
  });

  it('has a checkbox that lets the mods keep the subreddit out of the Town League, on by default', () => {
    expect(cfg.settings.subreddit.joinLeague).toMatchObject({ type: 'boolean', label: 'Join the cross-subreddit Town League', defaultValue: true });
  });

  it('has a town select: Tockton, Saltwind or rotate by season, Tockton by default (P2)', () => {
    const town = cfg.settings.subreddit.town!;
    expect(town.type).toBe('select');
    expect(town.defaultValue).toBe('tockton');
    expect(town.options?.map((o) => o.value)).toEqual(['tockton', 'saltwind', 'rotate']);
    expect(town.options?.map((o) => o.label)).toEqual(['Tockton', 'Saltwind', 'Rotate by season']);
    expect(town.options?.some((o) => o.value === town.defaultValue)).toBe(true);
    expect(town.helpText).toBeTruthy();
    expect(JSON.stringify(town)).not.toMatch(/https?:/); // no outbound link in a setting
  });
});
