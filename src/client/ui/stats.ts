// The season panel (P1.10): four figures, a rank seal, the 14-day calendar drawn from the player's days, and the top of the season table.

import type { BoardRow, StatsResponse } from '../../shared/api';
import { api } from './api';
import { createCabinet } from './cabinet';
import { h } from './dom';
import { calendarCells, calendarLine, statTiles } from './format';
import { createStateView, failure, type Pane, type PaneCtx } from './pane';

const STALE_MS = 30_000;

export function createStatsPane(ctx: PaneCtx): Pane {
  const { init, skins } = ctx;
  const me = init.user;
  let stats: StatsResponse | null = null;
  let fetchedAt = 0;
  let loadingNow = false;

  const state = createStateView();
  const seal = h('span', 'gf-seal gf-seal--season');
  seal.setAttribute('role', 'img');
  seal.hidden = true;
  const repaintSeal = skins.seal(seal, () => ({ label: 'Rank', figure: stats?.seasonRank ?? 0 }));
  const tiles = h('ul', 'gf-stat-tiles');
  const calendar = h('ol', 'gf-calendar');
  calendar.setAttribute('aria-label', 'The last 14 days');
  const calendarNote = h('p', 'gf-note', '');
  const board = h('ol', 'gf-board gf-board--season');
  const boardHead = h('h3', 'gf-h3', 'The season table');
  const seasonHead = h('h3', 'gf-h3', 'This season'); // the sheet's own title already says "Your season"
  const cabinet = createCabinet(); // the Tinkerer's cabinet: the badges the player holds
  const content = h(
    'div',
    'gf-season',
    h('div', 'gf-season-top', h('div', 'gf-season-lede', seasonHead, h('p', 'gf-lede', '')), seal),
    tiles,
    h('h3', 'gf-h3', 'The last 14 days'),
    calendar,
    calendarNote,
    cabinet.el,
    boardHead,
    board
  );
  content.hidden = true;
  const lede = content.querySelector('.gf-season-lede .gf-lede') as HTMLElement;
  const el = h('div', 'gf-pane gf-stats-pane', state.el, content);

  const seasonRow = (r: BoardRow, you: boolean): HTMLElement =>
    h('li', you ? 'is-you' : '', h('span', 'gf-rank', String(r.rank)), h('span', 'gf-name', `u/${r.name}`, you ? h('em', '', ' you') : ''), h('span', 'gf-pts', String(r.total)));

  function draw(): void {
    if (!stats) return;
    const s = stats;
    seasonHead.textContent = `Season ${s.season}`;
    lede.textContent = s.daysRaced === 0 ? 'Finish a ranked run to start your calendar.' : `${s.daysRaced} day${s.daysRaced === 1 ? '' : 's'} raced, ${s.seasonTotal} points in all.`;
    seal.hidden = s.seasonRank === undefined;
    if (!seal.hidden) {
      seal.setAttribute('aria-label', `Number ${s.seasonRank} on the season table`);
      repaintSeal();
    }
    tiles.replaceChildren(...statTiles(s).map((t) => h('li', `gf-stat gf-stat--${t.id}`, h('strong', '', t.value), h('span', '', t.label))));

    const cells = calendarCells(s.last14, init.today);
    calendar.replaceChildren(
      ...cells.map((c) => {
        const li = h('li', `gf-day${c.raced ? ' is-raced' : ''}${c.today ? ' is-today' : ''}`, h('small', '', c.initial), h('span', '', String(c.date)));
        li.setAttribute('aria-label', `${c.label}: ${c.raced ? 'raced' : 'no race'}${c.today ? ', today' : ''}`);
        return li;
      })
    );
    calendarNote.textContent = calendarLine(cells);
    cabinet.draw(s.badges ?? {});

    const rows = s.seasonBoard ?? [];
    const lower = me?.name.toLowerCase();
    boardHead.hidden = rows.length === 0;
    board.hidden = rows.length === 0;
    board.replaceChildren(...rows.slice(0, 8).map((r) => seasonRow(r, lower !== undefined && r.name.toLowerCase() === lower)));
    content.hidden = false;
  }

  async function load(): Promise<void> {
    if (me === null || loadingNow) return;
    loadingNow = true;
    if (stats === null) {
      content.hidden = true;
      state.loading('Turning the pages of your season…');
    }
    try {
      stats = await api('GET /api/stats');
      fetchedAt = Date.now();
      state.clear();
      draw();
    } catch (e) {
      if (stats === null) state.error(failure(e, 'Could not reach your season.'), () => void load());
      else state.clear();
    }
    loadingNow = false;
  }

  if (me === null) {
    state.empty('Log in to Reddit to keep a season: a calendar, a streak and your place on the table.');
  }

  return {
    el,
    show() {
      if (me !== null && Date.now() - fetchedAt > STALE_MS) void load();
    },
    hide() {
      /* nothing runs while hidden */
    },
    dispose() {
      /* nothing to stop */
    },
  };
}
