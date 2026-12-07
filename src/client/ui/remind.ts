// The reminder toggle on the score card (P2): "Remind me when tomorrow's race is up". It asks the server to opt the player in to Reddit's push notifications;
// when Reddit refuses (the notifications beta is closed to the app) the server says so and the toggle disappears. Never required, no text to type.

import type { UserState } from '../../shared/api';
import '../styles/remind.css';
import { api, ApiError } from './api';
import { button, h, setEnabled } from './dom';

const OFF_LABEL = "Remind me when tomorrow's race is up";
const ON_LABEL = 'Reminders on (tap to stop)';

const BELL =
  '<svg viewBox="0 0 24 24" width="20" height="20" focusable="false" aria-hidden="true"><path fill="currentColor" d="M12 2a1.5 1.5 0 0 1 1.5 1.5v.7A6 6 0 0 1 18 10v4.2l1.7 2.6a1 1 0 0 1-.8 1.5H5.1a1 1 0 0 1-.8-1.5L6 14.2V10a6 6 0 0 1 4.5-5.8v-.7A1.5 1.5 0 0 1 12 2zm-2.4 17.5h4.8a2.4 2.4 0 0 1-4.8 0z"/></svg>';

/** The toggle and the line under it. Hidden for a logged-out viewer and when Reddit has refused reminders. */
export function createRemind(me: UserState | null): HTMLElement {
  let on = me?.remind === true;
  let busy = false;
  const bell = h('span', 'gf-bell');
  bell.innerHTML = BELL;
  const label = h('span', 'gf-remind-label');
  const toggle = button('gf-remind', '', () => void flip());
  toggle.append(bell, label);
  const note = h('p', 'gf-note', '');
  note.setAttribute('role', 'status');
  note.hidden = true;
  const el = h('div', 'gf-remind-block', toggle, note);
  el.hidden = me === null || me.remindUnavailable === true;

  function draw(): void {
    toggle.setAttribute('aria-pressed', String(on));
    label.textContent = on ? ON_LABEL : OFF_LABEL;
    setEnabled(toggle, !busy);
    note.hidden = note.textContent === '';
  }

  async function flip(): Promise<void> {
    if (busy) return;
    busy = true;
    note.textContent = '';
    draw();
    try {
      const res = await api('POST /api/remind', { on: !on });
      if (res.available) on = res.on ?? !on;
      else el.hidden = true; // Reddit will not send reminders for this app: stop offering them
    } catch (e) {
      note.textContent = e instanceof ApiError && e.status === 0 ? e.message : 'Could not change the reminder. Try again.';
    }
    busy = false;
    draw();
  }

  draw();
  return el;
}
