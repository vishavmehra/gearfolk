// The small line drawings on the workshop condition plaques: one for each condition and one for Fair weather. Markup only (the HTML parser puts an `<svg>` in the
// right namespace, so no namespace URL is needed: an app may not carry an outbound link). The stroke takes the colour of the text around it.

import type { ConditionId } from '../../shared/race';

const PATHS: Readonly<Record<ConditionId | 'fair', string>> = {
  low_lamp: '<path d="M12 2.5c1.7 2.3 3.2 3.8 3.2 5.9a3.2 3.2 0 0 1-6.4 0c0-2.1 1.5-3.6 3.2-5.9z"/><path d="M12 12.5v3M8 21.5h8M9 21.5v-6h6v6"/>',
  no_helper: '<circle cx="12" cy="7.5" r="3.2"/><path d="M5.5 20.5c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M4 4l16 16"/>',
  crowded_tray: '<path d="M3 15h18l-2 5.5H5z"/><circle cx="8" cy="11.2" r="2.4"/><circle cx="14.2" cy="10.6" r="3"/><circle cx="19" cy="12.6" r="1.7"/>',
  stiff_key: '<circle cx="8" cy="8" r="4.2"/><path d="M11 11l9.5 9.5M15.5 15.5l2.6-2.6M18.6 18.6l2-2"/>',
  fog: '<path d="M7 15.5a4 4 0 0 1 .7-7.9A5.2 5.2 0 0 1 17.6 8.6 3.5 3.5 0 0 1 17.2 15.5z"/><path d="M5.5 19h13M8.5 22h7"/>',
  fair: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
};

/** The drawing of a condition (`undefined`: Fair weather's sun) as an `<svg>` string, `size` px square. */
export const glyphSvg = (id: ConditionId | undefined, size = 22): string =>
  `<svg class="cond-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PATHS[id ?? 'fair']}</svg>`;
