// The ribbons gallery (P1.3): the day's finished builds as cards. "View" puts a build on the player's own bench; a ribbon is the crowd's thanks (up to
// three a day, never to yourself) and the server checks every rule. The cards show answers, so the gallery stays shut until the player has finished.

import type { RibbonCard, RibbonsResponse } from '../../shared/api';
import { RIBBONS_PER_DAY } from '../../shared/lists';
import { ApiError, api } from './api';
import { button, h, setEnabled } from './dom';
import { buildLines, formatTime, ribbonsLeftLine } from './format';
import { createStateView, createTip, failure, hasFinished, type Pane, type PaneCtx } from './pane';

const LOCKED = 'Finish the repair first: the gallery shows how others solved it.';

/** A rosette: a round brass bloom with two tails. `lit` fills it with the lamp colour. */
const rosette = (lit: boolean): HTMLElement => {
  const s = h('span', `gf-rosette${lit ? ' is-lit' : ''}`);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" focusable="false"><path d="M8 13 5 22l4-2 3 3 1-8zM16 13l3 9-4-2-3 3-1-8z" fill="currentColor" opacity=".55"/><circle cx="12" cy="9" r="6.5" fill="currentColor" stroke="#2a1a0f" stroke-width="1.6"/><circle cx="12" cy="9" r="2.6" fill="none" stroke="#2a1a0f" stroke-width="1.4"/></svg>';
  return s;
};

export function createRibbonsPane(ctx: PaneCtx): Pane {
  const { init, ctrl } = ctx;
  let data: RibbonsResponse | null = null;
  let fetchedAt = 0;
  let loadingNow = false;
  let busyId: string | null = null;
  const notes = new Map<string, string>();

  const state = createStateView();
  const tip = createTip('ribbons', 'Tap View to see a build on your bench, then give a ribbon to the ones you admire. A ribbon is worth points to its maker.');
  const lede = h('p', 'gf-lede', 'How the day’s finishers solved it. Give up to three ribbons, never to your own build.');
  const leftEl = h('p', 'gf-ribbons-left', '');
  const list = h('ul', 'gf-rcards');
  const content = h('div', 'gf-ribbons', lede, leftEl, list);
  content.hidden = true;
  const el = h('div', 'gf-pane gf-ribbons-pane', state.el, tip, content);

  function card(c: RibbonCard): HTMLElement {
    const open = data?.open === true;
    const left = data?.left ?? 0;
    const give = button('gf-ghost gf-ghost--small', c.given ? 'Ribbon given' : 'Give a ribbon', () => void toggle(c));
    give.setAttribute('aria-pressed', String(c.given));
    const blocked = c.mine || !open || (!c.given && left <= 0) || busyId === c.id;
    setEnabled(give, !blocked);
    const view = button('gf-ghost gf-ghost--small', 'View', () => void viewIt(c));
    view.hidden = typeof ctrl.viewBuild !== 'function';
    const why = c.mine
      ? 'That is your own build.'
      : !open
        ? 'The day has closed, so the ribbons are final.'
        : !c.given && left <= 0
          ? 'You have given all your ribbons today. Take one back to give another.'
          : '';
    const lines = buildLines(c.build);
    const li = h(
      'li',
      `gf-rcard${c.mine ? ' is-mine' : ''}`,
      h(
        'div',
        'gf-rcard-head',
        h('strong', 'gf-name', `u/${c.name}`, ...(c.mine ? [h('em', '', ' you')] : [])),
        h('span', 'gf-rcard-count', rosette(c.ribbons > 0), h('b', '', String(c.ribbons)))
      ),
      h('p', 'gf-rcard-meta', `${c.total} points in ${formatTime(c.ms)}`),
      h('ul', 'gf-rcard-build', ...(lines.length === 0 ? [h('li', '', 'No parts changed.')] : lines.map((l) => h('li', '', l)))),
      h('div', 'gf-rcard-actions', view, give),
      ...(notes.get(c.id) ? [h('p', 'gf-note gf-note--error', notes.get(c.id))] : why && blocked && !busyId ? [h('p', 'gf-note', why)] : [])
    );
    li.dataset.id = c.id;
    return li;
  }

  function draw(): void {
    if (!data) return;
    const { cards, left, open } = data;
    leftEl.replaceChildren(
      ...Array.from({ length: RIBBONS_PER_DAY }, (_, i) => rosette(i < left)),
      h('span', '', open ? ribbonsLeftLine(left, RIBBONS_PER_DAY) : 'The day has closed: ribbons are final.')
    );
    list.replaceChildren(...cards.map(card));
    if (cards.length === 0) state.empty('No other builds yet. Come back when more tinkerers have finished.');
    else state.clear();
    content.hidden = cards.length === 0;
  }

  async function load(): Promise<void> {
    if (loadingNow) return;
    if (!hasFinished(ctx)) {
      content.hidden = true;
      state.empty(LOCKED);
      return;
    }
    loadingNow = true;
    if (data === null) {
      content.hidden = true;
      state.loading('Unrolling the gallery…');
    }
    try {
      data = await api('GET /api/ribbons', { day: init.postDay });
      fetchedAt = Date.now();
      draw();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        content.hidden = true;
        state.empty(LOCKED);
      } else if (data === null) {
        content.hidden = true;
        state.error(failure(e, 'Could not reach the gallery.'), () => void load());
      } else state.clear();
    }
    loadingNow = false;
  }

  async function toggle(c: RibbonCard): Promise<void> {
    if (busyId || !data) return;
    busyId = c.id;
    notes.delete(c.id);
    draw();
    try {
      const res = await api('POST /api/ribbon', { day: data.day, id: c.id, on: !c.given });
      c.given = !c.given;
      c.ribbons = res.ribbons;
      data.left = res.left;
    } catch (e) {
      notes.set(c.id, failure(e, 'Could not give that ribbon. Try again.'));
    }
    busyId = null;
    draw();
  }

  async function viewIt(c: RibbonCard): Promise<void> {
    notes.delete(c.id);
    ctx.session.view = { name: c.name, returnTo: 'ribbons' }; // before the call: the mode bar reads it when the controller reports `viewing`
    let shown: boolean;
    try {
      shown = (await ctrl.viewBuild?.(c.build, c.decor)) === true;
    } catch {
      shown = false;
    }
    if (!shown) {
      delete ctx.session.view;
      notes.set(c.id, 'Could not show that build on your bench.');
      draw();
      return;
    }
    ctx.hideSheet();
  }

  return {
    el,
    show() {
      if (!data || Date.now() - fetchedAt > 20_000) void load();
    },
    hide() {
      /* nothing runs while hidden */
    },
    dispose() {
      /* nothing to stop */
    },
  };
}
