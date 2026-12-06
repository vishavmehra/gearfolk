import { describe, expect, it } from 'vitest';
import { esc, highlight, partLabel, renderError, renderGazette, renderPending } from '../../src/client/gazette/render';
import { GAZETTE, RICH_GAZETTE } from './fixtures';

describe('the Gazette, from a fixture', () => {
  it('renders the compact podium inline', () => {
    const html = renderGazette(GAZETTE, 'inline');
    expect(html).toContain('gz-inline');
    expect(html).toContain('The Gearfolk Gazette');
    expect(html).toContain('Tue 8 Dec · Windmill · 12 tinkerers raced');
    expect(html.match(/class="gz-row /g)).toHaveLength(3);
    for (const [i, name] of ['cogsworth', 'tinkerella', 'brass_owl'].entries()) expect(html.indexOf(`u/${name}`)).toBeGreaterThan(i === 0 ? 0 : html.indexOf(`u/${['cogsworth', 'tinkerella'][i - 1]}`));
    expect(html).toContain('742<small> pts</small>');
    expect(html).toContain('0:41');
    expect(html).toContain('id="gz-open"');
    // The inline summary stays short: the honours and the town notes belong to the full edition.
    expect(html).not.toContain('Fastest Hands');
    expect(html).not.toContain('Town notes');
  });

  it('renders the full edition in expanded mode', () => {
    const html = renderGazette(GAZETTE, 'expanded');
    expect(html).toContain('gz-expanded');
    expect(html).not.toContain('gz-open');
    expect(html).toContain('Fastest Hands');
    expect(html).toContain('0:38'); // 38 400 ms
    expect(html).toContain('Truest Tick');
    expect(html).toContain('precision 148');
    expect(html).toContain('Streak honours');
    expect(html).toContain('12 days');
    expect(html).toContain('1 day<'); // singular
    expect(html).toContain('Town notes');
    expect(html).toContain('The Bakery chimney is warm again.');
    expect(html.match(/class="gz-row /g)).toHaveLength(3);
  });

  it('omits sections that have no data, and draws the P1 ones only when present', () => {
    const bare = renderGazette({ ...GAZETTE, fastestHands: null, truestTick: null, streaks: [], townTeaser: '' }, 'expanded');
    for (const title of ['Fastest Hands', 'Truest Tick', 'Streak honours', 'Town notes', 'Rare build', 'The guilds']) expect(bare).not.toContain(title);
    const rich = renderGazette({ ...GAZETTE, rareBuild: { name: 'cogsworth', value: 1 }, guilds: [{ guild: 'teal', score: 900 }] }, 'expanded');
    expect(rich).toContain('Rare build');
    expect(rich).toContain('Teal');
    expect(rich).toContain('900 pts');
  });

  it('copes with a day nobody finished', () => {
    for (const mode of ['inline', 'expanded'] as const) {
      const html = renderGazette({ ...GAZETTE, racers: 0, podium: [], fastestHands: null, truestTick: null, streaks: [] }, mode);
      expect(html).toContain('Nobody finished the repair');
      expect(html).toContain('0 tinkerers raced');
    }
  });

  it('escapes every name and line, and carries no link, form field or script', () => {
    const evil = '<img src=x onerror=alert(1)>"&\'';
    const html = [
      ...(['inline', 'expanded'] as const).map((mode) =>
        renderGazette(
          { ...GAZETTE, podium: [{ rank: 1, name: evil, total: 1, ms: 1000 }], fastestHands: { name: evil, value: 1 }, streaks: [{ name: evil, value: 2 }], townTeaser: evil },
          mode
        )
      ),
      renderPending(),
      renderError(),
    ].join('\n');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;');
    expect(html).not.toMatch(/<a[\s>]|<form|<input|<textarea|<script|https?:\/\/|href=/i);
  });

  it('escapes the five HTML characters', () => {
    expect(esc(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('has a state for an edition not yet written and for a failed fetch', () => {
    expect(renderPending()).toContain('presses are warming');
    expect(renderError()).toContain('id="gz-retry"');
  });
});

const titles = (html: string): string[] => [...html.matchAll(/<h2 class="gz-h2">([^<]*)<\/h2>/g)].map((m) => m[1] ?? '');

describe('the P1 and P2 sections', () => {
  const full = renderGazette(RICH_GAZETTE, 'expanded');

  it('draws every section, in the paper\'s order', () => {
    expect(titles(full)).toEqual([
      'The podium',
      'How the subreddit solved it',
      'Rare build',
      'The guilds',
      'Weekly Guild Cup',
      'Weekend duel',
      'Ribbons podium',
      'Badges of the day',
      'Streak honours',
      'Saboteur Saturday',
      'Town notes',
    ]);
  });

  it('draws none of them for a Gazette that has only P0 data', () => {
    const plain = titles(renderGazette(GAZETTE, 'expanded'));
    for (const t of ['How the subreddit solved it', 'Rare build', 'The guilds', 'Weekly Guild Cup', 'Weekend duel', 'Ribbons podium', 'Badges of the day', 'Saboteur Saturday']) expect(plain).not.toContain(t);
  });

  it('shows how the subreddit solved it as shares, biggest first, with a class tag and a bar', () => {
    expect(full.indexOf('20-tooth gear')).toBeLessThan(full.indexOf('22-tooth gear'));
    expect(full.indexOf('22-tooth gear')).toBeLessThan(full.indexOf('24-tooth gear'));
    expect(full).toContain('71%');
    expect(full).toContain('18%');
    expect(full).toContain('gz-tag-exact">Intended');
    expect(full).toContain('gz-tag-near">Near fix');
    expect(full).toContain('gz-tag-wrong">Other');
    expect(full).toContain('<rect width="71" height="10"/>');
  });

  it('says so, quietly, when nobody has a build to count or no guild has scored', () => {
    const quiet = renderGazette({ ...RICH_GAZETTE, solutions: [], guilds: [], cup: { week: '2026-W50', standings: [] } }, 'expanded');
    expect(quiet).toContain('No finished builds to count yet.');
    expect(quiet).toContain('No guild has scored yet. Join one from your score card.');
    expect(quiet).toContain('No guild has scored for the Cup yet this week.');
    const empty = renderGazette({ ...RICH_GAZETTE, racers: 0, podium: [], solutions: [], guilds: [] }, 'expanded');
    expect(empty).not.toContain('No finished builds');
    expect(empty).not.toContain('No guild has scored yet');
  });

  it('names the rare build\'s finders once each', () => {
    expect(full).toContain('u/brass_owl found the rarest build of the day.');
    expect(full.match(/class="gz-chip"/g)).toHaveLength(2); // brass_owl is the rare build and also in the finders: listed once
  });

  it('lights the leading guild and sorts by rank', () => {
    const table = full.slice(full.indexOf('aria-label="Guild standings"'), full.indexOf('Weekly Guild Cup'));
    expect(table.indexOf('Teal')).toBeLessThan(table.indexOf('Brass'));
    expect(table.indexOf('Brass')).toBeLessThan(table.indexOf('Walnut'));
    expect(table.match(/gz-lead/g)).toHaveLength(1);
    expect(table).toContain('12 finishers');
    expect(table).toContain('1 finisher<'); // singular
    expect(table).toContain('812 pts');
  });

  it('shows the cup week, the crown and the totals', () => {
    expect(full).toContain('Week 50');
    expect(full).toContain('Walnut wears the crown this week.');
    expect(full).toContain('2410 pts');
  });

  it('shows the duel with a bar each, and its verdict', () => {
    expect(full).toContain('Weekend of Sat 12 Dec');
    expect(full).toContain('Teal is ahead so far.');
    expect(full).toContain('<rect width="100" height="10"/>'); // the leader fills its bar
    expect(renderGazette({ ...RICH_GAZETTE, duel: { ...RICH_GAZETTE.duel!, winner: 'brass' } }, 'expanded')).toContain('Brass won the weekend.');
    expect(renderGazette({ ...RICH_GAZETTE, duel: { ...RICH_GAZETTE.duel!, scoreB: 812 } }, 'expanded')).toContain('Dead level so far.');
  });

  it('lists ribbons, badges and the Saboteur credit with plurals', () => {
    expect(full).toContain('7 ribbons');
    expect(full).toContain('1 ribbon<');
    expect(full).toContain('Champion');
    expect(full).toContain('Truest Tick');
    expect(full).toContain('Designed by u/brass_owl, picked by 14 votes. The fault was in the Music Box.');
    expect(renderGazette({ ...RICH_GAZETTE, saboteur: { credit: 'x', machine: 'well', votes: 1 } }, 'expanded')).toContain('picked by 1 vote.');
  });

  it('is still escaped everywhere the new sections take a name', () => {
    const evil = '<script>"\'&';
    const html = renderGazette(
      {
        ...RICH_GAZETTE,
        rareBuild: { name: evil, value: 1 },
        rareFinders: [evil],
        ribbonsPodium: [{ name: evil, value: 2 }],
        badges: [{ badge: 'rare', name: evil }],
        saboteur: { credit: evil, machine: 'music_box', votes: 2 },
        snoovatars: { [evil]: 'https://i.redd.it/x.png?a="b"&c=<d>' },
      },
      'expanded'
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('"b"');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('the inline highlight', () => {
  it('prefers the Saboteur credit, then a rare build, then the leading guild', () => {
    expect(highlight(RICH_GAZETTE)).toMatchObject({ kind: 'saboteur', text: 'fault by u/brass_owl' });
    const noSaboteur = { ...RICH_GAZETTE, saboteur: undefined };
    expect(highlight(noSaboteur)).toMatchObject({ kind: 'rare', text: 'u/brass_owl and 1 other' });
    expect(highlight({ ...noSaboteur, rareFinders: ['brass_owl'] })).toMatchObject({ kind: 'rare', text: 'found by u/brass_owl' });
    const guildOnly = { ...noSaboteur, rareBuild: undefined, rareFinders: undefined };
    expect(highlight(guildOnly)).toMatchObject({ kind: 'guild', text: 'Teal led with 812' });
    expect(highlight({ ...guildOnly, guilds: [{ guild: 'teal', score: 0 }] })).toBeNull();
    expect(highlight(GAZETTE)).toBeNull();
  });

  it('is one line on the inline edition and nowhere on the expanded one', () => {
    const inline = renderGazette(RICH_GAZETTE, 'inline');
    expect(inline.match(/class="gz-high /g)).toHaveLength(1);
    expect(inline).toContain('Saboteur Saturday</strong>');
    expect(inline).not.toContain('Weekend duel');
    expect(renderGazette(GAZETTE, 'inline')).not.toContain('gz-high');
    expect(renderGazette(RICH_GAZETTE, 'expanded')).not.toContain('gz-high');
  });

  it('escapes the credit', () => {
    expect(renderGazette({ ...RICH_GAZETTE, saboteur: { credit: '<b>', machine: 'well', votes: 1 } }, 'inline')).toContain('fault by u/&lt;b&gt;');
  });
});

describe('medallions', () => {
  it('lays the snoovatar over the monogram when the server has one, and the monogram alone when it has not', () => {
    const html = renderGazette(RICH_GAZETTE, 'expanded');
    expect(html).toContain('<img class="gz-snoo" src="https://i.redd.it/snoovatar/avatars/cogsworth.png"');
    expect(html.match(/<img /g)).toHaveLength(html.match(/cogsworth.png/g)?.length ?? 0);
    expect(html).toContain('<span class="gz-mono">T</span>'); // tinkerella: null, so no image
    expect(html).not.toMatch(/onerror|onload|style=/i);
  });

  it('accepts https images only', () => {
    for (const url of ['http://i.redd.it/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//i.redd.it/a.png', 'not a url', '']) {
      expect(renderGazette({ ...RICH_GAZETTE, snoovatars: { cogsworth: url } }, 'expanded')).not.toContain('<img');
    }
  });
});

describe('part labels', () => {
  it('reads a part id as plain words', () => {
    expect(partLabel('gear_spur_20_m1_brass')).toBe('20-tooth gear');
    expect(partLabel('gear_bevel_12_brass')).toBe('12-tooth bevel gear');
    expect(partLabel('spring_worn_brass')).toBe('Worn mainspring');
    expect(partLabel('spring_standard_brass')).toBe('Standard mainspring');
    expect(partLabel('shaft_long_brass')).toBe('Shaft long');
    expect(partLabel('winding_key_polished_brass')).toBe('Winding key');
    expect(partLabel('')).toBe('A part');
  });
});
