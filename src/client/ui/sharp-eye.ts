// The words of Sharp Eye, shared by the inline card and the score card. Pure: no DOM, no fetch, so the copy is tested in node.

import type { SharpEyeCrowd, SharpEyeResponse, SharpEyeResult } from '../../shared/sharp-eye';
import { socketLabel } from './format';

/** A socket as the name of a part inside a sentence: "cylinder wheel". */
export const partName = (id: string): string => socketLabel(id).toLowerCase();

/** "41% called it": after the day closes, the share of the day's guessers who picked the faulty part. */
export const crowdLine = (crowd: SharpEyeCrowd): string => `${crowd.pct}% called it`;

/** The line on the score card under the points: the call, and the part when it was missed. The bonus has its own row. */
export const sharpEyeLine = (r: SharpEyeResult): string => (r.called ? 'Sharp Eye: you called it.' : `Not this time: it was the ${partName(r.answer)}.`);

export type ChipTone = 'open' | 'locked' | 'win' | 'miss' | 'info';

/** The corner tab on the machine's window: two short lines and the full sentence for a screen reader. */
export interface ChipView {
  tone: ChipTone;
  line1: string;
  line2: string;
  spoken: string;
}

/** The corner tab for a Sharp Eye state, or null when there is nothing to show (off, or a run that started with no guess). */
export function chipView(s: SharpEyeResponse | null): ChipView | null {
  if (!s || s.status === 'off') return null;
  if (s.status === 'open') {
    return { tone: 'open', line1: 'Sharp Eye', line2: 'Make a guess', spoken: 'Sharp Eye: guess which of four parts is at fault before you start. One guess a day.' };
  }
  if (s.status === 'locked') {
    if (!s.guess) return null;
    return {
      tone: 'locked',
      line1: 'Sharp Eye: locked in',
      line2: `Your call: ${socketLabel(s.guess)}`,
      spoken: `Your Sharp Eye guess is locked: the ${partName(s.guess)}. The answer shows when you finish your ranked run.`,
    };
  }
  const r = s.reveal;
  if (!r) return null;
  const crowd = r.crowd ? crowdLine(r.crowd) : '';
  const tail = crowd ? ` ${crowd}.` : '';
  if (s.guess === undefined) {
    return { tone: 'info', line1: 'Sharp Eye', line2: `It was the ${partName(r.answer)}`, spoken: `Sharp Eye: it was the ${partName(r.answer)}.${tail}` };
  }
  if (r.called) {
    const points = r.bonus > 0 ? `+${r.bonus} points` : '';
    return {
      tone: 'win',
      line1: 'Sharp Eye: you called it',
      line2: [points, crowd].filter(Boolean).join(' · ') || `It was the ${partName(r.answer)}`,
      spoken: `Sharp Eye: you called it.${r.bonus > 0 ? ` +${r.bonus} points.` : ''}${tail}`,
    };
  }
  return { tone: 'miss', line1: 'Not this time:', line2: `it was the ${partName(r.answer)}`, spoken: `Not this time: it was the ${partName(r.answer)}.${tail}` };
}

/** What the chooser says under its chips, for a state that cannot be changed (the open state has its own words, which depend on the pick). */
export function chooserNote(s: SharpEyeResponse): string {
  if (s.status === 'locked') return s.guess ? 'Locked in. Start your run when you are ready: the answer shows when you finish.' : 'The run has started, so the guess is shut.';
  if (s.status === 'revealed') return chipView(s)?.spoken ?? '';
  return '';
}
