import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT = resolve(__dirname, '../../src/client');
const read = (file: string): string => readFileSync(join(CLIENT, file), 'utf8');
const sources = (dir: string, ext: RegExp): string[] => readdirSync(join(CLIENT, dir)).filter((f) => ext.test(f)).map((f) => `${dir}/${f}`);

/** Every `selector { ... }` rule in a CSS text that sets overflow to auto or scroll: its selector list. */
function scrollingRules(css: string): string[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: string[] = [];
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/overflow(-x|-y)?\s*:\s*(auto|scroll|overlay)/i.test(m[2] ?? '')) found.push((m[1] ?? '').trim());
  }
  return found;
}

describe('the inline splash does not trap scroll', () => {
  const css = [...sources('splash', /\.css$/), 'styles/tokens.css'].map(read).join('\n');
  const html = read('splash.html');

  it('has no overflow auto or scroll in any stylesheet it loads, or in the page', () => {
    expect(scrollingRules(css)).toEqual([]);
    expect(html).not.toMatch(/overflow(-x|-y)?\s*:\s*(auto|scroll)/i);
    expect(html).not.toMatch(/<style[\s>]/); // all styling is in the checked stylesheets
  });

  it('clips the page itself, so the iframe never has anything to scroll', () => {
    expect(css).toMatch(/html,\s*body\s*\{[^}]*overflow:\s*hidden/);
  });

  it('has no scroll, wheel, touch-move or pointer-move handler and no touch-action: none', () => {
    const code = sources('splash', /\.ts$/).map(read).join('\n');
    expect(code).not.toMatch(/['"](wheel|scroll|touchmove|touchstart|touchend|pointermove|mousemove)['"]/);
    expect(code).not.toMatch(/\.style\.overflow|scrollTo|scrollIntoView|preventDefault/);
    expect(css).not.toMatch(/touch-action\s*:\s*none/);
  });

  it('keeps the Start target at least 44 px', () => {
    const start = /\.start\s*\{[^}]*width:\s*(\d+)px[^}]*height:\s*(\d+)px/.exec(css);
    expect(Number(start?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(start?.[2])).toBeGreaterThanOrEqual(44);
  });
});

describe('the Gazette', () => {
  const css = read('gazette/gazette.css');

  it('scrolls only in expanded mode', () => {
    const rules = scrollingRules(css);
    expect(rules.length).toBeGreaterThan(0);
    for (const selector of rules) {
      for (const one of selector.split(',')) expect(one.trim()).toContain('.mode-expanded');
    }
    expect(css).toMatch(/html,\s*body\s*\{[^}]*overflow:\s*hidden/);
  });

  it('has no scroll or touch handlers, and no touch-action: none', () => {
    const code = sources('gazette', /\.ts$/).map(read).join('\n');
    expect(code).not.toMatch(/['"](wheel|scroll|touchmove|touchstart|touchend|pointermove|mousemove)['"]/);
    expect(css).not.toMatch(/touch-action\s*:\s*none/);
  });
});
