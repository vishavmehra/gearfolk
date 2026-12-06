// What the P1 and P2 panes share: their context, the loading / empty / error states and the one-time tip. A pane is one tab (or one page behind a tab) of the
// results sheet. It reads the server through `api`, draws only authored text and ids from the fixed lists, and never blocks play.

import type { InitResponse, ScoreCard } from '../../shared/api';
import type { RaceController } from '../game/race';
import { ApiError } from './api';
import { button, h, type Skins } from './dom';
import { store } from './storage';

/** The tabs of the sheet, and the pages behind them (`ribbons` and `saboteur` open from a tile; the sheet shows a Back link there). */
export type Tab = 'score' | 'board' | 'guild' | 'stats' | 'ribbons' | 'saboteur';

/** Facts the panes leave for the mode bar: whose run is playing, whose build is on the bench, whether the flourish tray is open. */
export interface Session {
  replay?: { name: string; ms?: number; yourMs?: number };
  view?: { name: string; returnTo: Tab };
  decorOpen: boolean;
}

/** What every pane is given. */
export interface PaneCtx {
  init: InitResponse;
  ctrl: RaceController;
  skins: Skins;
  session: Session;
  /** The score card, once the run has finished. */
  card(): ScoreCard | undefined;
  /** Shuts the sheet so the bench shows (a replay, the town, another player's build). */
  hideSheet(): void;
  /** Opens the sheet on a tab (the mode bar's Back buttons use it). */
  open(tab: Tab): void;
}

/** A tab's body. `show` runs each time the tab is opened, so a pane refreshes then (and only then). */
export interface Pane {
  el: HTMLElement;
  show(): void;
  hide(): void;
  dispose(): void;
}

/** True when the viewer has a finished run on this post's day: the score card is up, or the server already ranks them. */
export const hasFinished = (ctx: PaneCtx): boolean => ctx.card() !== undefined || ctx.init.user?.rankedDone === true;

/** The words for a failed call: the server's own message, or a plain one when there was no answer. */
export const failure = (e: unknown, fallback = 'Something slipped. Try again.'): string => (e instanceof ApiError ? e.message : fallback);

const COG =
  '<svg viewBox="0 0 24 24" width="28" height="28" focusable="false" aria-hidden="true"><path fill="currentColor" d="M12 2l1.6 2.7 3-.9.5 3.1 3.1.5-.9 3 2.7 1.6-2.7 1.6.9 3-3.1.5-.5 3.1-3-.9L12 22l-1.6-2.7-3 .9-.5-3.1-3.1-.5.9-3L2 12l2.7-1.6-.9-3 3.1-.5.5-3.1 3 .9zm0 6.2a3.8 3.8 0 100 7.6 3.8 3.8 0 000-7.6z"/></svg>';

/** The place a pane shows its loading, empty and error states. Keep it as the first child; call `clear` when the data is ready. */
export interface StateView {
  el: HTMLElement;
  loading(text?: string): void;
  empty(text: string, action?: HTMLElement): void;
  error(text: string, retry?: () => void): void;
  clear(): void;
}

export function createStateView(): StateView {
  const el = h('div', 'gf-state');
  el.setAttribute('role', 'status');
  el.hidden = true;
  const show = (kind: string, ...kids: (Node | string)[]): void => {
    el.className = `gf-state gf-state--${kind}`;
    el.hidden = false;
    el.replaceChildren(...kids);
  };
  return {
    el,
    loading(text = 'Winding the clockwork…') {
      const cog = h('span', 'gf-cog');
      cog.innerHTML = COG;
      show('loading', cog, h('p', '', text));
    },
    empty(text, action) {
      show('empty', h('p', '', text), ...(action ? [action] : []));
    },
    error(text, retry) {
      const again = retry ? button('gf-ghost gf-ghost--small', 'Try again', retry) : null;
      show('error', h('p', '', text), ...(again ? [again] : []));
    },
    clear() {
      el.hidden = true;
      el.replaceChildren();
    },
  };
}

/** A one-time tip: a teal-ruled note with a "Got it" link, remembered by `key` (a flag only; Devvit clears it on an app update). */
export function createTip(key: string, text: string): HTMLElement {
  const fullKey = `gearfolk:tip:${key}`;
  const tip = h('div', 'gf-tip', h('p', '', text), button('gf-link', 'Got it', () => {
    store.set(fullKey, '1');
    tip.hidden = true;
  }));
  tip.hidden = store.get(fullKey) === '1';
  return tip;
}
