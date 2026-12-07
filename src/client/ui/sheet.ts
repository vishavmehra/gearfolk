// The results sheet: Score (points, standing, what to do next, Share, Practice again), Board (today's honour roll), Guilds and Season tabs, with the flair
// opt-in underneath, and two pages behind tiles (the ribbons gallery, Saboteur Saturday). A bottom sheet on a phone, a centred card on a desktop.
// The server decides what counts: this only shows it.

import type { BoardRow, InitResponse, Live, ScoreCard } from '../../shared/api';
import { parFor } from '../../shared/race';
import { flairText as flairLine } from '../../shared/flair';
import { woundLine } from '../../shared/great-clock';
import { GUILD_LABELS } from '../../shared/lists';
import { workshopOf } from '../../shared/race';
import type { RaceController, RaceState } from '../game/race';
import { api, ApiError } from './api';
import { button, h, PAPER_INSET, setEnabled, type Skins } from './dom';
import { boardView, fixClassLine, formatTime, liveLine, MACHINE_TITLES, originalityNote, pointsRows, standingLine, styleHint } from './format';
import { createNewBadge } from './cabinet';
import { createEncorePanes } from './encore-panes';
import { createGuildKit } from './guild';
import { boardMedal, createMedalStrip } from './medal-ui';
import { createTip, type Pane, type PaneCtx, type Session, type Tab } from './pane';
import { createRemind } from './remind';
import { prefs as sharedPrefs, type PrefsStore } from './prefs';
import { createRibbonsPane } from './ribbons';
import { createSaboteurPane } from './saboteur';
import { createSettings } from './settings';
import { sharpEyeLine } from './sharp-eye';
import { shareView } from './share';
import { createStatsPane } from './stats';
import { store } from './storage';
import { createTiles } from './tiles';
import { neighbourLine } from './townsfolk';

export type { Tab };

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

/** The tabs on the strip, in order. Score joins them once a run has finished. */
const STRIP: readonly Exclude<Tab, 'ribbons' | 'saboteur'>[] = ['score', 'board', 'guild', 'stats'];
const TAB_WORDS: Readonly<Record<Tab, string>> = { score: 'Score', board: 'Board', guild: 'Guilds', stats: 'Season', ribbons: 'Ribbons', saboteur: 'Saboteur' };
const TITLES: Readonly<Record<Tab, string>> = {
  score: 'Repaired',
  board: 'The honour roll',
  guild: 'The guilds',
  stats: 'Your season',
  ribbons: 'Ribbons',
  saboteur: 'Saboteur Saturday',
};

export function createSheet(skins: Skins, ctrl: RaceController, init: InitResponse, session: Session, onClosed: () => void, prefs: PrefsStore = sharedPrefs): Sheet {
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

  // ---- what the panes are given
  const pctx: PaneCtx = {
    init,
    ctrl,
    skins,
    session,
    card: () => card,
    hideSheet: () => sheet.close(),
    open: (next) => sheet.open(next),
  };
  const guilds = createGuildKit(pctx, (next) => sheet.open(next));
  const encorePanes = createEncorePanes(pctx); // the Encore offer (Score) and the Encore board (Board)
  const panes: Partial<Record<Tab, Pane>> = {
    guild: guilds.pane,
    stats: createStatsPane(pctx),
    ribbons: createRibbonsPane(pctx),
    saboteur: createSaboteurPane(pctx),
  };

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
  const backBtn = button('gf-back', '‹ Back', () => sheet.open(card ? 'score' : 'board'));
  backBtn.hidden = true;
  const tabBtns = Object.fromEntries(STRIP.map((t) => [t, button('gf-tab', TAB_WORDS[t], () => sheet.open(t))])) as Record<(typeof STRIP)[number], HTMLButtonElement>;
  for (const b of Object.values(tabBtns)) b.setAttribute('role', 'tab');
  const tabs = h('div', 'gf-tabs', ...Object.values(tabBtns));
  tabs.setAttribute('role', 'tablist');
  const credit = h('p', 'gf-credit', init.isSaboteurDay && init.saboteurCredit ? `Saboteur Saturday: this fault was designed by u/${init.saboteurCredit}.` : '');
  credit.hidden = credit.textContent === '';

  // ---- score pane
  const standing = h('p', 'gf-standing slip', '');
  const medalStrip = createMedalStrip();
  const boardPar = parFor(init.challenge); // the board is the post's day's: its times earn a medal against that day's par
  const clockLine = h('p', 'gf-note gf-greatclock', ''); // "You wound the Great Clock: 62 of 75" after a ranked finish
  clockLine.hidden = true;
  const timeLine = h('p', 'gf-time', '');
  const rowsList = h('ul', 'gf-rows');
  const styleNote = h('p', 'gf-note gf-note--left', '');
  const total = h('p', 'gf-total');
  const stamp = h('p', 'gf-stamp', h('strong', '', 'Rare Build'));
  stamp.hidden = true;
  const pendingBox = h('section', 'gf-pending');
  const scoreTiles = createTiles(pctx, (next) => sheet.open(next));
  const newBadge = createNewBadge(pctx); // the Tinkerer's cabinet: badges this finish earned
  const shareBtn = button('gf-primary', '', () => void share());
  skins.plaque(shareBtn);
  const shareNote = h('p', 'gf-note', '');
  const again = button('gf-ghost', 'Practice again', () => {
    ctrl.practiceAgain();
    sheet.close();
  });
  const neighbour = neighbourLine(); // P1.9: the hint line a finisher may answer in a comment; no input, never required
  const scorePane = h(
    'div',
    'gf-pane',
    standing,
    medalStrip.el,
    newBadge.el,
    clockLine,
    timeLine,
    rowsList,
    styleNote,
    total,
    pendingBox,
    h('div', 'gf-share-block', shareBtn, shareNote),
    encorePanes.offer,
    scoreTiles.el,
    guilds.nudge,
    createRemind(me),
    again,
    neighbour
  );

  // ---- board pane
  const liveEl = h('p', 'gf-live', '');
  const list = h('ol', 'gf-board');
  const noteEl = h('p', 'gf-note', '');
  const boardTiles = createTiles(pctx, (next) => sheet.open(next));
  const boardTip = createTip('board', 'Tap Guilds to race under a colour, or Season to see your calendar. Finish a run to open the ribbons gallery and the top run.');
  const boardPane = h('div', 'gf-pane', liveEl, list, noteEl, encorePanes.board, boardTiles.el, boardTip);

  // ---- the other panes
  const pageHost = h('div', 'gf-pages');
  for (const p of Object.values(panes)) if (p) pageHost.append(p.el);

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

  // ---- settings: Vibration and Town lights (a race cannot open the 3D Pause panel)
  const settings = createSettings(prefs);

  const body = h(
    'div',
    'gf-content',
    h('div', 'gf-head', h('div', 'gf-head-text', backBtn, eyebrow, title), seal, closeBtn),
    credit,
    tabs,
    scorePane,
    boardPane,
    pageHost,
    flair,
    settings.el
  );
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

  const pointsRow = (label: string, points: number, max: number | undefined, id: string): HTMLElement =>
    h('li', `gf-row gf-row--${id}`, h('span', 'gf-row-label', label), h('i', 'gf-dots'), h('span', 'gf-row-pts', String(points), max ? h('small', '', ` of ${max}`) : ''));

  function drawScore(): void {
    if (!card) return;
    const { rows, total: sum, pending } = pointsRows(card);
    standing.textContent = standingLine(card);
    standing.classList.toggle('slip--good', card.ranked);
    medalStrip.set(card);
    clockLine.hidden = !card.greatClock;
    clockLine.textContent = card.greatClock ? woundLine(card.greatClock) : '';
    neighbour.hidden = !card.ranked; // only a ranked finish counts as a finisher's tip
    timeLine.textContent = '';
    timeLine.append(h('span', '', 'Your time'), h('strong', '', formatTime(card.ms)));
    const fixNote = fixClassLine(card);
    const day = workshopOf(init.challenge); // the day's condition names the Workshop row: its bonus is in the total
    const sharpNote = card.sharpEye ? h('li', 'gf-row-sub', sharpEyeLine(card.sharpEye)) : null; // Sharp Eye: the call, under its row (a miss has no row: the line closes the list)
    rowsList.replaceChildren(
      ...rows.flatMap((r) => {
        const li = pointsRow(r.label, r.points, r.max, r.id);
        if (r.id === 'workshop' && day?.id) return [li, h('li', 'gf-row-sub', `${day.name}: ${day.rule}`)];
        if (r.id === 'sharp' && sharpNote) return [li, sharpNote];
        return r.id === 'fix' && fixNote ? [li, h('li', 'gf-row-sub', fixNote)] : [li];
      }),
      ...(sharpNote && !rows.some((r) => r.id === 'sharp') ? [sharpNote] : [])
    );
    const hint = typeof ctrl.armDecor === 'function' ? styleHint(card) : null; // the tip is only for a bench that can place flourishes
    styleNote.textContent = hint ?? '';
    styleNote.hidden = hint === null;
    total.replaceChildren(h('span', '', 'Total'), h('strong', '', String(sum)));
    stamp.hidden = !card.rareBuild;
    const c = card;
    pendingBox.hidden = pending.length === 0 && !card.rareBuild;
    const stampOnly = pending.length === 0; // the day has closed: only the seal is left to show
    pendingBox.classList.toggle('gf-pending--stamp', stampOnly);
    pendingBox.replaceChildren(
      h('div', 'gf-pending-head', ...(stampOnly ? [] : [h('h3', 'gf-h3', 'Counted when the day closes')]), stamp),
      h('ul', 'gf-rows gf-rows--pending', ...pending.map((r) => pointsRow(r.label, r.points, r.max, r.id))),
      ...(pending.some((r) => r.id === 'originality') ? [h('p', 'gf-note gf-note--left', originalityNote(c))] : [])
    );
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
        r.ms > 0 ? h('span', 'gf-ms has-medal', boardMedal(r.ms, boardPar), formatTime(r.ms)) : h('span', 'gf-ms', formatTime(r.ms)),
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
    liveEl.textContent = liveLine(live) + (live.leadingGuild ? `. ${GUILD_LABELS[live.leadingGuild]} leads the guilds.` : '');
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
    const text = flairText || flairLine((me?.streak ?? 0) + (card?.ranked && !me?.rankedDone ? 1 : 0), { badge: me?.badge, crown: me?.crowned });
    flairPreviewEl.textContent = `${flairOn ? 'Showing' : 'Would show'}: ${text}`;
    flairNoteEl.textContent = flairNote || 'Replaces your own flair in this subreddit. Turn off any time.';
    flairNoteEl.classList.toggle('gf-note--error', flairNote !== '');
  }

  const isPage = (t: Tab): boolean => t === 'ribbons' || t === 'saboteur';

  function draw(): void {
    const hasCard = card !== undefined;
    const page = isPage(tab);
    tabs.hidden = page;
    tabBtns.score.hidden = !hasCard;
    for (const t of STRIP) {
      tabBtns[t].setAttribute('aria-selected', String(t === tab));
      tabBtns[t].tabIndex = t === tab ? 0 : -1;
    }
    scorePane.hidden = tab !== 'score' || !hasCard;
    boardPane.hidden = tab !== 'board';
    for (const [name, pane] of Object.entries(panes)) if (pane) pane.el.hidden = name !== tab;
    pageHost.hidden = tab === 'score' || tab === 'board';
    backBtn.hidden = !page;
    const grand = init.challenge.grand !== undefined;
    eyebrow.textContent = grand ? `Grand Build Sunday, ${MACHINE_TITLES[init.challenge.machine]}` : `Repair no. ${init.challenge.seasonDay}, ${MACHINE_TITLES[init.challenge.machine]}`;
    title.textContent = grand && tab === 'score' ? 'Built' : TITLES[tab];
    credit.hidden = credit.textContent === '' || page;
    const sealed = tab === 'score' && !!card?.ranked && card.rank !== undefined;
    seal.hidden = !sealed;
    if (sealed) {
      seal.setAttribute('aria-label', `Rank ${card?.rank} on today's board`);
      repaintSeal();
    }
    flair.hidden = me === null || page || tab === 'guild' || tab === 'stats';
    settings.el.hidden = page || tab === 'guild' || tab === 'stats';
    drawScore();
    drawShare();
    drawBoard();
    drawFlair();
    scoreTiles.refresh();
    boardTiles.refresh();
    encorePanes.refresh();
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
        encorePanes.loadBoard();
        poll = window.setInterval(() => void refreshBoard(), POLL_MS);
      }
      panes[next]?.show();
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
      newBadge.show(s.newBadges ?? []);
      if (!card && tab === 'score') tab = 'board';
      if (!el.hidden || card) draw();
    },
    pushBoard(rows, next) {
      board = rows;
      live = next;
      if (!el.hidden) drawBoard();
    },
    dispose() {
      stopPoll();
      settings.dispose();
      encorePanes.dispose();
      for (const p of Object.values(panes)) p?.dispose();
    },
  };
  draw();
  return sheet;
}
