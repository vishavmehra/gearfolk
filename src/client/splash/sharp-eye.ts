// Sharp Eye on the inline card: a small tab in the machine's window ("Make a guess") that opens a tap-only chooser over the card. Four painted part chips, one
// tap to pick and one to lock in; after that the tab shows the locked guess, and the reveal once the player has finished a ranked run (or the day has closed).
// The answer never reaches this file before then: the server sends it only in `reveal`. A failed request just leaves the tab as it was; the Start tap is untouched.

import './sharp-eye.css';
import { cornerOf } from './corner';
import type { SharpEyeOption, SharpEyeResponse } from '../../shared/sharp-eye';
import { paintPaper } from '../ui/paint-dom';
import { socketLabel } from '../ui/format';
import { chipView, chooserNote, partName } from '../ui/sharp-eye';
import { EYE_GLYPH, glyphFor } from './sharp-eye-glyphs';

/** How long a refresh waits after the last one: the live poll ticks every 20 s, a visible tab or a finish message can arrive together. */
const REFRESH_GAP_MS = 4_000;

export interface SharpEyeDeps {
  /** The window on the machine: the tab sits in its corner. */
  stage: HTMLElement;
  /** Where the chooser goes (the page body, since it covers the whole card). */
  host?: HTMLElement;
  load?: () => Promise<SharpEyeResponse>;
  send?: (pick: string) => Promise<SharpEyeResponse>;
}

export interface SharpEye {
  /** Reads the state and shows the tab. `symptom` is the day's symptom line, shown above the chips. */
  start(symptom: string): Promise<void>;
  /** A cheap refresh for a player who has guessed and is waiting for the answer: asks again, at most every few seconds. */
  nudge(): void;
}

/** A failed request carries its HTTP status so a 409 (already guessed, run started) can be answered with a fresh state. */
class HttpError extends Error {
  constructor(readonly status: number) {
    super(`sharp-eye: ${status}`);
  }
}

async function request(init?: { pick: string }): Promise<SharpEyeResponse> {
  const res = await fetch('/api/sharp-eye', {
    method: init ? 'POST' : 'GET',
    headers: init ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
    body: init ? JSON.stringify(init) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new HttpError(res.status);
  return (await res.json()) as SharpEyeResponse;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}

export function mountSharpEye(deps: SharpEyeDeps): SharpEye {
  const load = deps.load ?? (() => request());
  const send = deps.send ?? ((pick: string) => request({ pick }));
  const host = deps.host ?? document.body;

  // ---- the tab in the machine's window
  const tab = el('button', 'sharp-tab');
  tab.type = 'button';
  tab.hidden = true;
  tab.setAttribute('aria-haspopup', 'dialog');
  const eye = el('span', 'sharp-eye');
  eye.innerHTML = EYE_GLYPH;
  const line1 = el('b', 'sharp-l1');
  const line2 = el('span', 'sharp-l2');
  tab.append(eye, el('span', 'sharp-lines'));
  tab.lastElementChild?.append(line1, line2);
  cornerOf(deps.stage).append(tab);

  // ---- the chooser over the card
  const overlay = el('section', 'sharp');
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'sharp-title');
  const card = el('div', 'sharp-card paper');
  const title = el('h2', 'sharp-title', 'Sharp Eye');
  title.id = 'sharp-title';
  const close = el('button', 'sharp-x', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  const question = el('p', 'sharp-q');
  const chips = el('ul', 'sharp-chips');
  const note = el('p', 'sharp-note');
  note.setAttribute('aria-live', 'polite');
  const go = el('button', 'sharp-go plaque', 'Lock in my guess');
  go.type = 'button';
  card.append(el('header', 'sharp-head'), question, chips, el('div', 'sharp-foot'));
  card.firstElementChild?.append(title, close);
  card.lastElementChild?.append(note, go);
  overlay.append(card);
  host.append(overlay);

  let state: SharpEyeResponse | null = null;
  let symptom = '';
  let pick: string | null = null;
  let busy = false;
  let error = '';
  let lastRefresh = 0;

  const repaint = (): void => paintPaper(card, { rule: false });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => requestAnimationFrame(repaint)).observe(card);

  function drawTab(): void {
    const view = chipView(state);
    tab.hidden = view === null;
    deps.stage.classList.toggle('has-sharp', view !== null);
    if (!view) return;
    tab.className = `sharp-tab sharp-tab--${view.tone}`;
    line1.textContent = view.line1;
    line2.textContent = view.line2;
    tab.setAttribute('aria-label', view.spoken);
  }

  function chip(option: SharpEyeOption, s: SharpEyeResponse): HTMLLIElement {
    const li = document.createElement('li');
    const b = el('button', 'sharp-chip');
    b.type = 'button';
    const open = s.status === 'open';
    const shown = open ? pick : (s.guess ?? null);
    const isAnswer = s.status === 'revealed' && s.reveal?.answer === option.id;
    b.classList.toggle('is-pick', shown === option.id);
    b.classList.toggle('is-answer', isAnswer);
    b.classList.toggle('is-dim', !open && shown !== option.id && !isAnswer);
    b.setAttribute('aria-pressed', String(shown === option.id));
    b.setAttribute('aria-disabled', String(!open || busy));
    const glyph = el('span', 'sharp-glyph');
    glyph.innerHTML = glyphFor(option.family);
    b.append(glyph, el('span', 'sharp-name', socketLabel(option.id)));
    if (isAnswer) b.append(el('em', 'sharp-tag', 'Faulty'));
    b.addEventListener('click', () => {
      if (!open || busy) return;
      pick = option.id;
      error = '';
      drawChooser();
    });
    li.append(b);
    return li;
  }

  function drawChooser(): void {
    const s = state;
    if (!s || s.status === 'off') return;
    const open = s.status === 'open';
    question.textContent = open ? `${symptom} Which part is at fault?` : symptom;
    chips.replaceChildren(...(s.options ?? []).map((o) => chip(o, s)));
    go.hidden = !open;
    go.setAttribute('aria-disabled', String(pick === null || busy));
    go.textContent = busy ? 'Locking in…' : 'Lock in my guess';
    note.textContent = error || (open ? (pick ? `The ${partName(pick)}: one guess, and it locks.` : 'Tap a part. One guess a day.') : chooserNote(s));
    note.classList.toggle('is-error', error !== '');
  }

  function apply(next: SharpEyeResponse): void {
    state = next;
    if (next.status !== 'open') pick = null;
    drawTab();
    if (!overlay.hidden) drawChooser();
  }

  function openChooser(): void {
    if (!state || state.status === 'off') return;
    error = '';
    drawChooser();
    overlay.hidden = false;
    requestAnimationFrame(repaint);
    (overlay.querySelector<HTMLElement>('.is-pick, .sharp-chip') ?? close).focus();
  }

  function closeChooser(): void {
    overlay.hidden = true;
    tab.focus();
  }

  tab.addEventListener('click', openChooser);
  close.addEventListener('click', closeChooser);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeChooser();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeChooser();
  });
  go.addEventListener('click', () => {
    if (!pick || busy || state?.status !== 'open') return;
    busy = true;
    error = '';
    drawChooser();
    send(pick).then(
      (next) => {
        busy = false;
        apply(next);
      },
      (err: unknown) => {
        busy = false;
        // 409: the guess is already in or the run has started: whatever the server says now is the truth. Anything else: say so and let the player tap again.
        if (err instanceof HttpError && err.status === 409) void refresh(true);
        else {
          error = 'That did not go through. Tap Lock in to try again.';
          drawChooser();
        }
      }
    );
  });

  async function refresh(force = false): Promise<void> {
    if (!force && Date.now() - lastRefresh < REFRESH_GAP_MS) return;
    lastRefresh = Date.now();
    try {
      apply(await load());
    } catch (err) {
      console.warn('sharp eye unavailable', err); // the card simply carries on without it
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state?.status === 'locked') void refresh();
  });

  return {
    async start(line) {
      symptom = line;
      await refresh(true);
    },
    nudge() {
      if (state?.status === 'locked' && state.guess) void refresh();
    },
  };
}
