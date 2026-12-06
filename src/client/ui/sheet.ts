// The results sheet: a Score tab (points, standing, Share, Practice again) and a Board tab (today's honour roll), with the flair
// opt-in underneath both. A bottom sheet on a phone, a centred card on a desktop. The server decides what counts: this only shows it.

import type { BoardRow, InitResponse, Live, ScoreCard } from '../../shared/api';
import { flairText as flairLine } from '../../shared/flair';
import type { RaceController, RaceState } from '../game/race';
import { api, ApiError } from './api';
import { button, h, PAPER_INSET, setEnabled, type Skins } from './dom';
import { boardView, formatTime, liveLine, MACHINE_TITLES, pointsRows, standingLine } from './format';
import { shareView } from './share';
import { store } from './storage';

export type Tab = 'score' | 'board';

export interface Sheet {
  el: HTMLElement;
  open(tab: Tab): void;
  close(): void;
  isOpen(): boolean;
  /** Feeds the sheet the race state (the score card arrives with `finished`). */
  setState(s: RaceState): void;
  /** Replaces the board and the live line (a realtime message or a poll). */
  pushBoard(rows: BoardRow[], live: Live): void;
  dispose(): void;
}

const POLL_MS = 20_000;
const GUILD_NAMES = { brass: 'Brass guild', walnut: 'Walnut guild', teal: 'Teal guild', lamplight: 'Lamplight guild' } as const;

export function createSheet(skins: Skins, ctrl: RaceController, init: InitResponse, onClosed: () => void): Sheet {
  const me = init.user;
  const sharedKey = `gearfolk:shared:${init.postDay}:${me?.name ?? ''}`;
  let tab: Tab = 'board';
  let board = init.board;
  let live = init.live;
  let meRow: BoardRow | undefined; // the viewer's own row as the server last answered it: it shows when they are below the rows on screen
  let card: ScoreCard | undefined;
  let shared = me !== null && store.get(sharedKey) === '1';
  let sending = false;
  let shareError: string | null = null;
  let flairOn = me?.flairOn ?? false;
  let flairText = '';
  let flairBusy = false;
  let flairNote = '';
  let boardNote = '';
  let poll: number | undefined;
  let opener: Element | null = null;

  // ---- frame: title, close, tabs
  const eyebrow = h('p', 'gf-eyebrow', '');
  const title = h('h2', 'gf-title', '');
  title.id = 'gf-sheet-title';
  const seal = h('span', 'gf-seal');
  seal.setAttribute('role', 'img');
  seal.hidden = true;
  const repaintSeal = skins.seal(seal, () => ({ label: 'Rank', figure: card?.rank ?? 0 }));
  const closeBtn = button('gf-close', '×', () => sheet.close());
  closeBtn.setAttribute('aria-label', 'Close');
  const tabScore = button('gf-tab', 'Score', () => sheet.open('score'));
  const tabBoard = button('gf-tab', 'Board', () => sheet.open('board'));
  for (const t of [tabScore, tabBoard]) t.setAttribute('role', 'tab');
  const tabs = h('div', 'gf-tabs', tabScore, tabBoard);
  tabs.setAttribute('role', 'tablist');

  // ---- score pane
  const standing = h('p', 'gf-standing slip', '');
  const timeLine = h('p', 'gf-time', '');
  const rowsList = h('ul', 'gf-rows');
  const total = h('p', 'gf-total');
  const shareBtn = button('gf-primary', '', () => void share());
  skins.plaque(shareBtn);
  const shareNote = h('p', 'gf-note', '');
  const again = button('gf-ghost', 'Practice again', () => {
    ctrl.practiceAgain();
    sheet.close();
  });
  const scorePane = h('div', 'gf-pane', standing, timeLine, rowsList, total, h('div', 'gf-share-block', shareBtn, shareNote), again);

  // ---- board pane
  const liveEl = h('p', 'gf-live', '');
  const list = h('ol', 'gf-board');
  const noteEl = h('p', 'gf-note', '');
  const boardPane = h('div', 'gf-pane', liveEl, list, noteEl);

  // ---- flair opt-in
  const flairBtn = h('button', 'gf-switch');
  flairBtn.type = 'button';
  flairBtn.setAttribute('role', 'switch');
  flairBtn.setAttribute('aria-labelledby', 'gf-flair-label');
  flairBtn.append(h('span', 'gf-switch-knob'));
  flairBtn.addEventListener('click', () => void toggleFlair());
  const flairPreviewEl = h('p', 'gf-flair-preview', '');
  const flairNoteEl = h('p', 'gf-note', '');
  const flair = h(
    'div',
    'gf-flair',
    h('div', 'gf-flair-row', h('span', 'gf-flair-label', 'Show my score as my flair'), flairBtn),
    flairPreviewEl,
    flairNoteEl
  );
  flair.querySelector('.gf-flair-label')?.setAttribute('id', 'gf-flair-label');
  flair.hidden = me === null;

  const body = h('div', 'gf-content', h('div', 'gf-head', h('div', 'gf-head-text', eyebrow, title), seal, closeBtn), tabs, scorePane, boardPane, flair);
  const panel = h('section', 'gf-card gf-sheet', body);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'gf-sheet-title');
  panel.tabIndex = -1;
  skins.paper(panel, PAPER_INSET);
  const scrim = h('div', 'gf-scrim');
  scrim.addEventListener('click', () => sheet.close());
  const el = h('div', 'gf-overlay gf-overlay--sheet', scrim, panel);
  el.hidden = true;
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') sheet.close();
  });

  // ---- drawing
  function myRow(): BoardRow | undefined {
    if (!me) return undefined;
    if (meRow) return meRow;
    if (!card?.ranked || card.rank === undefined) return undefined;
    return { rank: card.rank, name: me.name, total: card.total, ms: card.ms };
  }

  function drawScore(): void {
    if (!card) return;
    const { rows, total: sum } = pointsRows(card);
    standing.textContent = standingLine(card);
    standing.classList.toggle('slip--good', card.ranked);
    timeLine.textContent = '';
    timeLine.append(h('span', '', 'Your time'), h('strong', '', formatTime(card.ms)));
    rowsList.replaceChildren(
      ...rows.map((r) =>
        h(
          'li',
          '',
          h('span', 'gf-row-label', r.label),
          h('i', 'gf-dots'),
          h('span', 'gf-row-pts', String(r.points), r.max ? h('small', '', ` of ${r.max}`) : '')
        )
      )
    );
    total.replaceChildren(h('span', '', 'Total'), h('strong', '', String(sum)));
  }

  function drawShare(): void {
    const v = shareView({ name: me?.name ?? null, practice: !card || card.practice || !card.ranked, shared, sending, error: shareError });
    shareBtn.textContent = v.label;
    setEnabled(shareBtn, !v.disabled);
    shareNote.textContent = v.note;
    shareNote.classList.toggle('gf-note--error', v.isError);
  }

  function drawBoard(): void {
    const mine = me ? { name: me.name, row: myRow() } : null;
    const view = boardView(board, mine);
    const li = (r: BoardRow, you: boolean): HTMLElement => {
      const item = h(
        'li',
        you ? 'is-you' : '',
        h('span', 'gf-rank', String(r.rank)),
        h('span', 'gf-name', `u/${r.name}`, you ? h('em', '', ' you') : ''),
        h('span', 'gf-ms', formatTime(r.ms)),
        h('span', 'gf-pts', String(r.total))
      );
      if (r.guild) {
        const pip = h('i', `gf-pip gf-pip--${r.guild}`);
        pip.setAttribute('role', 'img');
        pip.setAttribute('aria-label', GUILD_NAMES[r.guild]);
        item.querySelector('.gf-name')?.prepend(pip);
      }
      return item;
    };
    liveEl.textContent = liveLine(live);
    list.replaceChildren(
      ...(view.rows.length === 0 ? [h('li', 'gf-empty', "No times on today's board yet.")] : view.rows.map((r, i) => li(r, i === view.youIndex))),
      ...(view.extra ? [h('li', 'gf-gap', '…'), li(view.extra, true)] : [])
    );
    noteEl.textContent =
      boardNote ||
      (me === null
        ? 'Log in to Reddit to get on the board.'
        : card?.practice
          ? 'Practice runs are not ranked, so they are not on the board.'
          : !card && !me.rankedDone
            ? 'Finish a ranked run to get on the board.'
            : '');
    noteEl.hidden = noteEl.textContent === '';
  }

  function drawFlair(): void {
    flairBtn.setAttribute('aria-checked', String(flairOn));
    flairBtn.disabled = flairBusy;
    // The same words the server writes (`flairText`): a streak the finish has just lengthened counts at once.
    const text = flairText || flairLine((me?.streak ?? 0) + (card?.ranked && !me?.rankedDone ? 1 : 0));
    flairPreviewEl.textContent = `${flairOn ? 'Showing' : 'Would show'}: ${text}`;
    flairNoteEl.textContent = flairNote || 'Replaces your own flair in this subreddit. Turn off any time.';
    flairNoteEl.classList.toggle('gf-note--error', flairNote !== '');
  }

  function draw(): void {
    const hasCard = card !== undefined;
    tabs.hidden = !hasCard;
    scorePane.hidden = tab !== 'score' || !hasCard;
    boardPane.hidden = tab !== 'board';
    tabScore.setAttribute('aria-selected', String(tab === 'score'));
    tabBoard.setAttribute('aria-selected', String(tab === 'board'));
    eyebrow.textContent = `Repair no. ${init.challenge.seasonDay}, ${MACHINE_TITLES[init.challenge.machine]}`;
    title.textContent = tab === 'score' ? 'Repaired' : 'The honour roll';
    const sealed = tab === 'score' && !!card?.ranked && card.rank !== undefined;
    seal.hidden = !sealed;
    if (sealed) {
      seal.setAttribute('aria-label', `Rank ${card?.rank} on today's board`);
      repaintSeal();
    }
    drawScore();
    drawShare();
    drawBoard();
    drawFlair();
  }

  // ---- actions
  async function share(): Promise<void> {
    if (sending || shared) return;
    sending = true;
    shareError = null;
    drawShare();
    try {
      await api('POST /api/share');
      shared = true;
      store.set(sharedKey, '1');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        shared = true; // the server says today's reply is already up
        store.set(sharedKey, '1');
      } else {
        shareError = e instanceof ApiError ? e.message : 'Could not post your score. Try again.';
      }
    }
    sending = false;
    drawShare();
  }

  async function toggleFlair(): Promise<void> {
    if (flairBusy || !me) return;
    const next = !flairOn;
    flairBusy = true;
    flairNote = '';
    drawFlair();
    try {
      const res = await api('POST /api/flair', { on: next });
      flairOn = res.on;
      flairText = res.preview;
    } catch (e) {
      // 503: the app cannot write flair here. Say so gently; the switch stays as it was (off, for a player who was opting in).
      flairNote =
        e instanceof ApiError
          ? e.status === 503
            ? 'Flair is not available in this community right now, so it stays off.'
            : e.message
          : 'Could not change your flair. Try again.';
    }
    flairBusy = false;
    drawFlair();
    flairBtn.focus({ preventScroll: true });
  }

  async function refreshBoard(): Promise<void> {
    try {
      const res = await api('GET /api/board', { day: init.postDay });
      if (!Array.isArray(res.board)) throw new Error('bad board');
      board = res.board;
      live = res.live;
      meRow = res.me;
      boardNote = '';
    } catch {
      boardNote = 'Could not refresh the board. Showing the last one.';
    }
    if (!el.hidden) drawBoard();
  }

  const stopPoll = (): void => {
    window.clearInterval(poll);
    poll = undefined;
  };

  const sheet: Sheet = {
    el,
    open(next) {
      if (next === 'score' && !card) next = 'board';
      if (el.hidden) opener = document.activeElement;
      tab = next;
      el.hidden = false;
      draw();
      stopPoll();
      if (next === 'board') {
        void refreshBoard();
        poll = window.setInterval(() => void refreshBoard(), POLL_MS);
      }
      panel.focus({ preventScroll: true });
    },
    close() {
      if (el.hidden) return;
      el.hidden = true;
      stopPoll();
      (opener as HTMLElement | null)?.focus?.({ preventScroll: true });
      onClosed();
    },
    isOpen: () => !el.hidden,
    setState(s) {
      if (s.card === card) return;
      card = s.card;
      if (!card && tab === 'score') tab = 'board';
      if (!el.hidden || card) draw();
    },
    pushBoard(rows, next) {
      board = rows;
      live = next;
      if (!el.hidden) drawBoard();
    },
    dispose: stopPoll,
  };
  draw();
  return sheet;
}
