// The mode bar: a small card at the foot of the screen for the times the sheet is put away and the bench shows something else: a ghost run
// (P1.12), the town (P1.8), another player's build (P1.3) and the flourish tray (P1.2). It reads `RaceState` and the panes' `Session`, and every
// mode has a plain way back to the score card. It holds no state of its own beyond "the player has already tapped Back".

import { townName } from '../../shared/content/towns';
import { DECOR_ITEMS, FLOURISH_ANCHORS } from '../../shared/lists';
import type { RaceController, RaceState } from '../game/race';
import { button, h, setEnabled, type Skins } from './dom';
import { formatTime, replayCompare, replayProgress } from './format';
import type { PaneCtx, Session, Tab } from './pane';

/** The decor items that have a prop on the bench: the ids in `assets/decor.json` (a test keeps the two lists equal). The other two ids on `DECOR_ITEMS` wait for art. */
export const DECOR_WITH_PROPS = ['spare_cog', 'lamp', 'brass_key', 'bell', 'pocket_watch', 'bow'] as const;

const decorLabel = (id: string): string => DECOR_ITEMS.find((d) => d.id === id)?.label ?? id;

export type Mode = 'replay' | 'town' | 'view' | 'decor';

/** Which mode the state is in, or null. `hidden` are the modes the player has already tapped Back from. */
export function modeOf(s: RaceState, session: Session, hidden: ReadonlySet<Mode> = new Set()): Mode | null {
  const racing = s.phase !== 'loading' && s.phase !== 'finished';
  if (s.viewing && !hidden.has('view')) return 'view';
  if (s.replayState && (s.replayState.playing || s.replayState.done) && !hidden.has('replay')) return 'replay';
  if (s.townPhase && s.townPhase !== 'closed' && !hidden.has('town')) return 'town';
  if (session.decorOpen && racing) return 'decor';
  return null;
}

export interface ModebarCtx {
  ctrl: RaceController;
  skins: Skins;
  session: Session;
  /** Opens the sheet on a tab. */
  open: PaneCtx['open'];
  /** Called when the bar appears or goes (the root hides the dock while it is up). */
  onToggle(active: boolean): void;
  /** Where "back to my score" goes: the score tab once there is a card, else the board. */
  home(): Tab;
  /** The town this subreddit hosts (`init.settings?.town`): the town bar names it. Absent means Tockton. */
  town?: unknown;
}

export interface Modebar {
  el: HTMLElement;
  setState(s: RaceState): void;
  /** Opens the flourish tray (the HUD's Flourish plaque). */
  openDecor(): void;
  dispose(): void;
}

export function createModebar(c: ModebarCtx): Modebar {
  const { ctrl, session } = c;
  const hidden = new Set<Mode>();
  let state: RaceState | null = null;
  let wasPlaying = false;
  let mode: Mode | null = null;

  const eyebrow = h('p', 'gf-eyebrow', '');
  const title = h('h3', 'gf-mode-title', '');
  const who = h('p', 'gf-mode-who', '');
  const body = h('div', 'gf-mode-body');
  const actions = h('div', 'gf-mode-actions');
  const card = h('section', 'gf-modebar-card slip', eyebrow, title, who, body, actions);
  card.setAttribute('role', 'region');
  const el = h('div', 'gf-modebar', card);
  el.hidden = true;

  // ---- replay: your time beside the top time, a track, Stop
  const topEl = h('b', '', '-');
  const yoursEl = h('b', '', '-');
  const verdict = h('p', 'gf-mode-line', '');
  const fill = h('i', 'gf-track-fill');
  const track = h('div', 'gf-track', fill);
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', 'Replay progress');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  const clockEl = h('p', 'gf-mode-line gf-mode-clock', '');
  const times = h('p', 'gf-versus', h('span', '', 'Top run ', topEl), h('span', '', 'You ', yoursEl));
  const leaveReplay = button('gf-ghost gf-ghost--small', 'Stop', () => {
    hidden.add('replay');
    ctrl.stopReplay?.();
    delete session.replay;
    c.open(c.home());
    sync();
  });
  const replayKids: HTMLElement[] = [times, verdict, track, clockEl];

  // ---- town
  const townLine = h('p', 'gf-mode-line', '');
  const leaveTown = button('gf-ghost gf-ghost--small', 'Back to my score', () => {
    hidden.add('town');
    ctrl.leaveTown?.();
    c.open(c.home());
    sync();
  });

  // ---- another player's build
  const viewLine = h('p', 'gf-mode-line', 'Their parts are on your bench. Your own build is safe and comes back when you do.');
  const endView = button('gf-ghost gf-ghost--small', 'Back to my build', () => {
    hidden.add('view');
    ctrl.endView?.();
    const back = session.view?.returnTo ?? c.home();
    delete session.view;
    c.open(back);
    sync();
  });

  // ---- flourishes
  const decorLine = h('p', 'gf-mode-line', '');
  const chips = h('div', 'gf-opts gf-opts--decor');
  const placed = h('div', 'gf-opts gf-opts--placed');
  const doneDecor = button('gf-small', 'Done', () => {
    session.decorOpen = false;
    ctrl.armDecor?.(null);
    sync();
  });
  const decorChips = DECOR_WITH_PROPS.map((id) => {
    const b = button('gf-opt', decorLabel(id), () => ctrl.armDecor?.(state?.armedDecor === id ? null : id));
    b.dataset.id = id;
    return b;
  });
  chips.replaceChildren(...decorChips);
  c.skins.plaque(doneDecor);

  function draw(): void {
    const s = state;
    if (!s || !mode) return;
    if (mode === 'replay') {
      const r = s.replayState;
      const cmp = replayCompare(session.replay?.ms, session.replay?.yourMs);
      eyebrow.textContent = 'Ghost run';
      title.textContent = 'The top run';
      who.textContent = session.replay ? `u/${session.replay.name}’s hands, on your bench` : 'The fastest hands, on your bench';
      topEl.textContent = cmp.top;
      yoursEl.textContent = cmp.yours ?? '-';
      times.hidden = cmp.yours === null && cmp.top === '-';
      verdict.textContent = r?.done ? cmp.verdict || 'The run is over.' : cmp.verdict;
      verdict.hidden = verdict.textContent === '';
      const p = replayProgress(r?.t ?? 0, r?.durationMs ?? 0);
      fill.style.setProperty('transform', `scaleX(${p})`);
      track.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      clockEl.textContent = `${formatTime(r?.t ?? 0)} of ${formatTime(r?.durationMs ?? 0)}`;
      leaveReplay.textContent = r?.done ? 'Back to my score' : 'Stop';
      body.replaceChildren(...replayKids);
      actions.replaceChildren(leaveReplay);
    } else if (mode === 'town') {
      const tp = s.townPhase;
      eyebrow.textContent = townName(c.town);
      title.textContent = tp === 'loading' ? 'Opening the town' : tp === 'failed' ? 'The town would not open' : `${townName(c.town)}, awake`;
      who.textContent = '';
      townLine.textContent =
        tp === 'loading' ? 'The streets are lighting up. This can take a moment.' : tp === 'failed' ? 'Your score card is safe. Try the town again later.' : 'Today’s machine has woken its district. Look around.';
      body.replaceChildren(townLine);
      actions.replaceChildren(leaveTown);
    } else if (mode === 'view') {
      eyebrow.textContent = 'Viewing a build';
      title.textContent = 'On your bench';
      who.textContent = session.view ? `u/${session.view.name}’s build` : 'Another player’s build';
      body.replaceChildren(viewLine);
      actions.replaceChildren(endView);
    } else {
      const set = Object.keys(s.decor ?? {}).length;
      eyebrow.textContent = `Flourishes, ${set} of ${FLOURISH_ANCHORS} set`;
      title.textContent = 'Dress the machine';
      who.textContent = '';
      decorLine.textContent =
        set >= FLOURISH_ANCHORS
          ? 'The machine is dressed. Remove one to place another.'
          : s.armedDecor
            ? `Now tap a spot on the machine to set the ${decorLabel(s.armedDecor).toLowerCase()}.`
            : 'Tap an item, then tap a spot on the machine. Style points count when you press Finish.';
      for (const b of decorChips) {
        const on = s.armedDecor === b.dataset.id;
        b.setAttribute('aria-pressed', String(on));
        setEnabled(b, set < FLOURISH_ANCHORS || on);
      }
      placed.replaceChildren(
        h('span', 'gf-opts-label', 'Set down:'),
        ...Object.entries(s.decor ?? {}).map(([anchor, item]) => {
          const b = button('gf-opt gf-opt--placed', `${decorLabel(item)} ×`, () => ctrl.placeDecor?.(anchor, null));
          b.setAttribute('aria-label', `Remove the ${decorLabel(item).toLowerCase()}`);
          return b;
        })
      );
      placed.hidden = set === 0;
      body.replaceChildren(decorLine, chips);
      actions.replaceChildren(placed, doneDecor); // the placed items and Done share one row: the tray leaves the bench in view
    }
    who.hidden = who.textContent === '';
    card.setAttribute('aria-label', title.textContent ?? '');
  }

  function sync(): void {
    if (!state) return;
    const playing = state.replayState?.playing === true;
    if (playing && !wasPlaying) hidden.delete('replay'); // a new ghost run brings the bar back
    wasPlaying = playing;
    if (!state.viewing) hidden.delete('view');
    if (!state.townPhase || state.townPhase === 'closed') hidden.delete('town');
    const next = modeOf(state, session, hidden);
    const changed = next !== mode;
    mode = next;
    el.hidden = mode === null;
    if (changed) {
      el.dataset.mode = mode ?? '';
      c.onToggle(mode !== null);
    }
    draw();
  }

  return {
    el,
    setState(s) {
      state = s;
      sync();
    },
    openDecor() {
      session.decorOpen = true;
      sync();
    },
    dispose() {
      el.remove();
    },
  };
}
