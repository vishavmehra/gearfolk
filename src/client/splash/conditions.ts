// The day's workshop condition on the inline splash: a small painted plaque pinned to the machine's window, and a slip it opens (a tap again, or a tap on the
// slip, puts it away). Fog on the glass also hides the symptom line and shows the loop at its proper speed, so the card keeps the readout under the fog.
// Plain DOM and no handlers but `click`: the feed view takes taps only.

import './conditions.css';
import { cornerOf } from './corner';
import type { Challenge } from '../../shared/api';
import { FOG_LINE, workshopOf } from '../../shared/race/conditions';
import type { ConditionDef } from '../../shared/race/conditions';
import { glyphSvg } from '../ui/condition-glyphs';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
};

/** True when the splash must keep the symptom to itself: Fog on the glass. */
export const foggy = (challenge: Pick<Challenge, 'condition' | 'grand'>): boolean => challenge.condition === 'fog' && !challenge.grand;

/** What the symptom line says: the reading, or the fog that hides it. */
export const symptomShown = (challenge: Pick<Challenge, 'condition' | 'grand'>, reading: string): string => (foggy(challenge) ? FOG_LINE : reading);

function slipOf(def: ConditionDef): HTMLElement {
  const slip = el('div', 'cond-slip');
  slip.id = 'cond-slip';
  slip.hidden = true;
  slip.setAttribute('role', 'status');
  slip.append(
    el('b', 'cond-slip-name', def.name),
    el('p', 'cond-slip-flavour', def.flavour),
    el('p', 'cond-slip-rule', def.rule),
    el('p', 'cond-slip-bonus', def.bonus > 0 ? `+${def.bonus} points on your score card` : 'No bonus today')
  );
  return slip;
}

/** Pins the plaque for today's condition (or Fair weather on a Monday) to `stage`. Nothing on a day with neither. */
export function drawCondition(challenge: Challenge, stage: HTMLElement): void {
  const def = workshopOf(challenge);
  if (!def) return;
  const face = el('span', 'cond-tag-face');
  const mark = el('span', 'cond-tag-glyph');
  mark.innerHTML = glyphSvg(def.id, 18);
  face.append(mark, el('b', '', def.name));
  const tag = el('button', 'cond-tag');
  tag.id = 'cond';
  tag.type = 'button';
  tag.setAttribute('aria-label', `Workshop condition: ${def.name}. Tap to read what it does.`);
  tag.setAttribute('aria-expanded', 'false');
  tag.setAttribute('aria-controls', 'cond-slip');
  tag.append(face);
  const slip = slipOf(def);
  const toggle = (open: boolean): void => {
    slip.hidden = !open;
    tag.setAttribute('aria-expanded', String(open));
  };
  tag.addEventListener('click', () => toggle(Boolean(slip.hidden))); // hidden now: open it
  slip.addEventListener('click', () => toggle(false));
  stage.classList.add('has-cond');
  cornerOf(stage).append(tag);
  document.body.append(slip);
}
