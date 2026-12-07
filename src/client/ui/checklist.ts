// The repair checklist: a full-screen sheet of parchment over the bench with the day's steps in large type and the machine's parts list under them. A tap on a step
// crosses it off in ink (a second tap takes the line back); what is crossed is kept per day and machine, so a reload finds it as it was. It never touches the race:
// the clock keeps running and nothing here starts, stops or scores anything, exactly as with the Letter. Opened by the HUD's Checklist plaque and by a tap on the
// scroll on the 3D bench.

import '../styles/checklist.css';

import type { Challenge } from '../../shared/api';
import type { ChecklistFace } from '../world/ui/paint';
import { checklistFor, readCrossed, writeCrossed, type ChecklistPlan, type Keeping } from './checklist-steps';
import { button, h, PAPER_INSET, type Skins } from './dom';
import { store } from './storage';

export interface Checklist {
  el: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** The steps as the bench's scroll shows them, with what is crossed off. */
  view(): ChecklistFace;
  /** Told after every cross or uncross, and after a reset. Returns the way to stop. */
  onChange(cb: () => void): () => void;
  /** Takes every line back (a new go at the same machine starts clean). */
  reset(): void;
  /** The race clock as the HUD shows it: the sheet covers the HUD, so it carries its own small copy. */
  setClock(text: string): void;
  dispose(): void;
}

/** What the bench's scroll says a tap does. */
export const SCROLL_CUE = 'Tap to open';

const FOCUSABLE = 'button:not([hidden]):not([disabled])';

/** `onClosed` runs after the sheet closes (the page repaints its HUD). `keeping` is where the crossed steps are kept (the page's own store). */
export function createChecklist(skins: Skins, challenge: Challenge, onClosed: () => void = () => undefined, keeping: Keeping = store): Checklist {
  const plan: ChecklistPlan = checklistFor(challenge);
  const crossed = readCrossed(plan, keeping);
  const listeners = new Set<() => void>();
  let opener: Element | null = null;

  // ---- head
  const eyebrow = h('p', 'gf-eyebrow', plan.eyebrow);
  const title = h('h2', 'gf-title gf-ck-heading', plan.heading);
  title.id = 'gf-ck-title';
  const closeBtn = button('gf-close', '×', () => card.close());
  closeBtn.setAttribute('aria-label', 'Close the checklist');
  const clock = h('span', 'gf-ck-clock', '0:00');
  clock.setAttribute('aria-hidden', 'true');
  const head = h('header', 'gf-head gf-ck-head', h('div', 'gf-head-text', eyebrow, title), closeBtn);

  // ---- the count: a brass seal, the words, a bar
  const seal = h('span', 'gf-seal gf-ck-seal');
  seal.setAttribute('role', 'img');
  seal.setAttribute('aria-label', 'Steps crossed off');
  const repaintSeal = skins.seal(seal, () => ({ label: 'Done', figure: crossed.size }));
  const countText = h('strong', 'gf-ck-count-text', '');
  const countBar = h('i', 'gf-ck-bar-fill');
  const countRow = h('div', 'gf-ck-count', seal, h('div', 'gf-ck-count-body', countText, h('span', 'gf-ck-bar', countBar), h('span', 'gf-ck-clock-line', 'On the clock ', clock)));
  countText.setAttribute('aria-live', 'polite');

  // ---- the job and the steps
  const job = h('p', 'gf-symptom gf-ck-job', h('strong', '', plan.jobLabel), plan.job);
  const steps = new Map<string, { row: HTMLButtonElement }>();
  const list = h('ol', 'gf-ck-steps');
  plan.steps.forEach((step, i) => {
    const disc = h('span', 'gf-ck-disc', String(i + 1));
    disc.setAttribute('aria-hidden', 'true');
    const row = h(
      'button',
      'gf-ck-step',
      disc,
      h('span', 'gf-ck-text', h('span', 'gf-ck-title', h('span', 'gf-ck-ink', step.title)), h('span', 'gf-ck-hint', step.hint)),
    );
    row.type = 'button';
    row.setAttribute('role', 'checkbox');
    row.addEventListener('click', () => toggle(step.id));
    steps.set(step.id, { row });
    list.append(h('li', 'gf-ck-li', row));
  });

  // ---- the parts
  const partsHead = h('h3', 'gf-ck-h', plan.partsHeading);
  const partsNote = plan.partsNote ? h('p', 'gf-note gf-note--left', plan.partsNote) : null;
  const parts = h('ul', 'gf-ck-parts', ...plan.parts.map((p, i) => h('li', 'gf-ck-part', h('span', 'gf-ck-pn', String(i + 1)), h('span', 'gf-ck-pl', p.label))));
  const side = h('section', 'gf-ck-side', partsHead, partsNote, parts);
  side.setAttribute('aria-label', plan.partsHeading);
  const summary = h('section', 'gf-ck-summary', countRow, job);
  summary.setAttribute('aria-label', 'Progress');
  const main = h('section', 'gf-ck-main', h('h3', 'gf-ck-h', 'Steps'), list);
  main.setAttribute('aria-label', 'Steps');

  const back = button('gf-primary gf-ck-back', 'Back to the bench', () => card.close());
  skins.plaque(back);
  const body = h('div', 'gf-ck-body', summary, main, side);
  const sheet = h('section', 'gf-ck-sheet', head, body, h('footer', 'gf-ck-foot', back));
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'gf-ck-title');
  sheet.tabIndex = -1;
  skins.paper(sheet, PAPER_INSET);

  const el = h('div', 'gf-overlay gf-ck', sheet);
  el.hidden = true;
  el.addEventListener('click', (e) => {
    if (e.target === el) card.close(); // a tap on the dark margin beside the sheet
  });

  // ---- state
  function paint(): void {
    for (const step of plan.steps) {
      const on = crossed.has(step.id);
      const row = steps.get(step.id)?.row;
      if (!row) continue;
      row.classList.toggle('is-done', on);
      row.setAttribute('aria-checked', String(on));
    }
    countText.textContent = `${crossed.size} of ${plan.steps.length} done`;
    countBar.style.width = `${Math.round((100 * crossed.size) / Math.max(1, plan.steps.length))}%`;
    repaintSeal();
  }

  function changed(): void {
    writeCrossed(plan, crossed, keeping);
    paint();
    listeners.forEach((cb) => cb());
  }

  function toggle(id: string): void {
    if (crossed.has(id)) crossed.delete(id);
    else crossed.add(id);
    changed();
  }

  // ---- keys: Escape closes, Tab stays inside the sheet
  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      card.close();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (stops.length === 0) return;
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at < 0 || at === stops.length - 1 ? 0 : at + 1;
    e.preventDefault();
    stops[next].focus({ preventScroll: true });
  }

  const card: Checklist = {
    el,
    open() {
      if (!el.hidden) return;
      opener = document.activeElement;
      el.hidden = false;
      body.scrollTop = 0;
      sheet.focus({ preventScroll: true });
      document.addEventListener('keydown', onKey, true);
    },
    close() {
      if (el.hidden) return;
      el.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      const returnTo = opener;
      opener = null;
      if (returnTo instanceof HTMLElement && returnTo.isConnected && returnTo !== document.body) returnTo.focus({ preventScroll: true });
      onClosed();
    },
    isOpen: () => !el.hidden,
    view: () => ({ heading: plan.heading, rows: plan.steps.map((s) => ({ label: s.short, done: crossed.has(s.id) })), cue: SCROLL_CUE }),
    onChange(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    reset() {
      if (crossed.size === 0) return;
      crossed.clear();
      changed();
    },
    setClock(text) {
      if (clock.textContent !== text) clock.textContent = text;
    },
    dispose() {
      document.removeEventListener('keydown', onKey, true);
      listeners.clear();
    },
  };

  paint();
  return card;
}
