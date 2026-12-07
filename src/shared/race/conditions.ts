// Workshop conditions: each repair day may carry one modifier from a short fixed list, and the day alone picks it (a pure function of the UTC day, so every
// player, the server, the client and a test agree). The week ramps up: Monday is Fair weather (none), Tuesday brings a mild one and Saturday the hardest;
// Sunday is the Grand Build and never carries one. A condition is enforced by the race (the tray the generator serves, the lens, the Helper, the key, the
// readout) and pays a small fixed bonus on the score card, so a harder day is worth more. Pure: no DOM, no clock, no randomness but the day's seed.

import { MAX_WIND_UNITS } from '../sim/constants';
import type { Challenge, DayKey } from '../api';
import { dayNumber } from '../game/date';
import { fnv1a } from './seed';

/** The conditions a day can carry, mildest first. Painted names and copy are in `CONDITIONS`. */
export const CONDITION_IDS = ['stiff_key', 'fog', 'crowded_tray', 'low_lamp', 'no_helper'] as const;
export type ConditionId = (typeof CONDITION_IDS)[number];

/** Whether `v` is one of the ids above. */
export const isConditionId = (v: unknown): v is ConditionId => typeof v === 'string' && (CONDITION_IDS as readonly string[]).includes(v);

/** What a condition looks like to a player: its painted name, a postscript in the voice of the day's letter, the rule in plain words, and its bonus. */
export interface ConditionDef {
  /** Absent on Fair weather, which is no condition. */
  readonly id?: ConditionId;
  /** The name painted on the plaque. */
  readonly name: string;
  /** One line, a postscript in the letter writer's voice. Authored text, no links. */
  readonly flavour: string;
  /** The rule in plain words: what the chip explains when it is tapped. */
  readonly rule: string;
  /** Points added to the score card. */
  readonly bonus: number;
  /** True when the condition leaves a Saboteur Saturday's community-designed fault and its proven tray exactly as designed. */
  readonly saboteurSafe: boolean;
}

/** What stands in the letter and on the splash in place of the symptom, under Fog on the glass, until the first Run. */
export const FOG_LINE = 'Fog on the glass: you will read the dial after your first Run.';

/** The turns the stiff key swallows before it bites: the dial reads `MAX_WIND_UNITS - STIFF_SLACK` at most, and every machine still runs on that. */
export const STIFF_SLACK = 2;
/** What the lens may be switched on for under Low lamp. */
export const LOW_LAMP_USES = 1;
/** The decoys a Crowded tray adds to the day's own. */
export const CROWDED_EXTRA = 2;

export const CONDITIONS: Readonly<Record<ConditionId, ConditionDef>> = {
  stiff_key: {
    id: 'stiff_key',
    name: 'Stiff key',
    flavour: 'P.S. The damp has got into the winding key: it will take two extra turns before it bites.',
    rule: `The key's first ${STIFF_SLACK} turns only take up the slack, so winding takes ${STIFF_SLACK} more turns. The dial counts to ${MAX_WIND_UNITS - STIFF_SLACK}.`,
    bonus: 10,
    saboteurSafe: true,
  },
  fog: {
    id: 'fog',
    name: 'Fog on the glass',
    flavour: 'P.S. There is fog on the glass today, and I cannot read the dial: you will know more once you have run it.',
    rule: 'The symptom readout stays hidden until your first Run.',
    bonus: 15,
    saboteurSafe: false, // it hides the very symptom the community's fault shows
  },
  crowded_tray: {
    id: 'crowded_tray',
    name: 'Crowded tray',
    flavour: 'P.S. The apprentices have tipped the spares drawer onto the bench, so mind what you pick up.',
    rule: `The tray holds ${CROWDED_EXTRA} extra decoy parts. Only one is the intended fix.`,
    bonus: 20,
    saboteurSafe: false, // it changes the tray the design was proven against
  },
  low_lamp: {
    id: 'low_lamp',
    name: 'Low lamp',
    flavour: 'P.S. The lamp is nearly out of oil: you will have one look through the lens, so make it count.',
    rule: `The X-ray lens can be switched on ${LOW_LAMP_USES === 1 ? 'once' : `${LOW_LAMP_USES} times`} today.`,
    bonus: 25,
    saboteurSafe: true,
  },
  no_helper: {
    id: 'no_helper',
    name: 'The helper is out',
    flavour: 'P.S. The Helper has gone to market, so this one is yours to work out alone.',
    rule: 'The Helper button is off for the day.',
    bonus: 30,
    saboteurSafe: true,
  },
};

/** Monday, and any repair day that no condition was picked for (it is shown only on a Monday). Not a condition: no id, no bonus. */
export const FAIR_WEATHER: ConditionDef = {
  name: 'Fair weather',
  flavour: 'P.S. Clear glass, a full lamp and the Helper by the door: a gentle start to the week.',
  rule: 'No condition today. Everything works as usual.',
  bonus: 0,
  saboteurSafe: true,
};

/**
 * Which conditions each UTC weekday (0 is Sunday) may carry, mildest week-start to hardest week-end. Monday and Sunday carry none: Monday is Fair weather,
 * Sunday the Grand Build. The mean bonus rises every day from Tuesday (12.5) to Saturday (27.5).
 */
const RAMP: Readonly<Record<number, readonly ConditionId[]>> = {
  0: [],
  1: [],
  2: ['stiff_key', 'fog'],
  3: ['fog', 'stiff_key', 'crowded_tray'],
  4: ['crowded_tray', 'fog', 'no_helper'],
  5: ['crowded_tray', 'no_helper', 'low_lamp'],
  6: ['low_lamp', 'no_helper'],
};

/** The UTC weekday of a day, 0 for Sunday. */
export const weekdayOf = (day: DayKey): number => new Date(dayNumber(day) * 86_400_000).getUTCDay();

/** The conditions a weekday may carry (a copy). */
export const rampOf = (weekday: number): ConditionId[] => [...(RAMP[weekday] ?? [])];

export interface ConditionOptions {
  /** True for a Saboteur Saturday's design: only conditions that leave the design as proven. */
  readonly saboteur?: boolean;
  /** Conditions the day's machine or tray cannot honour (a machine with no key to wind, a tray with no spare parts to add): never picked. */
  readonly exclude?: readonly ConditionId[];
}

/**
 * The condition `day` carries, or undefined for none (Monday, Sunday, or when nothing on the day's list can be honoured). The same day always gives the
 * same answer, and nothing a client sends can change it. `day` must be a real `YYYY-MM-DD` (a `RangeError` otherwise).
 */
export function conditionFor(day: DayKey, { saboteur = false, exclude = [] }: ConditionOptions = {}): ConditionId | undefined {
  const list = rampOf(weekdayOf(day)).filter((id) => !exclude.includes(id) && (!saboteur || CONDITIONS[id].saboteurSafe));
  return list.length === 0 ? undefined : list[fnv1a(`gearfolk-workshop|${day}`) % list.length];
}

/** What the lens, the Helper, the key and the readout do under a condition (none: everything works as usual). */
export interface ConditionRules {
  /** How many times the X-ray lens may be switched on. */
  readonly xrayUses: number;
  /** False when the Helper is off. */
  readonly helper: boolean;
  /** Turns the key swallows before it bites. */
  readonly windSlack: number;
  /** True when the symptom readout waits for the first Run. */
  readonly fog: boolean;
  /** Decoys added to the day's tray. */
  readonly extraDecoys: number;
}

export function rulesOf(condition: ConditionId | undefined): ConditionRules {
  return {
    xrayUses: condition === 'low_lamp' ? LOW_LAMP_USES : Number.POSITIVE_INFINITY,
    helper: condition !== 'no_helper',
    windSlack: condition === 'stiff_key' ? STIFF_SLACK : 0,
    fog: condition === 'fog',
    extraDecoys: condition === 'crowded_tray' ? CROWDED_EXTRA : 0,
  };
}

/** The wind units the solver sees for a key turned `raw` units: the slack comes off first. Never below 0 and never above what the dial counts to. */
export const windThrough = (raw: number, slack: number): number => Math.max(0, Math.min(Math.trunc(raw) || 0, MAX_WIND_UNITS) - slack);

/** The points a condition adds to the card (0 for none). */
export const conditionBonus = (condition: ConditionId | undefined): number => (condition ? CONDITIONS[condition].bonus : 0);

/**
 * What a day's plaque shows: the challenge's condition, or Fair weather on a Monday that has none. Undefined on a Grand Build and on any other day without
 * a condition (nothing to show).
 */
export function workshopOf(challenge: Pick<Challenge, 'day' | 'condition' | 'grand'>): ConditionDef | undefined {
  if (challenge.grand) return undefined;
  if (challenge.condition) return CONDITIONS[challenge.condition];
  return weekdayOf(challenge.day) === 1 ? FAIR_WEATHER : undefined;
}
