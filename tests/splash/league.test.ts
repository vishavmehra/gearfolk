import { describe, expect, it } from 'vitest';
import type { GazetteData, LeagueData } from '../../src/shared/api';
import { renderGazette } from '../../src/client/gazette/render';
import { GAZETTE } from './fixtures';

const LEAGUE: LeagueData = {
  week: '2026-W50',
  subreddit: 'gearfolk_race_dev',
  towns: 3,
  rank: 2,
  rows: [
    { rank: 1, subreddit: 'saltwind_harbour', town: 'saltwind', score: 3120, finishers: 41 },
    { rank: 2, subreddit: 'gearfolk_race_dev', town: 'tockton', score: 2988, finishers: 12 },
    { rank: 3, subreddit: 'tick_town', town: 'tockton', score: 410, finishers: 2 },
  ],
};
const withLeague = (league: LeagueData | undefined): GazetteData => ({ ...GAZETTE, ...(league ? { league } : {}) });
const section = (html: string): string => /<section class="gz-section gz-league">[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';

describe('the Town League in the Gazette', () => {
  it('draws an antique ledger: a head, a row for each subreddit, the town as a plaque, and this subreddit marked', () => {
    const html = section(renderGazette(withLeague(LEAGUE), 'expanded'));
    expect(html).toContain('<h2 class="gz-h2">The Town League</h2>');
    expect(html).toContain('Week 50');
    expect(html).toContain('aria-label="Town League standings, Week 50"');
    for (const th of ['No.', 'Subreddit and town', 'Points']) expect(html).toContain(`<th scope="col">${th}</th>`);
    expect(html.match(/<tr class="gz-lg-row/g)).toHaveLength(3);
    expect(html.indexOf('r/saltwind_harbour')).toBeLessThan(html.indexOf('r/gearfolk_race_dev'));
    expect(html.indexOf('r/gearfolk_race_dev')).toBeLessThan(html.indexOf('r/tick_town'));
    expect(html).toContain('<span class="gz-tplaque gz-tplaque-saltwind">Saltwind</span>');
    expect(html).toContain('<span class="gz-tplaque gz-tplaque-tockton">Tockton</span>');
    expect(html).toContain('3120');
    expect(html).toContain('41 finishers this week');
    expect(html).toContain('2 finishers this week');
    expect(html.match(/gz-lg-you/g)).toHaveLength(1);
    expect(/gz-lg-you"><th[^>]*><span class="gz-rank">2<\/span><\/th><td class="gz-lg-sub"><span class="gz-lg-name">r\/gearfolk_race_dev/.test(html)).toBe(true);
    expect(html).toContain('r/gearfolk_race_dev ranks 2 of 3 towns this week.');
    expect(html).not.toContain('More towns join');
  });

  it('shows even one row, with the line about more towns joining', () => {
    const one: LeagueData = { week: '2026-W50', subreddit: 'gearfolk_race_dev', towns: 1, rank: 1, rows: [{ rank: 1, subreddit: 'gearfolk_race_dev', town: 'tockton', score: 700, finishers: 1 }] };
    const html = section(renderGazette(withLeague(one), 'expanded'));
    expect(html.match(/<tr class="gz-lg-row/g)).toHaveLength(1);
    expect(html).toContain('1 finisher this week');
    expect(html).toContain('More towns join as other subreddits install Gearfolk.');
    expect(html).not.toContain('ranks 1 of');
  });

  it('gives a subreddit below the top ten its own row after a gap', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, subreddit: `town_${i}`, town: 'tockton' as const, score: 900 - i, finishers: 3 }));
    const html = section(renderGazette(withLeague({ week: '2026-W50', subreddit: 'late_town', towns: 14, rank: 14, rows, you: { rank: 14, subreddit: 'late_town', town: 'saltwind', score: 12, finishers: 1 } }), 'expanded'));
    expect(html.match(/<tr class="gz-lg-row/g)).toHaveLength(11);
    expect(html.indexOf('gz-lg-gap')).toBeGreaterThan(html.indexOf('r/town_9'));
    expect(html.indexOf('r/late_town')).toBeGreaterThan(html.indexOf('gz-lg-gap'));
    expect(html).toContain('ranks 14 of 14 towns');
  });

  it('is left out when there is no league, the inline summary stays short, and every name is escaped', () => {
    expect(renderGazette(withLeague(undefined), 'expanded')).not.toContain('Town League');
    expect(renderGazette(withLeague({ ...LEAGUE, rows: [] }), 'expanded')).not.toContain('Town League');
    expect(renderGazette(withLeague(LEAGUE), 'inline')).not.toContain('Town League');
    const evil = '<img src=x onerror=alert(1)>';
    const html = renderGazette(withLeague({ ...LEAGUE, rows: [{ rank: 1, subreddit: evil, town: 'tockton', score: 1, finishers: 1 }], subreddit: evil }), 'expanded');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(section(html)).not.toMatch(/href=|https?:|<form|<input|<script/);
  });
});
