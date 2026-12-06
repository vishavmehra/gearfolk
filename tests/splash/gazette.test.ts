import { describe, expect, it } from 'vitest';
import { esc, renderError, renderGazette, renderPending } from '../../src/client/gazette/render';
import { GAZETTE } from './fixtures';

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
