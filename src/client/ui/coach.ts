// Three coach marks, shown once: a small slip above the dock that points at a medallion. "Once" is a localStorage flag (memory when the
// webview refuses storage); Devvit clears it on an app update, so a player may meet the marks again after one.

import { button, h, type Skins } from './dom';
import type { ControlId } from './hud';
import { store } from './storage';

export const COACH_KEY = 'gearfolk:coach:v1';

export interface CoachStep {
  /** The medallion this step points at. */
  target: ControlId;
  title: string;
  text: string;
}

export const COACH_STEPS: readonly CoachStep[] = [
  { target: 'xray', title: 'Look inside', text: 'The lens shows what turns inside the machine. Find the part that is wrong.' },
  { target: 'run', title: 'Test it', text: 'Seat a part from the tray in its socket, then press Run to see whether it runs true.' },
  { target: 'finish', title: 'Send it in', text: 'When it runs true, Finish sends your time to the board. The Helper is there if you are stuck.' },
];

export interface Coach {
  el: HTMLElement;
  /** Starts the marks if they have not been seen. Safe to call more than once. */
  start(): void;
  dispose(): void;
}

export function createCoach(skins: Skins, controls: Record<ControlId, HTMLElement>): Coach {
  let index = -1;
  const step = h('p', 'gf-eyebrow', '');
  const head = h('h3', 'gf-coach-title', '');
  const text = h('p', 'gf-coach-text', '');
  const next = button('gf-small', 'Next', () => go(index + 1));
  const skip = button('gf-link', 'Skip', () => finish());
  skins.plaque(next);
  const slip = h('div', 'gf-coach-slip slip', step, head, text, h('div', 'gf-coach-actions', skip, next));
  slip.setAttribute('role', 'dialog');
  slip.setAttribute('aria-label', 'How to play');
  const el = h('div', 'gf-coach', slip);
  el.hidden = true;

  function mark(on: ControlId | null): void {
    for (const [id, node] of Object.entries(controls)) node.parentElement?.classList.toggle('is-coached', id === on);
  }

  function finish(): void {
    index = COACH_STEPS.length;
    el.hidden = true;
    mark(null);
    store.set(COACH_KEY, '1');
  }

  function go(i: number): void {
    const s = COACH_STEPS[i];
    if (!s) return finish();
    index = i;
    step.textContent = `Step ${i + 1} of ${COACH_STEPS.length}`;
    head.textContent = s.title;
    text.textContent = s.text;
    next.textContent = i === COACH_STEPS.length - 1 ? 'Got it' : 'Next';
    el.hidden = false;
    mark(s.target);
    next.focus({ preventScroll: true });
  }

  return {
    el,
    start() {
      if (index >= 0 || store.get(COACH_KEY) === '1') return;
      go(0);
    },
    dispose: () => mark(null),
  };
}
