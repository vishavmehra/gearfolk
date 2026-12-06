// Small DOM helpers for the panels: element builders and the painted skins (brass plaques, medallions, paper) that repaint when an
// element's box changes. The painters only draw the face; every word stays real DOM text, so screen readers and the font stack work.

import { paintMedallion, paintPaper, paintPlaque, paintSeal, type MedallionGlyph, type PlaqueState, type SealOpts } from './paint-dom';

/** The brass rule's inset on the panels: tighter than the 3D card's 16, so a phone keeps its reading width. */
export const PAPER_INSET = 10;

type Kid = Node | string | null | undefined | false;

/** Builds an element: `h('p', 'gf-note', 'text', child)`. Falsy children are skipped. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const k of kids) if (k) el.append(k);
  return el;
}

/**
 * A button with a click handler. A control is turned off with `aria-disabled` rather than `disabled`, so a tap on it still lands:
 * `onBlocked` (when given) runs then, to explain why it is off.
 */
export function button(cls: string, label: string, onClick: () => void, onBlocked?: () => void): HTMLButtonElement {
  const b = h('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', () => (b.getAttribute('aria-disabled') === 'true' ? onBlocked?.() : onClick()));
  return b;
}

/** Turns a control off or on in the way the stylesheet and assistive tech both read. */
export function setEnabled(el: HTMLElement, on: boolean): void {
  if (on) el.removeAttribute('aria-disabled');
  else el.setAttribute('aria-disabled', 'true');
}

/** Painted skins. Each one paints now and again whenever the element's box changes; `dispose` stops watching. */
export class Skins {
  private readonly paints = new WeakMap<Element, () => void>();
  private readonly observer: ResizeObserver | null;

  constructor() {
    this.observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => entries.forEach((e) => this.paints.get(e.target)?.()));
  }

  private add(el: HTMLElement, paint: () => void): () => void {
    this.paints.set(el, paint);
    this.observer?.observe(el);
    paint();
    return paint;
  }

  /** A brass plaque face. Returns the repaint, for when `state` changes. */
  plaque(el: HTMLElement, state: () => PlaqueState = () => 'idle'): () => void {
    el.classList.add('plaque');
    return this.add(el, () => paintPlaque(el, { label: '', state: state() }));
  }

  /** A round brass medallion face with its glyph; `active` lights it (the X-ray lens while it is on). */
  medallion(el: HTMLElement, glyph: MedallionGlyph, active: () => boolean = () => false): () => void {
    el.classList.add('medallion');
    return this.add(el, () => paintMedallion(el, { glyph, label: '', active: active() }));
  }

  /** A sheet of cream paper with a brass rule `inset` px in (default: the 3D card's 16). */
  paper(el: HTMLElement, inset?: number): () => void {
    el.classList.add('paper');
    return this.add(el, () => paintPaper(el, { inset }));
  }

  /** A round brass seal; `opts` is read at each repaint, so change what it points at and call the returned function. */
  seal(el: HTMLElement, opts: () => SealOpts): () => void {
    return this.add(el, () => paintSeal(el, opts()));
  }

  dispose(): void {
    this.observer?.disconnect();
  }
}
