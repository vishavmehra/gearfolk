// The workshop tiles on the score card and the Board tab: the things to do once a run is finished. Each tile either opens a page of the sheet (ribbons,
// Saboteur Saturday) or sends the bench somewhere (the top run's ghost, the town) and leaves a mode bar to come back from.

import { townName } from '../../shared/content/towns';
import { ApiError, api } from './api';
import { button, h } from './dom';
import { isFriday } from './format';
import { failure, hasFinished, type PaneCtx, type Tab } from './pane';

export type TileId = 'replay' | 'town' | 'ribbons' | 'saboteur';

/** What decides which tiles show. */
export interface TileFacts {
  /** The viewer has a finished run for this post's day: the cards and the top run show answers. */
  finished: boolean;
  loggedIn: boolean;
  /** Today is a Friday (UTC): the Saboteur desk is open. */
  friday: boolean;
  /** The controller can play a ghost run / show the town. */
  canReplay: boolean;
  canTown: boolean;
  /** Today is a Sunday Grand Build: everyone built the same machine, so the ribbons gallery has no different builds to show. */
  grand?: boolean;
}

/** The tiles to show, in order. A tile that cannot work here is left out rather than shown dead. */
export function tileIds(f: TileFacts): TileId[] {
  const ids: TileId[] = [];
  if (f.finished && f.canReplay) ids.push('replay');
  if (f.finished && f.canTown) ids.push('town');
  if (f.finished && f.loggedIn && !f.grand) ids.push('ribbons');
  if (f.loggedIn && f.friday) ids.push('saboteur');
  return ids;
}

export const TILE_TEXT: Readonly<Record<TileId, { title: string; caption: string }>> = {
  replay: { title: 'Watch the top run', caption: 'The fastest hands, on your bench.' },
  town: { title: 'See Tockton', caption: 'Watch the town wake up.' },
  ribbons: { title: 'Ribbons gallery', caption: 'See how others solved it.' },
  saboteur: { title: 'Saboteur Saturday', caption: 'Design a fault, or vote.' },
};

/** The text of a tile; the town tile names the town this subreddit hosts ("See Saltwind"). */
export const tileText = (id: TileId, town?: unknown): { title: string; caption: string } => (id === 'town' ? { ...TILE_TEXT.town, title: `See ${townName(town)}` } : TILE_TEXT[id]);

export interface Tiles {
  el: HTMLElement;
  /** Re-reads which tiles to show: call when the card arrives or the sheet is opened. */
  refresh(): void;
}

export function createTiles(ctx: PaneCtx, openTab: (tab: Tab) => void): Tiles {
  const { init, ctrl } = ctx;
  let busy: TileId | null = null;
  let note = '';

  const list = h('ul', 'gf-tiles');
  const noteEl = h('p', 'gf-note gf-note--error', '');
  noteEl.hidden = true;
  const el = h('div', 'gf-tiles-wrap', list, noteEl);

  const back = (): Tab => (ctx.card() ? 'score' : 'board');

  async function watchTopRun(): Promise<void> {
    try {
      const res = await api('GET /api/replay', { day: init.postDay });
      if (res.actions.length === 0) throw new ApiError(404, 'There is no top run to show yet.');
      ctx.session.replay = { name: res.name, ms: res.ms, yourMs: res.yourMs ?? ctx.card()?.ms };
      ctrl.replay?.(res.actions);
      ctx.hideSheet();
    } catch (e) {
      note =
        e instanceof ApiError && e.status === 403
          ? 'Finish the repair first: the top run shows the answer.'
          : e instanceof ApiError && e.status === 404
            ? e.message || 'There is no top run to show yet.'
            : failure(e, 'Could not fetch the top run. Try again.');
    }
  }

  async function seeTown(): Promise<void> {
    ctx.hideSheet();
    try {
      await ctrl.seeTown?.();
    } catch {
      ctx.open(back()); // the town could not be shown at all: the card is still here
    }
  }

  async function run(id: TileId): Promise<void> {
    if (busy) return;
    busy = id;
    note = '';
    draw();
    if (id === 'replay') await watchTopRun();
    else if (id === 'town') await seeTown();
    else openTab(id);
    busy = null;
    draw();
  }

  function draw(): void {
    const ids = tileIds({
      finished: hasFinished(ctx),
      loggedIn: init.user !== null,
      friday: isFriday(init.today),
      canReplay: typeof ctrl.replay === 'function',
      canTown: typeof ctrl.seeTown === 'function',
      grand: init.challenge.grand !== undefined,
    });
    list.replaceChildren(
      ...ids.map((id) => {
        const t = tileText(id, init.settings?.town);
        const b = button('gf-tile', '', () => void run(id));
        b.append(h('strong', '', busy === id ? 'One moment…' : t.title), h('small', '', t.caption));
        b.setAttribute('aria-label', `${t.title}. ${t.caption}`);
        if (busy !== null) b.setAttribute('aria-disabled', 'true');
        return h('li', 'gf-tile-item', b);
      })
    );
    list.hidden = ids.length === 0;
    noteEl.textContent = note;
    noteEl.hidden = note === '';
  }

  draw();
  return { el, refresh: draw };
}
