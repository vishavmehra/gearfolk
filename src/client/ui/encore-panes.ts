// Encore on the results sheet: the offer on the score card ("Encore: three more faults, one clock") and the Encore board, a section of the Board tab.
// The offer only starts the Encore (`EncoreHandle`); the board is read from `GET /api/encore/board`. Neither takes text, neither blocks anything, and a day with no Encore
// (a Grand Build Sunday, a machine with too few faults) shows neither.

import '../styles/encore.css';

import type { EncoreBoardResponse, EncoreRow } from '../../shared/encore-api';
import { ENCORE_HELPER_MS, ENCORE_WRONG_RUN_MS } from '../../shared/race/encore';
import type { EncoreAware, EncoreHandle } from '../game/encore';
import { api } from './api';
import { button, h } from './dom';
import { formatTime } from './format';
import { createStateView, failure, type PaneCtx } from './pane';

export interface EncorePanes {
  /** The score card's offer. */
  offer: HTMLElement;
  /** The Encore board section of the Board tab. */
  board: HTMLElement;
  /** Re-reads what to show: call when the card arrives or the sheet opens. */
  refresh(): void;
  /** Fetches the board again (the Board tab was opened). */
  loadBoard(): void;
  dispose(): void;
}

/** The Encore handle the race controller carries, or undefined (a bench with no Encore). */
export const encoreOf = (ctx: Pick<PaneCtx, 'ctrl'>): EncoreHandle | undefined => (ctx.ctrl as EncoreAware<PaneCtx['ctrl']>).encore;

const seconds = (ms: number): string => `${Math.round(ms / 1000)} s`;

/** The rows of the Encore board: the top ten, then (when they are below it) the viewer's own row. Authored columns only: rank, the name and the time. */
export function boardRows(res: EncoreBoardResponse, myName: string | null): HTMLElement[] {
  const li = (r: EncoreRow, you: boolean): HTMLElement =>
    h('li', you ? 'is-you' : '', h('span', 'gf-rank', String(r.rank)), h('span', 'gf-name', `u/${r.name}`, you ? h('em', '', ' you') : ''), h('span', 'gf-ms', formatTime(r.ms)));
  const mine = res.me && myName !== null ? res.me : undefined;
  const youIn = mine ? res.rows.findIndex((r) => r.rank === mine.rank && r.name === mine.name) : -1;
  if (res.rows.length === 0) return [h('li', 'gf-empty', "No Encore times on today's board yet.")];
  return [...res.rows.map((r, i) => li(r, i === youIn)), ...(mine && youIn < 0 ? [h('li', 'gf-gap', '…'), li(mine, true)] : [])];
}

export function createEncorePanes(ctx: PaneCtx): EncorePanes {
  const encore = encoreOf(ctx);
  const me = ctx.init.user;
  let board: EncoreBoardResponse | null = null;
  let loading = false;

  // ---- the offer
  const go = button('gf-primary gf-encore-go', 'Encore: three more faults, one clock', () => {
    ctx.hideSheet();
    encore?.start();
  });
  ctx.skins.plaque(go);
  const blurb = h('p', 'gf-note', '');
  const best = h('p', 'gf-note gf-encore-best', '');
  const offer = h('section', 'gf-encore-offer', h('p', 'gf-eyebrow', 'Encore'), go, blurb, best);
  offer.setAttribute('aria-label', 'Encore');
  offer.hidden = true;

  // ---- the board
  const state = createStateView();
  const list = h('ol', 'gf-board gf-board--encore');
  const note = h('p', 'gf-note', '');
  const boardEl = h('section', 'gf-encore-board', h('h3', 'gf-h3', 'Encore board'), state.el, list, note);
  boardEl.hidden = true;

  function drawBoard(): void {
    if (!board) {
      list.replaceChildren();
      note.textContent = '';
      return;
    }
    list.replaceChildren(...boardRows(board, me?.name ?? null));
    note.textContent = me === null ? 'Log in to Reddit to get an Encore time on the board.' : `${board.racers} on today's Encore board. Practice Encores are not counted.`;
    note.hidden = false;
  }

  function drawOffer(): void {
    const o = encore?.offer() ?? null;
    offer.hidden = o === null;
    if (!o) return;
    blurb.textContent = `Three more faults in the same machine, mended back to back against one clock. A wrong Run adds ${seconds(ENCORE_WRONG_RUN_MS)}, a Helper call ${seconds(ENCORE_HELPER_MS)}. No medals: just a time.`;
    const mineMs = board?.me?.ms ?? encore?.snapshot().result?.best;
    best.textContent = !o.ranked ? 'A practice Encore: it will not go on the board.' : mineMs !== undefined ? `Your best Encore today: ${formatTime(mineMs)}` : '';
    best.hidden = best.textContent === '';
  }

  function refresh(): void {
    boardEl.hidden = !encore?.available();
    drawOffer();
  }

  function loadBoard(): void {
    if (!encore?.available() || loading) return;
    loading = true;
    if (!board) state.loading('Reading the Encore board…');
    void api('GET /api/encore/board', { day: ctx.init.postDay })
      .then((res) => {
        if (!Array.isArray(res.rows)) throw new Error('bad board');
        board = res;
        state.clear();
      })
      .catch((e: unknown) => {
        if (!board) state.error(failure(e, 'Could not read the Encore board.'), () => loadBoard());
      })
      .finally(() => {
        loading = false;
        drawBoard();
        drawOffer();
      });
  }

  // A finished Encore changes both the board and the best time on the offer.
  const unsubscribe = encore?.onState((s) => {
    if (s.mode === 'done') board = null;
    drawOffer();
  });

  return { offer, board: boardEl, refresh, loadBoard, dispose: () => unsubscribe?.() };
}
