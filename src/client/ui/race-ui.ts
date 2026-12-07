// The DOM layer over the 3D bench (lane L5). `mountRaceUi` builds the HUD, letter card, results sheet and coach marks, wires them to the
// race controller (C-CTRL) and the API (C-API), and hands back a small handle. It reads `RaceState`; it never reaches into the 3D world.

import '../styles/tokens.css';
import '../styles/race-ui.css';
import '../styles/panes.css';

import type { BoardRow, InitResponse, Live } from '../../shared/api';
import { parFor, workshopOf } from '../../shared/race';
import type { EncoreAware } from '../game/encore';
import type { RaceController, RaceState } from '../game/race';
import { api } from './api';
import { createChecklist } from './checklist';
import { createCoach } from './coach';
import { onConditionNote } from '../game/conditions';
import { h, Skins } from './dom';
import { createEncoreCard } from './encore-ui';
import { displayMs, formatTime } from './format';
import { createHud, type ControlId } from './hud';
import type { ChecklistFace } from '../world/ui/paint';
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
  /** Opens the full-screen repair checklist (the HUD's Checklist plaque does the same; so does a tap on the scroll on the bench). */
  openChecklist(): void;
  /** The checklist's steps as the bench's scroll shows them (large type, crossed ones struck), and a listener for when they change. */
  checklistView(): ChecklistFace;
  onChecklist(cb: () => void): () => void;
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

  // Encore: the panels read the race controller with an Encore in front of it (`withEncore`); the stage plaque's label says one is on.
  const encore = (ctrl as EncoreAware<RaceController>).encore;
  const encoreOn = (): boolean => state.stage?.label !== undefined;
  let leaveArmed = false;
  /** Leaving costs the attempt, so it takes two taps. */
  function leaveEncore(): void {
    if (!encore) return;
    if (leaveArmed) {
      leaveArmed = false;
      encore.close();
      return;
    }
    leaveArmed = true;
    window.setTimeout(() => (leaveArmed = false), HINT_MS);
    flashHint('Tap Leave again to give up this Encore.');
  }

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
    letter: () => (encoreOn() ? leaveEncore() : letter.open(false)), // the Letter plaque reads Leave while an Encore is on
    checklist: () => checklist.open(),
    board: () => sheet.open('board'),
    results: () => sheet.open('score'),
    flourish: () => modebar.openDecor(),
    finishBlocked: () => flashHint('It has to run true first. Press Run to test it.'),
  }, parFor(init.challenge), workshopOf(init.challenge), init.preview === true);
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
  const checklist = createChecklist(skins, init.challenge, () => apply());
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

  const encoreCard = encore ? createEncoreCard(skins, init, encore, () => sheet.open('board')) : null;

  const rootEl = h('div', 'gf-root', hud.el, coach.el, townsfolk.el, modebar.el, letter.el, checklist.el, ...(encoreCard ? [encoreCard.el] : []), sheet.el);
  root.append(rootEl);

  /** The state the HUD draws: once the letter is dismissed, a stalled `letter` phase counts as the first working phase. */
  function apply(): void {
    const shown: RaceState = state.phase === 'letter' && letterSeen ? { ...state, phase: 'diagnose' } : state;
    hud.render(shown, { sending, hintOverride });
    letter.setRan(state.ran === true);
    const shownMs = displayMs(state, receivedAt, performance.now());
    hud.setClock(shownMs);
    checklist.setClock(formatTime(shownMs));
    sheet.setState(state);
    modebar.setState(state);
    townsfolk.setState(encoreOn() ? { ...state, phase: 'finished' } : state); // the day's tip is about the day's fault, not an Encore's
    const playing = shown.phase === 'diagnose' || shown.phase === 'fixing' || shown.phase === 'runsTrue';
    // The coach marks teach the repair ("find the part that is wrong"); a Grand Build has the plaque and the hint line for that.
    if (letterSeen && playing && !letter.isOpen() && !checklist.isOpen() && !sheet.isOpen() && init.challenge.grand === undefined && !encoreOn()) coach.start();
    coach.observe(state);
  }

  function onState(s: RaceState): void {
    // A note about the old situation ("it has to run true first") must not outlive it.
    if (s.phase !== state.phase || s.status !== state.status) hintOverride = null;
    state = s;
    receivedAt = performance.now();
    if (!letterSeen && !letter.isOpen() && s.phase !== 'loading' && s.phase !== 'finished') letter.open(true);
    apply();
    const finished = s.phase === 'finished' && s.card !== undefined && s.stage?.label === undefined; // an Encore's own end has its own card
    if (finished && !wasFinished) {
      checklist.close(); // the results come first
      sheet.open('score');
    }
    if (wasFinished && s.phase !== 'finished' && !encoreOn()) checklist.reset(); // Practice again: a new go starts with a clean list (an Encore keeps the day's list)
    wasFinished = finished;
  }

  const offNote = onConditionNote(flashHint); // a workshop condition said no (the lamp is spent, the Helper is out, the key is stiff)
  const off = ctrl.onState(onState);
  apply();
  const tick = window.setInterval(() => {
    if (!document.hidden) {
      const now = displayMs(state, receivedAt, performance.now());
      hud.setClock(now);
      checklist.setClock(formatTime(now));
    }
  }, CLOCK_TICK_MS);

  return {
    pushBoard: (rows, live) => sheet.pushBoard(rows, live),
    openBoard: () => sheet.open('board'),
    open: (tab) => sheet.open(tab),
    setWind: (units, max, byHand) => hud.setWind(units, max, byHand),
    openChecklist: () => {
      if (state.phase === 'loading' || state.phase === 'finished' || letter.isOpen()) return; // never over the opening letter or the results
      checklist.open();
    },
    checklistView: () => checklist.view(),
    onChecklist: (cb) => checklist.onChange(cb),
    dispose() {
      off();
      offNote();
      window.clearInterval(tick);
      window.clearTimeout(hintTimer);
      sheet.dispose();
      checklist.dispose();
      encoreCard?.dispose();
      modebar.dispose();
      townsfolk.dispose();
      coach.dispose();
      skins.dispose();
      rootEl.remove();
    },
  };
}
