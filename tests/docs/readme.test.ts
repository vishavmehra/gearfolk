import { describe, expect, it } from 'vitest';

import readme from '../../README.md?raw';

describe('README', () => {
  it.each(['Play', 'Scoring', 'Your data', 'Moderators', 'Credits'])('has a "%s" section', (name) => {
    expect(readme).toMatch(new RegExp(`^## ${name}$`, 'm'));
  });

  it('ends with the Developer notes section', () => {
    const headings = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings.at(-1)).toBe('Developer notes');
  });

  it('contains no URL outside Developer notes', () => {
    const outside = readme.slice(0, readme.indexOf('\n## Developer notes\n'));
    expect(outside).not.toMatch(/https?:\/\/|www\./i);
  });
});
