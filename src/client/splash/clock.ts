// The Great Clock gauge on the inline card: one slim line, "Great Clock: 61 of 75 turns this week", a brass track under it and one pip per
// milestone reached. Plain DOM; hidden until the server sends a clock (older servers and a failed init leave the card as it was).

import './clock.css';
import { gaugeFill, gaugeLine } from '../../shared/great-clock';
import type { GreatClock } from '../../shared/great-clock';

/** Draws the gauge from a clock; `undefined` hides it. Safe to call again for each realtime nudge. */
export function drawClock(clock: GreatClock | undefined, root: ParentNode = document): void {
  const el = root.querySelector<HTMLElement>('#clock');
  if (!el) return;
  el.hidden = clock === undefined;
  if (clock === undefined) return;
  const line = gaugeLine(clock);
  el.setAttribute('aria-label', `${line}. ${clock.milestone} of 3 festival goals reached.`);
  el.dataset.milestone = String(clock.milestone);
  el.querySelector<HTMLElement>('#clock-text')!.textContent = line;
  el.querySelector<HTMLElement>('#clock-fill')!.style.width = `${Math.round(gaugeFill(clock) * 100)}%`;
  el.querySelectorAll<HTMLElement>('.clock-pip').forEach((pip, i) => pip.classList.toggle('is-lit', i < clock.milestone));
}
