// The race's side of the workshop conditions (shared/race/conditions.ts): the lens's budget under Low lamp, and the short lines the bench and the controller
// ask the panels to flash when a condition refuses something (the lamp is spent, the Helper is out, the key took up the slack). No DOM, no 3D: the rules
// themselves are `rulesOf`; this file only keeps the count and the words.

import type { ConditionId } from '../../shared/race';
import { rulesOf } from '../../shared/race';

export const LAMP_SPENT_NOTE = 'The lamp is spent: no more looks through the lens today.';
export const HELPER_OUT_NOTE = 'The Helper is out today. This one is yours to work out.';
export const STIFF_NOTE = 'The key is stiff: that turn only took up the slack.';

type Listener = (text: string) => void;
const listeners = new Set<Listener>();

/** Hears a line a condition wants said (`mountRaceUi` shows it on the hint slip). Returns the unsubscribe. */
export function onConditionNote(cb: Listener): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/** Says a line to every panel that listens. */
export const noteCondition = (text: string): void => listeners.forEach((cb) => cb(text));

/**
 * The X-ray lens's budget for one go: Low lamp lets it be switched on once, any other day as often as the player likes. A use is counted when the lens really
 * comes on (`lit`), so a switch-on that was refused, or asked for twice before the bench drew a frame, costs nothing.
 */
export class Lamp {
  private used = 0;
  private readonly uses: number;

  constructor(condition: ConditionId | undefined) {
    this.uses = rulesOf(condition).xrayUses;
  }

  /** True when the budget is finite and every use has been made. */
  get spent(): boolean {
    return this.used >= this.uses;
  }

  /** True when the budget is finite: only then does the lens need a gate. */
  get limited(): boolean {
    return Number.isFinite(this.uses);
  }

  /** May the lens go to `on`, given that it is `wasOn` now? Turning it off, or leaving it on, always may; a new switch-on may while a use is left. Says so when it may not. */
  permits(on: boolean, wasOn: boolean): boolean {
    if (!on || wasOn || !this.spent) return true;
    noteCondition(LAMP_SPENT_NOTE);
    return false;
  }

  /** The lens came on: one use. */
  lit(): void {
    this.used++;
  }

  /** Another go: the lamp is full again. */
  reset(): void {
    this.used = 0;
  }
}
