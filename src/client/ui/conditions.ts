// The workshop condition on the race screens: the painted plaque on the letter card, and the HUD chip that explains itself when it is tapped. Both read the
// condition's def (shared/race/conditions.ts), so the words are one authored set. Taps only: nothing here needs a drag, a hover or a keyboard.

import '../styles/conditions.css';
import type { ConditionDef } from '../../shared/race';
import { glyphSvg } from './condition-glyphs';
import { h } from './dom';

const glyph = (def: ConditionDef, size: number): HTMLElement => {
  const span = h('span', 'cond-glyph-wrap');
  span.innerHTML = glyphSvg(def.id, size);
  return span;
};

const bonusWords = (def: ConditionDef): string => (def.bonus > 0 ? `+${def.bonus} points on your score card` : 'No bonus today');

/** The plaque on the letter card: the painted name and its drawing, the postscript in the letter's voice, and the rule in plain words. */
export function conditionPlaque(def: ConditionDef): HTMLElement {
  const el = h(
    'aside',
    'cond-plaque',
    h('span', 'cond-seal', glyph(def, 26)),
    h('div', 'cond-text', h('p', 'cond-head', h('b', 'cond-name', def.name), h('span', 'cond-bonus', bonusWords(def))), h('p', 'cond-flavour', def.flavour), h('p', 'cond-rule', def.rule))
  );
  el.setAttribute('aria-label', `Workshop condition: ${def.name}`);
  return el;
}

export interface ConditionChip {
  el: HTMLElement;
  /** Puts the explanation away. */
  close(): void;
  dispose(): void;
}

/** How long the explanation stays when nobody taps it away, milliseconds. */
export const NOTE_MS = 12_000;

/**
 * The HUD chip for a condition: a small painted tag with its drawing and name (a 44 px target around it). A tap opens a slip that says what it does and what it pays;
 * another tap, a tap on the slip, or the time running out puts it away.
 */
export function createConditionChip(def: ConditionDef): ConditionChip {
  const note = h(
    'div',
    'cond-note',
    h('b', 'cond-name', def.name),
    h('p', 'cond-flavour', def.flavour),
    h('p', 'cond-rule', h('strong', '', 'The rule. '), def.rule),
    h('p', 'cond-bonus', bonusWords(def))
  );
  note.id = 'gf-cond-note';
  note.hidden = true;
  const face = h('span', 'cond-face', glyph(def, 18), h('b', '', def.name));
  const chip = h('button', 'cond-chip', face);
  chip.type = 'button';
  chip.setAttribute('aria-label', `Workshop condition: ${def.name}. Tap to read what it does.`);
  chip.setAttribute('aria-expanded', 'false');
  chip.setAttribute('aria-controls', note.id);
  let timer: number | undefined;
  const close = (): void => {
    window.clearTimeout(timer);
    note.hidden = true;
    chip.setAttribute('aria-expanded', 'false');
  };
  const toggle = (): void => {
    if (!note.hidden) return close();
    note.hidden = false;
    chip.setAttribute('aria-expanded', 'true');
    timer = window.setTimeout(close, NOTE_MS);
  };
  chip.addEventListener('click', toggle);
  note.addEventListener('click', close);
  const el = h('div', 'cond', chip, note);
  return { el, close, dispose: () => window.clearTimeout(timer) };
}
