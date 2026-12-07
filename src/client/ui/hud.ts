// The HUD: the clock and the mode chip and two plaques along the top, a hint slip, the logged-out banner, and the four medallions
// (Run, X-ray, Helper, Finish) in the thumb zone. It owns no state: `render` paints a `RaceState` and the callbacks do the rest.

import type { ConditionDef } from '../../shared/race';
import { HELPER_OUT_NOTE, LAMP_SPENT_NOTE, noteCondition } from '../game/conditions';
import type { RaceState } from '../game/race';
import { createConditionChip } from './conditions';
import { controlStates, formatTime, phaseHint, stagePlaque, type ControlStates } from './format';
import { button, h, setEnabled, type Skins } from './dom';
import { createMedalPill } from './medal-ui';
import type { MedallionGlyph } from './paint-dom';
import { createWindDial } from './wind';

export type ControlId = keyof ControlStates;

const CONTROLS: readonly { id: ControlId; glyph: MedallionGlyph; label: string; aria: string }[] = [
  { id: 'run', glyph: 'repair', label: 'Run', aria: 'Run the machine' },
  { id: 'xray', glyph: 'lens', label: 'X-ray', aria: 'X-ray lens' },
  { id: 'helper', glyph: 'helper', label: 'Helper', aria: 'Ask the Helper for a hint' },
  { id: 'finish', glyph: 'gift', label: 'Finish', aria: 'Finish and send your time' },
];

export interface HudActions {
  press(id: ControlId): void;
  letter(): void;
  /** Opens the full-screen repair checklist (the Letter's neighbour: it never starts or stops the clock). */
  checklist(): void;
  board(): void;
  results(): void;
  /** Opens the flourish tray (only offered when the controller can arm decor). */
  flourish(): void;
  /** True when a tap on Finish should explain why it is off. */
  finishBlocked(): void;
}

export interface Hud {
  el: HTMLElement;
  /** The buttons by id, for the coach marks to point at. */
  controls: Record<ControlId, HTMLButtonElement>;
  render(s: RaceState, o: { sending: boolean; hintOverride: string | null }): void;
  setClock(ms: number): void;
  /** Shows or hides the logged-out banner. */
  setBanner(show: boolean): void;
  /** The key has been turned `units` of `max` times; `byHand` is false for a machine with no key to turn (the dial is hidden). */
  setWind(units: number, max: number, byHand: boolean): void;
}

/** `preview` is true on a moderator's Grand Build preview post: the tag reads Preview in place of Practice. `par` is the day's par time in milliseconds: the HUD shows it as a chip and keeps a medallion beside the clock that drops from Gold to Silver to Bronze as the clock passes it.
 *  `workshop` is the day's condition: every repair day has one (Monday's is the gentle Fair weather), and it gets a chip beside the Ranked or Practice tag that says what it does when it is tapped. */
export function createHud(skins: Skins, loggedIn: boolean, canDecor: boolean, act: HudActions, par?: number, workshop?: ConditionDef, preview = false): Hud {
  // ---- top bar
  const clock = h('span', 'gf-clock-time', '0:00');
  const clockBox = h('div', 'gf-clock', clock);
  clockBox.setAttribute('role', 'timer');
  clockBox.setAttribute('aria-label', 'Elapsed time');
  const chip = h('span', 'gf-chip', '');
  const medalPill = par === undefined ? null : createMedalPill(par);
  const parChip = par === undefined ? null : h('span', 'gf-chip gf-chip--par', `Par ${formatTime(par)}`);
  const letterBtn = button('gf-small', 'Letter', act.letter);
  const checklistBtn = button('gf-small', 'Checklist', act.checklist);
  const boardBtn = button('gf-small', 'Board', act.board);
  const resultsBtn = button('gf-small', 'Results', act.results);
  resultsBtn.hidden = true;
  for (const b of [letterBtn, checklistBtn, boardBtn, resultsBtn]) skins.plaque(b);
  const cond = workshop?.id ? createConditionChip(workshop) : null;
  const top = h('header', 'gf-top', h('div', 'gf-top-left', h('div', 'gf-clockrow', clockBox, medalPill?.el), h('div', 'gf-chips', chip, parChip, cond?.el)), h('div', 'gf-top-right', letterBtn, checklistBtn, resultsBtn, boardBtn));

  // ---- hint and banner
  const hintText = h('span', '', '');
  // A Sunday Grand Build's stage plaque ("Stage 3 of 7: the comb" and a pip for each stage) heads the hint slip, so the two never need more room than the slip had.
  const stageName = h('b', 'gf-stage-name', '');
  const stagePips = h('span', 'gf-pips', '');
  stagePips.setAttribute('aria-hidden', 'true');
  const stageRow = h('span', 'gf-stage', stageName, stagePips);
  stageRow.hidden = true;
  const hint = h('p', 'gf-hint slip', stageRow, hintText);
  hint.setAttribute('role', 'status');
  const flourishBtn = button('gf-small', 'Add a flourish', act.flourish);
  skins.plaque(flourishBtn);
  const extras = h('div', 'gf-extras', flourishBtn);
  extras.hidden = true;
  const bannerText = h('p', '', 'Signed out: this run is for practice. Log in to Reddit to rank your time.');
  const banner = h('div', 'gf-banner slip slip--warn', bannerText, button('gf-link', 'Hide', () => (banner.hidden = true)));
  banner.hidden = loggedIn;

  // ---- dock
  const controls = {} as Record<ControlId, HTMLButtonElement>;
  const repaints = {} as Record<ControlId, () => void>;
  const wraps: HTMLElement[] = [];
  let xrayOn = false;
  let lampSpent = false;
  for (const c of CONTROLS) {
    // A tap on a medallion the day's condition has switched off says why (the Helper is out, the lamp is spent); the Finish medallion says what it waits for.
    const blocked =
      c.id === 'finish' ? act.finishBlocked : c.id === 'helper' && workshop?.id === 'no_helper' ? () => noteCondition(HELPER_OUT_NOTE) : c.id === 'xray' ? () => void (lampSpent && noteCondition(LAMP_SPENT_NOTE)) : undefined;
    const b = button('gf-medal', '', () => act.press(c.id), blocked);
    b.setAttribute('aria-label', c.aria);
    if (c.id === 'xray') b.setAttribute('aria-pressed', 'false');
    repaints[c.id] = skins.medallion(b, c.glyph, () => c.id === 'xray' && xrayOn);
    controls[c.id] = b;
    const wrap = h('div', `gf-ctl gf-ctl--${c.id}`, b, h('span', 'gf-cap', c.label));
    wraps.push(wrap);
  }
  const dock = h('div', 'gf-dock', ...wraps);
  const dial = createWindDial();
  // The dial says what to do with the key, so it waits until the diagnosis is over (or the key has been turned already).
  let phase: RaceState['phase'] = 'loading';
  let wound = 0;
  /** A Grand Build still has parts to place: the key is not in the machine yet, so there is nothing to wind. */
  let building = false;
  const syncDial = (): void => {
    dial.el.classList.toggle('is-off', building || phase === 'finished' || phase === 'loading' || phase === 'letter' || (phase === 'diagnose' && wound === 0));
  };

  // On a phone held upright the flourish plaque stands beside the hint slip, in the band the bench keeps clear; elsewhere the row is no box at all (`display: contents`).
  const hintRow = h('div', 'gf-hintrow', hint, extras);
  const el = h('div', 'gf-hud', top, banner, hintRow, dial.el, dock);

  return {
    el,
    controls,
    setBanner(show) {
      banner.hidden = !show;
    },
    setWind(units, max, byHand) {
      wound = units;
      dial.set(units, max, byHand);
      syncDial();
    },
    setClock(ms) {
      const t = formatTime(ms);
      if (clock.textContent !== t) clock.textContent = t;
      medalPill?.setTime(ms);
    },
    render(s, o) {
      const finished = s.phase === 'finished';
      lampSpent = s.lampSpent === true && !s.xray;
      chip.textContent = s.ranked ? 'Ranked' : preview ? 'Preview' : 'Practice';
      chip.classList.toggle('gf-chip--ranked', s.ranked);
      medalPill?.settle(finished ? (s.card?.medal ?? null) : null);
      const hnt = phaseHint(s);
      hintText.textContent = o.hintOverride ?? hnt.text;
      stageRow.hidden = !s.stage;
      building = !!s.stage && !s.stage.complete;
      hint.classList.toggle('has-stage', !!s.stage);
      if (s.stage) {
        stageName.textContent = stagePlaque(s.stage);
        while (stagePips.children.length < s.stage.pips.length) stagePips.append(h('i', 'gf-pip'));
        s.stage.pips.forEach((pip, i) => ((stagePips.children[i] as HTMLElement).className = `gf-pip is-${pip}`));
      }
      hint.classList.toggle('slip--good', !o.hintOverride && hnt.tone === 'good');
      hint.classList.toggle('slip--warn', !!o.hintOverride || hnt.tone === 'warn');
      // An Encore (its stage plaque carries a label) has no letter to read and no time to send: the Letter plaque becomes Leave, and Finish steps aside.
      const encore = s.stage?.label !== undefined;
      letterBtn.textContent = encore ? 'Leave' : 'Letter';
      letterBtn.hidden = finished;
      checklistBtn.hidden = finished; // the repair is done: the steps are of no more use, and the Results plaque takes the place
      resultsBtn.hidden = !finished;
      if (controls.finish.parentElement) controls.finish.parentElement.hidden = encore;
      dock.hidden = finished;
      // Flourishes are sent with the finish, so they are offered once the machine runs true and until the time is sent.
      extras.hidden = !(canDecor && s.phase === 'runsTrue' && !encore);
      const set = Object.keys(s.decor ?? {}).length;
      flourishBtn.textContent = set > 0 ? `Flourishes (${set})` : 'Add a flourish';
      phase = s.phase;
      syncDial();
      const on = controlStates(s, o.sending);
      for (const c of CONTROLS) {
        setEnabled(controls[c.id], on[c.id]);
      }
      controls.finish.parentElement?.classList.toggle('is-ready', on.finish);
      controls.xray.setAttribute('aria-pressed', String(s.xray));
      if (xrayOn !== s.xray) {
        xrayOn = s.xray;
        repaints.xray();
      }
    },
  };
}
