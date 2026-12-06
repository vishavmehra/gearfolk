// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { medalHtml, monogram, safeImageUrl, watchMedals } from '../../src/client/gazette/medal';

describe('the monogram', () => {
  it('is the first letter or digit, upper-cased', () => {
    expect(monogram('cogsworth')).toBe('C');
    expect(monogram('  tinkerella')).toBe('T');
    expect(monogram('_brass_owl')).toBe('B');
    expect(monogram('-9lives')).toBe('9');
    expect(monogram('émile')).toBe('É');
  });

  it('copes with names that have no letter, an emoji or nothing at all', () => {
    expect(monogram('🙂')).toBe('🙂');
    expect(monogram('__')).toBe('_');
    expect(monogram('')).toBe('?');
    expect(monogram('   ')).toBe('?');
  });
});

describe('the image address', () => {
  it('passes a well-formed https URL, normalised, and nothing else', () => {
    expect(safeImageUrl('https://i.redd.it/a.png')).toBe('https://i.redd.it/a.png');
    expect(safeImageUrl('HTTPS://I.REDD.IT/a b.png')).toBe('https://i.redd.it/a%20b.png');
    for (const bad of ['http://i.redd.it/a.png', 'ftp://x/y', 'javascript:alert(1)', '', 'nope', null, undefined]) expect(safeImageUrl(bad)).toBeNull();
  });

  it('puts the monogram first and the image after it, with no handler attribute', () => {
    const html = medalHtml('Mira', 'https://i.redd.it/a.png');
    expect(html.indexOf('gz-mono')).toBeLessThan(html.indexOf('gz-snoo'));
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/\son\w+=/i);
    expect(medalHtml('Mira', null)).not.toContain('<img');
  });
});

describe('watching the images', () => {
  const stops: Array<() => void> = [];
  afterEach(() => stops.splice(0).forEach((stop) => stop()));

  const setup = (): { root: HTMLElement; img: HTMLImageElement; other: HTMLImageElement } => {
    const root = document.createElement('div');
    root.innerHTML = medalHtml('Mira', 'https://i.redd.it/a.png') + '<img class="other" alt="" src="https://i.redd.it/b.png">';
    stops.push(watchMedals(root));
    return { root, img: root.querySelector<HTMLImageElement>('.gz-snoo')!, other: root.querySelector<HTMLImageElement>('.other')! };
  };

  it('removes an image that fails, so the monogram shows', () => {
    const { root, img } = setup();
    img.dispatchEvent(new Event('error'));
    expect(root.querySelector('.gz-snoo')).toBeNull();
    expect(root.querySelector('.gz-mono')?.textContent).toBe('M');
  });

  it('fades in one that loads, and leaves other images alone', () => {
    const { img, other } = setup();
    img.dispatchEvent(new Event('load'));
    expect(img.classList.contains('is-loaded')).toBe(true);
    other.dispatchEvent(new Event('error'));
    expect(other.parentElement).not.toBeNull();
  });

  it('stops listening when told to', () => {
    const { root, img } = setup();
    stops.pop()?.();
    img.dispatchEvent(new Event('error'));
    expect(root.querySelector('.gz-snoo')).not.toBeNull();
  });
});
