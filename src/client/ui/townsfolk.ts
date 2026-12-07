// The townsfolk's tip (P1.9): a folded paper note that slides in at the edge of the bench, with a hint a finisher left in a comment on the day's post.
// It shows once the player has been on the bench for a minute, or right after a wrong Run; a tap unfolds it, another folds it, "Hide tips" puts it away for
// the day. It never touches the score, takes no text and has no link: the hint and the author are set with `textContent`. The server picks the tip
// (`GET /api/tip`); with none, nothing shows. It mounts only in the game view, never in the inline splash.

import '../styles/townsfolk.css';

import type { DayKey, TipResponse } from '../../shared/api';
import type { RacePhase, RaceState } from '../game/race';
import { button, h } from './dom';
import { store } from './storage';

/** How long on the bench before the note is offered, milliseconds. */
export const TIP_AFTER_MS = 60_000;
/** The fewest milliseconds between two unforced asks (a player who keeps running a wrong build asks the server no faster). */
const ASK_GAP_MS = 15_000;

const NEIGHBOUR = {
  lead: 'Help a neighbour: comment on this post with ',
  example: 'Tip: >!your hint!<',
  tail: '  The top-voted tip from a finisher appears on the bench.',
} as const;

export const TIP_COPY = {
  title: 'A tip from the townsfolk',
  hide: 'Hide tips',
  /** The quiet line on the score card: no input, no button, never required. */
  neighbour: NEIGHBOUR.lead + NEIGHBOUR.example + NEIGHBOUR.tail,
} as const;

/** The score card's quiet line, with the comment to write picked out. Words only: nothing in it can be pressed. */
export const neighbourLine = (): HTMLElement => h('p', 'gf-note gf-neighbour', NEIGHBOUR.lead, h('strong', '', NEIGHBOUR.example), NEIGHBOUR.tail);

/** The localStorage flag for "Hide tips": per race day, so a new day's post offers them again. */
export const tipsHiddenKey = (day: DayKey): string => `gearfolk:tipsHidden:${day}`;
export const tipsHidden = (day: DayKey): boolean => store.get(tipsHiddenKey(day)) === '1';

/** Width of the left strip the note stands in: a HUD part that reaches into it sets how far down the note sits. */
const STRIP_PX = 70;

/** The phases in which the player is working on the bench: the note shows in these only. */
const PLAYING: ReadonlySet<RacePhase> = new Set<RacePhase>(['diagnose', 'fixing', 'running', 'runsTrue']);

export interface Townsfolk {
  el: HTMLElement;
  /** Feed it every race state: it times the minute and spots a wrong Run. */
  setState(s: RaceState): void;
  dispose(): void;
}

/** `fetchTip` is `GET /api/tip` for the post's day; a failure or an empty answer shows nothing. */
export function createTownsfolk(day: DayKey, fetchTip: () => Promise<TipResponse>): Townsfolk {
  let hidden = tipsHidden(day);
  let tip: NonNullable<TipResponse['tip']> | null = null;
  let phase: RacePhase | null = null;
  let viewing = false;
  let timer: number | undefined;
  let asking = false;
  let lastAsk = -Infinity;
  let disposed = false;

  const title = h('span', 'gf-folk-title', TIP_COPY.title);
  const text = h('span', 'gf-folk-text');
  const by = h('span', 'gf-folk-by');
  const paper = button('gf-folk-paper', '', () => toggle());
  paper.append(title, text, by);
  paper.setAttribute('aria-expanded', 'false');
  const hide = button('gf-folk-hide', TIP_COPY.hide, () => put());
  const el = h('aside', 'gf-folk', paper, hide);
  el.setAttribute('aria-label', TIP_COPY.title);
  el.hidden = true;

  function toggle(): void {
    const open = !el.classList.contains('is-open');
    el.classList.toggle('is-open', open);
    paper.setAttribute('aria-expanded', String(open));
  }

  /** "Hide tips": away for the rest of the day. */
  function put(): void {
    hidden = true;
    store.set(tipsHiddenKey(day), '1');
    window.clearTimeout(timer);
    timer = undefined;
    sync();
  }

  /** Just below whatever the HUD has at the left edge (the clock and its chip; on a phone the hint slip too), so the tab never covers one of them. */
  function place(): void {
    let below = 0;
    for (const part of el.parentElement?.querySelector('.gf-hud')?.children ?? []) {
      const r = part.getBoundingClientRect();
      if (r.width > 0 && r.left < STRIP_PX && r.top < window.innerHeight / 2) below = Math.max(below, r.bottom);
    }
    if (below > 0) el.style.top = `${Math.round(below + 8)}px`;
  }

  function sync(): void {
    const was = el.hidden;
    el.hidden = hidden || tip === null || phase === null || !PLAYING.has(phase) || viewing;
    if (was && !el.hidden) place();
  }

  function show(found: NonNullable<TipResponse['tip']>): void {
    tip = found;
    text.textContent = found.text;
    by.textContent = `- u/${found.author}`;
    el.classList.remove('is-open');
    paper.setAttribute('aria-expanded', 'false');
    sync();
  }

  async function ask(force: boolean): Promise<void> {
    if (hidden || tip || asking || disposed) return;
    if (!force && Date.now() - lastAsk < ASK_GAP_MS) return;
    asking = true;
    lastAsk = Date.now();
    try {
      const found = (await fetchTip()).tip;
      if (!disposed && !hidden && found && typeof found.text === 'string' && typeof found.author === 'string') show(found);
    } catch {
      // no tip is a quiet answer: the bench is not the place for an error
    } finally {
      asking = false;
    }
  }

  const onResize = (): void => {
    if (!el.hidden) place();
  };
  window.addEventListener('resize', onResize);

  return {
    el,
    setState(s) {
      // ponytail: the minute counts from the first working state and runs on while a panel is open; a clock that pauses would add little.
      const wrongRun = phase === 'running' && s.phase === 'fixing' && s.status !== null && s.status !== 'runs';
      phase = s.phase;
      viewing = s.viewing === true;
      if (PLAYING.has(s.phase) && timer === undefined && !hidden && !tip) timer = window.setTimeout(() => void ask(true), TIP_AFTER_MS);
      if (wrongRun) void ask(false);
      sync();
    },
    dispose() {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      el.remove();
    },
  };
}
