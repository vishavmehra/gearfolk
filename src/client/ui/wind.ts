// The winding dial: a small brass-bezelled gauge with one pip for each unit the key has been turned, and the words beside it. It stands in for the 3D run sign's
// "Wound 3 of 8" slip on a phone held upright (the bench is rolled there and the sign would sit under the clock). It owns no state: `set` paints what the key says.

import { h } from './dom';

const RADIUS = 15;
const GAP_DEG = 12;

/** The words for the dial: the count, and what to do next. Pure. */
export function windWords(units: number, max: number): { title: string; hint: string } {
  const u = Math.max(0, Math.min(max, Math.round(units)));
  if (u <= 0) return { title: `Wound 0 of ${max}`, hint: 'Tap the key to wind it' };
  if (u >= max) return { title: `Wound ${u} of ${max}`, hint: 'Fully wound. Press Run' };
  return { title: `Wound ${u} of ${max}`, hint: 'Wind it more, or press Run' };
}

/** The path of pip `i` of `max`: an arc round the dial, clockwise from the top, a small gap between neighbours. */
export function pipPath(i: number, max: number): string {
  const span = 360 / max;
  const a0 = ((-90 + i * span + GAP_DEG / 2) * Math.PI) / 180;
  const a1 = ((-90 + (i + 1) * span - GAP_DEG / 2) * Math.PI) / 180;
  const pt = (a: number): string => `${(22 + RADIUS * Math.cos(a)).toFixed(2)} ${(22 + RADIUS * Math.sin(a)).toFixed(2)}`;
  return `M ${pt(a0)} A ${RADIUS} ${RADIUS} 0 0 1 ${pt(a1)}`;
}

export interface WindDial {
  el: HTMLElement;
  /** Paints `units` of `max`; `byHand` false (a machine with no key to turn) hides the dial. */
  set(units: number, max: number, byHand: boolean): void;
}

/** The dial's face as markup: the HTML parser puts `<svg>` in the right namespace, so no namespace URL is needed (an app may not carry an outbound link). */
const faceOf = (max: number): string =>
  `<circle class="gf-wind-bezel" cx="22" cy="22" r="20.5"/>${Array.from({ length: max }, (_, i) => `<path class="gf-wind-pip" d="${pipPath(i, max)}"/>`).join('')}` +
  '<text class="gf-wind-count" x="22" y="22" text-anchor="middle" dominant-baseline="central"></text>';

export function createWindDial(): WindDial {
  const svg = h('div', 'gf-wind-svg');
  svg.innerHTML = '<svg class="gf-wind-dial" viewBox="0 0 44 44" aria-hidden="true"></svg>';
  const face = svg.querySelector('svg') as SVGSVGElement;
  let drawn = 0;

  const title = h('span', 'gf-wind-title', '');
  const hint = h('span', 'gf-wind-hint', '');
  const el = h('div', 'gf-wind', svg, h('span', 'gf-wind-words', title, hint));
  el.setAttribute('role', 'status');
  el.hidden = true;

  return {
    el,
    set(units, max, byHand) {
      el.hidden = !byHand;
      if (!byHand) return;
      if (drawn !== max) {
        face.innerHTML = faceOf(max);
        drawn = max;
      }
      const lit = Math.max(0, Math.min(max, Math.round(units)));
      face.querySelectorAll('.gf-wind-pip').forEach((p, i) => p.classList.toggle('is-lit', i < lit));
      (face.querySelector('.gf-wind-count') as Element).textContent = String(lit);
      const words = windWords(lit, max);
      title.textContent = words.title;
      hint.textContent = words.hint;
      el.classList.toggle('is-full', lit >= max);
    },
  };
}
