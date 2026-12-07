// The DOM layer over the 3D bench (lane L5). `mountRaceUi` builds the HUD, letter card, results sheet and coach marks, wires them to the
// race controller (C-CTRL) and the API (C-API), and hands back a small handle. It reads `RaceState`; it never reaches into the 3D world.

import '../styles/tokens.css';
import '../styles/race-ui.css';
import '../styles/panes.css';

import type { BoardRow, InitResponse, Live } from '../../shared/api';
import { workshopOf } from '../../shared/race';
import type { RaceController, RaceState } from '../game/race';
import { api } from './api';
import { createCoach } from './coach';
import { onConditionNote } from '../game/conditions';
import { h, Skins } from './dom';
import { displayMs } from './format';
import { createHud, type ControlId } from './hud';
import { createLetter } from './letter';
import { createModebar } from './modebar';
import type { Session, Tab } from './pane';
import { prefs as sharedPrefs, type PrefsStore } from './prefs';
import { createSheet } from './sheet';
import { createTownsfolk } from './townsfolk';

export interface RaceUiHandle {
  /** Replaces the board and live line (feed it the realtime `FinishMessage`: `top` and `live`). */
  pushBoard(rows: BoardRow[], live: Live): void;
  /** Opens the Board tab. */
  openBoard(): void;
  /** Opens the results sheet on a tab (Score only once a run has finished). */
  open(tab: Tab): void;
  /** The winding key has been turned `units` of `max` times (`byHand` false: the machine has no key to turn). */
  setWind(units: number, max: number, byHand: boolean): void;
  /** Removes the panels and stops every timer. */
  dispose(): void;
}

/** A controller may add `begin()`: called when the player dismisses the opening letter (the contract does not require it). */
type MaybeBegin = RaceController & { begin?: () => void };

const CLOCK_TICK_MS = 250;
const HINT_MS = 3200;

/**
 * Mounts the panels into `root` (any element; the panels are fixed-position and let taps through to the 3D canvas except where a control
 * stands). Returns the handle. `init` is the `/api/init` answer: the letter, the viewer, the board. `prefs` is where the sheet's Settings group reads and writes Vibration and Town lights.
 */
export function mountRaceUi(root: HTMLElement, ctrl: RaceController, init: InitResponse, prefs: PrefsStore = sharedPrefs): RaceUiHandle {
  const skins = new Skins();
  let state: RaceState = { phase: 'loading', elapsedMs: 0, status: null, canFinish: false, xray: false, ranked: false };
  let receivedAt = performance.now();
  let letterSeen = false;
  let sending = false;
  let hintOverride: string | null = null;
  let hintTimer: number | undefined;
  let wasFinished = false;

  const flashHint = (text: string): void => {
    hintOverride = text;
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      hintOverride = null;
      apply();
    }, HINT_MS);
    apply();
  };

  const press = (id: ControlId): void => {
    if (id === 'run') ctrl.run();
    else if (id === 'xray') ctrl.toggleXray();
    else if (id === 'helper') ctrl.helper();
    else void finish();
  };

  async function finish(): Promise<void> {
    if (sending) return;
    sending = true;
    apply();
    try {
      const card = await ctrl.finish();
      if (state.phase !== 'finished') onState({ ...state, phase: 'finished', card: state.card ?? card });
    } catch {
      flashHint('Could not send your time. Check your connection and press Finish again.');
    }
    sending = false;
    apply();
  }

  const session: Session = { decorOpen: false };
  const hud = createHud(skins, init.user !== null, typeof ctrl.armDecor === 'function', {
    press,
    letter: () => letter.open(false),
    board: () => sheet.open('board'),
    results: () => sheet.open('score'),
    flourish: () => modebar.openDecor(),
    finishBlocked: () => flashHint('It has to run true first. Press Run to test it.'),
  }, workshopOf(init.challenge));
  const letter = createLetter(
    skins,
    init.challenge,
    () => {
      letterSeen = true;
      (ctrl as MaybeBegin).begin?.();
    },
    () => {
      letterSeen = true;
      apply();
    },
    init.isSaboteurDay ? init.saboteurCredit : undefined,
    init.settings?.town
  );
  const sheet = createSheet(skins, ctrl, init, session, () => apply(), prefs);
  const home = (): Tab => (state.card ? 'score' : 'board');
  const modebar = createModebar({
    ctrl,
    skins,
    session,
    open: (tab) => sheet.open(tab),
    home,
    onToggle: (active) => rootEl.classList.toggle('is-moding', active),
    town: init.settings?.town,
  });
  const coach = createCoach(skins, hud.controls, () => rootEl.classList.toggle('is-coaching', !coach.el.hidden));

  const townsfolk = createTownsfolk(init.postDay, () => api('GET /api/tip', { day: init.postDay }));

  const rootEl = h('div', 'gf-root', hud.el, coach.el, townsfolk.el, modebar.el, letter.el, sheet.el);
  root.append(rootEl);

  /** The state the HUD draws: once the letter is dismissed, a stalled `letter` phase counts as the first working phase. */
  function apply(): void {
    const shown: RaceState = state.phase === 'letter' && letterSeen ? { ...state, phase: 'diagnose' } : state;
    hud.render(shown, { sending, hintOverride });
    letter.setRan(state.ran === true);
    hud.setClock(displayMs(state, receivedAt, performance.now()));
    sheet.setState(state);
    modebar.setState(state);
    townsfolk.setState(state);
    const playing = shown.phase === 'diagnose' || shown.phase === 'fixing' || shown.phase === 'runsTrue';
    // The coach marks teach the repair ("find the part that is wrong"); a Grand Build has the plaque and the hint line for that.
    if (letterSeen && playing && !letter.isOpen() && !sheet.isOpen() && init.challenge.grand === undefined) coach.start();
    coach.observe(state);
  }

  function onState(s: RaceState): void {
    // A note about the old situation ("it has to run true first") must not outlive it.
    if (s.phase !== state.phase || s.status !== state.status) hintOverride = null;
    state = s;
    receivedAt = performance.now();
    if (!letterSeen && !letter.isOpen() && s.phase !== 'loading' && s.phase !== 'finished') letter.open(true);
    apply();
    const finished = s.phase === 'finished' && s.card !== undefined;
    if (finished && !wasFinished) sheet.open('score');
    wasFinished = finished;
  }

  const offNote = onConditionNote(flashHint); // a workshop condition said no (the lamp is spent, the Helper is out, the key is stiff)
  const off = ctrl.onState(onState);
  apply();
  const tick = window.setInterval(() => {
    if (!document.hidden) hud.setClock(displayMs(state, receivedAt, performance.now()));
  }, CLOCK_TICK_MS);

  return {
    pushBoard: (rows, live) => sheet.pushBoard(rows, live),
    openBoard: () => sheet.open('board'),
    open: (tab) => sheet.open(tab),
    setWind: (units, max, byHand) => hud.setWind(units, max, byHand),
    dispose() {
      off();
      offNote();
      window.clearInterval(tick);
      window.clearTimeout(hintTimer);
      sheet.dispose();
      modebar.dispose();
      townsfolk.dispose();
      coach.dispose();
      skins.dispose();
      rootEl.remove();
    },
  };
}
