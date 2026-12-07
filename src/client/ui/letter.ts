// The letter card: today's symptom letter on cream paper, over a scrim. Shown when the race opens and again from the HUD's Letter plaque.

import type { Challenge } from '../../shared/api';
import { GRAND_TASK, parFor, workshopOf } from '../../shared/race';
import { FOG_LINE } from '../../shared/race/conditions';
import { DEFAULT_TOWN, townName, townOf } from '../../shared/content/towns';
import { conditionPlaque } from './conditions';
import { MACHINE_TITLES, symptomLine } from './format';
import { createParLedger } from './medal-ui';
import { button, h, PAPER_INSET, type Skins } from './dom';

export interface LetterCard {
  el: HTMLElement;
  /** `first` is the opening read (the button begins the repair, or the build on a Sunday); otherwise it is a re-read (the button returns to the bench). */
  open(first: boolean): void;
  /** Fog on the glass: the symptom stays under the fog until a Run has been pressed on this go; any other day it changes nothing. */
  setRan(ran: boolean): void;
  close(): void;
  isOpen(): boolean;
}

/** `credit` is the designer's name on a Saboteur Saturday: the letter says whose fault this is (P2). */
export function createLetter(skins: Skins, challenge: Challenge, onBegin: () => void, onClosed: () => void, credit?: string, town?: unknown): LetterCard {
  const { sender, message } = challenge.letter;
  const grand = challenge.grand !== undefined;
  const beginWords = grand ? 'Begin the build' : 'Begin the repair';
  const begin = button('gf-primary', beginWords, () => {
    const first = begin.dataset.first === '1';
    card.close();
    if (first) onBegin();
  });
  skins.plaque(begin);

  const workshop = workshopOf(challenge);
  const fog = challenge.condition === 'fog' && !grand;
  const noticed = h('p', 'gf-symptom');
  const paintNoticed = (ran: boolean): void => noticed.replaceChildren(h('strong', '', 'What you will notice. '), fog && !ran ? FOG_LINE : symptomLine(challenge.symptom));
  paintNoticed(false);

  const body = h(
    'div',
    'gf-content',
    h('p', 'gf-eyebrow', grand ? `Grand Build Sunday, ${MACHINE_TITLES[challenge.machine]}` : `Repair no. ${challenge.seasonDay}, ${MACHINE_TITLES[challenge.machine] ?? 'the machine'}${townOf(town) === DEFAULT_TOWN ? '' : ` of ${townName(town)}`}`),
    h('h2', 'gf-title', `A letter from ${sender}`),
    h('p', 'gf-letter-body', message),
    ...(workshop ? [conditionPlaque(workshop)] : []),
    grand ? h('p', 'gf-symptom', h('strong', '', 'The build. '), GRAND_TASK) : noticed,
    createParLedger(parFor(challenge)),
    ...(credit ? [h('p', 'gf-credit', `Saboteur Saturday: this fault was designed by u/${credit}.`)] : []),
    begin
  );
  const sheet = h('section', 'gf-card gf-letter', body);
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', `Letter from ${sender}`);
  sheet.tabIndex = -1;
  skins.paper(sheet, PAPER_INSET);

  const el = h('div', 'gf-overlay gf-overlay--center', sheet);
  el.hidden = true;

  const card: LetterCard = {
    el,
    open(first) {
      begin.dataset.first = first ? '1' : '0';
      begin.textContent = first ? beginWords : 'Back to the bench';
      el.hidden = false;
      sheet.focus({ preventScroll: true });
    },
    close() {
      if (el.hidden) return;
      el.hidden = true;
      onClosed();
    },
    isOpen: () => !el.hidden,
    setRan: paintNoticed,
  };
  return card;
}
