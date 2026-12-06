// Three coach marks, shown once: a small slip above the dock that points at a medallion. "Once" is a localStorage flag (memory when the
// webview refuses storage); Devvit clears it on an app update, so a player may meet the marks again after one.
// A mark goes the moment the player does what it asks (`observe`): the lens switched on or a part pulled, a Run pressed, the time sent. A player who
// already knows the game never has to tap through them.

import type { RaceState } from '../game/race';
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
  { target: 'run', title: 'Test it', text: 'Tap a part in the tray, then its socket. Tap the key to wind it, then press Run to see whether it runs true.' },
  { target: 'finish', title: 'Send it in', text: 'When it runs true, Finish sends your time to the board. The Helper is there if you are stuck.' },
];

export interface Coach {
  el: HTMLElement;
  /** Starts the marks if they have not been seen. Safe to call more than once. */
  start(): void;
  /** Moves the marks on to the first one the player has not yet done, or ends them: call with every state the race publishes. */
  observe(s: RaceState): void;
  dispose(): void;
}

/** Whether the player has done what each mark asks: the lens was on (or they went straight to the parts), a Run was pressed, the time was sent. */
const done = (s: RaceState, lensSeen: boolean): readonly boolean[] => {
  const touched = s.phase === 'fixing' || s.phase === 'running' || s.phase === 'runsTrue' || s.phase === 'finished';
  const ran = s.phase === 'running' || s.phase === 'runsTrue' || s.phase === 'finished' || s.status !== null;
  return [lensSeen || touched, ran, s.phase === 'finished'];
};

/** `onToggle` is called when a mark goes up or the marks end. */
export function createCoach(skins: Skins, controls: Record<ControlId, HTMLElement>, onToggle: () => void = () => undefined): Coach {
  let index = -1;
  let lensSeen = false;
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
    onToggle();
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
    onToggle();
  }

  return {
    el,
    start() {
      if (index >= 0 || store.get(COACH_KEY) === '1') return;
      go(0);
    },
    observe(s) {
      if (s.xray) lensSeen = true;
      if (index < 0 || index >= COACH_STEPS.length) return;
      const finished = done(s, lensSeen);
      if (!finished[index]) return;
      const next = finished.findIndex((d, i) => i > index && !d);
      if (next < 0) finish();
      else go(next);
    },
    dispose: () => mark(null),
  };
}
