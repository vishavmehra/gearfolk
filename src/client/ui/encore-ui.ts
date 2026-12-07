// The "Encore done" card: the Encore time with its penalties, where it stands on the Encore board (a ranked attempt), and three ways on. It has no medal and no seal:
// an Encore is a time, and the day's own score card is untouched underneath. It shows when the Encore ends and stays until the player leaves it.

import { ENCORE_HELPER_MS, ENCORE_WRONG_RUN_MS } from '../../shared/race/encore';
import type { InitResponse } from '../../shared/api';
import type { EncoreHandle, EncoreResult } from '../game/encore';
import { createNewBadge } from './cabinet';
import { button, h, PAPER_INSET, type Skins } from './dom';
import { formatTime, MACHINE_TITLES } from './format';
import type { Tab } from './pane';

export interface EncoreCard {
  el: HTMLElement;
  dispose(): void;
}

/** A line of the table: the label, the dots, the figure. */
const row = (id: string, label: string, figure: string): HTMLElement => h('li', `gf-row gf-row--${id}`, h('span', 'gf-row-label', label), h('i', 'gf-dots'), h('span', 'gf-row-pts', figure));

/** Where the attempt stands, in words. */
export function standingWords(r: EncoreResult): string {
  if (!r.ranked) return 'A practice Encore: not on the board.';
  const place = r.rank !== undefined ? `Number ${r.rank} on today's Encore board.` : "On today's Encore board.";
  if (r.improved === false && r.best !== undefined) return `${place} Your best today is ${formatTime(r.best)}; this one did not beat it.`;
  return r.improved ? `${place} A new best.` : place;
}

/** The rows of penalties: only what happened. */
export function penaltyRows(r: EncoreResult): HTMLElement[] {
  const rows: HTMLElement[] = [];
  const clock = r.ms - r.wrongRuns * ENCORE_WRONG_RUN_MS - r.helpers * ENCORE_HELPER_MS;
  rows.push(row('clock', 'Three repairs, one clock', formatTime(clock)));
  if (r.wrongRuns > 0) rows.push(row('wrong', `Wrong Runs (${r.wrongRuns})`, `+${formatTime(r.wrongRuns * ENCORE_WRONG_RUN_MS)}`));
  if (r.helpers > 0) rows.push(row('helper', `Helper calls (${r.helpers})`, `+${formatTime(r.helpers * ENCORE_HELPER_MS)}`));
  if (r.wrongRuns === 0 && r.helpers === 0) rows.push(row('clean', 'No wrong Runs, no Helper calls', '+0:00'));
  return rows;
}

export function createEncoreCard(skins: Skins, init: InitResponse, encore: EncoreHandle, open: (tab: Tab) => void): EncoreCard {
  const time = h('strong', '', '');
  const timeLine = h('p', 'gf-time gf-encore-time', h('span', '', 'Your Encore time'), time);
  const rows = h('ul', 'gf-rows');
  const standing = h('p', 'gf-standing slip', '');
  const notice = h('p', 'gf-note', '');

  const newBadge = createNewBadge({ open }); // the Encore's own cabinet badge, when this attempt earned it
  const boardBtn = button('gf-primary', 'Encore board', () => open('board'));
  skins.plaque(boardBtn);
  const again = button('gf-ghost', 'Encore again', () => encore.start());
  const back = button('gf-ghost', 'Back to results', () => encore.close());

  const body = h(
    'div',
    'gf-content',
    h('p', 'gf-eyebrow', `Encore, ${MACHINE_TITLES[init.challenge.machine] ?? 'the machine'}`),
    h('h2', 'gf-title', 'Encore done'),
    timeLine,
    rows,
    standing,
    newBadge.el,
    notice,
    boardBtn,
    again,
    back
  );
  const card = h('section', 'gf-card gf-encore-card', body);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', 'Encore done');
  card.tabIndex = -1;
  skins.paper(card, PAPER_INSET);
  const el = h('div', 'gf-overlay gf-overlay--center gf-encore-overlay', card);
  el.hidden = true;

  const off = encore.onState((s) => {
    const r = s.result;
    const show = s.mode === 'done' && r !== undefined;
    const wasHidden = el.hidden;
    el.hidden = !show;
    if (!show || !r) return;
    time.textContent = formatTime(r.ms);
    rows.replaceChildren(...penaltyRows(r));
    standing.textContent = standingWords(r);
    standing.classList.toggle('slip--good', r.ranked);
    newBadge.show(r.newBadges ?? []);
    notice.textContent = s.notice ?? '';
    notice.hidden = notice.textContent === '';
    again.hidden = encore.offer() === null;
    if (wasHidden) card.focus({ preventScroll: true });
  });

  return { el, dispose: off };
}
