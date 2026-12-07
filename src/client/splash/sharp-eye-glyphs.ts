// The painted glyphs of the Sharp Eye chips: a brass part with an ink outline, one drawing per kind of part, and the eye on the card's corner tab.
// Static markup built from fixed numbers (no text from the server ever goes into it), so setting it as `innerHTML` is safe. No namespace attribute
// is needed for an `<svg>` the HTML parser reads, and the app code carries no URL.

import type { SharpEyeOption } from '../../shared/sharp-eye';

const INK = '#2A1A0F';
const BRASS = '#C9A227';
const LAMP = '#FFC66D';
const CREAM = '#F2E6CF';

const n = (x: number): string => x.toFixed(1);
const svg = (inner: string): string => `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">${inner}</svg>`;
const paint = (extra = ''): string => `fill="${BRASS}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"${extra}`;

/** A toothed wheel's outline: `teeth` teeth between the radii `inner` and `outer` (a `saw` wheel has ratchet teeth). */
function toothed(teeth: number, outer: number, inner: number, saw = false): string {
  const step = (Math.PI * 2) / teeth;
  const at = (a: number, r: number): string => `${n(16 + r * Math.cos(a))} ${n(16 + r * Math.sin(a))}`;
  const rises = saw ? [0, 0.8, 0.85] : [0, 0.15, 0.45, 0.6];
  const radii = saw ? [inner, outer, inner] : [inner, outer, outer, inner];
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) rises.forEach((f, j) => pts.push(at((i + f) * step, radii[j] ?? inner)));
  return `<path d="M${pts.join(' L')} Z" ${paint()}/>`;
}

/** A flat spiral: the mainspring's coil. */
function coil(): string {
  const pts: string[] = [];
  for (let a = 0; a <= Math.PI * 6; a += 0.4) pts.push(`${n(16 + (3 + a * 0.68) * Math.cos(a))} ${n(16 + (3 + a * 0.68) * Math.sin(a))}`);
  return `<path d="M${pts.join(' L')}" fill="none" stroke="${INK}" stroke-width="4.4" stroke-linecap="round"/><path d="M${pts.join(' L')}" fill="none" stroke="${BRASS}" stroke-width="2.2" stroke-linecap="round"/>`;
}

const hub = (r = 3): string => `<circle cx="16" cy="16" r="${r}" fill="${LAMP}" stroke="${INK}" stroke-width="1.5"/>`;
const bar = (x: number, y: number, w: number, h: number): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" ${paint()}/>`;

const GLYPHS = {
  gear: toothed(10, 14, 11) + hub(),
  bevel: toothed(8, 14, 11) + `<path d="M16 16 L7 8 M16 16 L25 8 M16 16 L16 5" stroke="${INK}" stroke-width="1.2" fill="none"/>` + hub(2.5),
  spring: coil(),
  shaft: bar(2, 13, 28, 6) + bar(5, 9, 3, 14) + bar(24, 9, 3, 14),
  governor: `<path d="M16 4 V28 M16 12 L6 20 M16 12 L26 20" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="6" cy="21" r="4" ${paint()}/><circle cx="26" cy="21" r="4" ${paint()}/>${hub(2.5)}`,
  anchor: `<path d="M5 6 H27 L27 10 H22 V20 L16 28 L10 20 V10 H5 Z" ${paint()}/><circle cx="16" cy="11" r="2" fill="${LAMP}" stroke="${INK}" stroke-width="1.2"/>`,
  pendulum: `<path d="M16 3 V20" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="23" r="6" ${paint()}/><circle cx="14" cy="21" r="1.6" fill="${LAMP}"/>`,
  ratchet: toothed(12, 14, 11, true) + hub(),
  disc:
    `<circle cx="16" cy="16" r="13" ${paint()}/><circle cx="16" cy="16" r="9" fill="${CREAM}" stroke="${INK}" stroke-width="1.5"/>` +
    [0, 60, 120].map((d) => `<path d="M16 16 L${n(16 + 9 * Math.cos((d * Math.PI) / 180))} ${n(16 + 9 * Math.sin((d * Math.PI) / 180))} M16 16 L${n(16 - 9 * Math.cos((d * Math.PI) / 180))} ${n(16 - 9 * Math.sin((d * Math.PI) / 180))}" stroke="${INK}" stroke-width="1.8"/>`).join('') +
    hub(),
  part: toothed(6, 13, 10) + hub(4),
} as const;

const KIND: Readonly<Record<string, keyof typeof GLYPHS>> = {
  spur_gear: 'gear',
  bevel_gear: 'bevel',
  spring: 'spring',
  shaft: 'shaft',
  crank: 'shaft',
  governor: 'governor',
  vane: 'governor',
  escapement: 'anchor',
  pendulum: 'pendulum',
  ratchet: 'ratchet',
  pawl: 'ratchet',
  cam: 'disc',
  flywheel: 'disc',
  pulley: 'disc',
  belt: 'disc',
};

/** The painted glyph for a part of this family, as SVG markup. */
export const glyphFor = (family: SharpEyeOption['family']): string => svg(GLYPHS[KIND[family] ?? 'part']);

/** The eye on the corner tab: an almond of cream, a lamp-lit iris, an ink pupil. */
export const EYE_GLYPH = svg(
  `<path d="M2 16 Q16 4 30 16 Q16 28 2 16 Z" fill="${CREAM}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="16" cy="16" r="6" fill="${LAMP}" stroke="${INK}" stroke-width="1.5"/><circle cx="16" cy="16" r="2.4" fill="${INK}"/>`
);
