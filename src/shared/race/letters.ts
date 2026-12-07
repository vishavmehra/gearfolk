// The townsfolk's letters, one voice per machine and per way it can be wrong (authored text only, never user input; no names of real people,
// no links). The generator picks the letter that matches the fault's tone, so the words always agree with what the machine does.

import { SALTWIND_LETTERS } from '../content/saltwind-letters';
import type { MachineId } from '../game/content';

/** How the machine misbehaves: `fast` runs too quickly, `slow` too slowly, `short` stops after a moment. */
export type Tone = 'fast' | 'slow' | 'short';

interface RaceLetter {
  readonly machine: MachineId;
  readonly tone: Tone;
  readonly sender: string;
  readonly message: string;
}

export const RACE_LETTERS: readonly RaceLetter[] = [
  { machine: 'music_box', tone: 'fast', sender: 'Mira', message: 'The little tune is galloping tonight, every note tripping over the next. Grandmother would have laughed, but I cannot hum along. Could you slow it to its proper step?' },
  { machine: 'music_box', tone: 'slow', sender: 'Mira', message: 'The music box plays right through now, but the tune drags, as if it were humming in its sleep. Could you wake it a little?' },
  { machine: 'music_box', tone: 'short', sender: 'Mira', message: 'It plays, but only for a breath, and then it sighs and stops. Is something worn out inside?' },
  { machine: 'carousel', tone: 'fast', sender: 'Schoolteacher', message: 'The carousel spins so fast the horses are a blur and the children are too dizzy to cheer. Could you take the hurry out of it?' },
  { machine: 'carousel', tone: 'slow', sender: 'Schoolteacher', message: 'The horses creep round the carousel like snails at a picnic, and the little ones have started to nap on them. Could you wake it up?' },
  { machine: 'carousel', tone: 'short', sender: 'Schoolteacher', message: 'The carousel gives one lovely turn and then simply stops, right when the music swells. Could you find out why it tires so soon?' },
  { machine: 'windmill', tone: 'fast', sender: 'Otto', message: 'The windmill spins like it is late for something! Flour everywhere, and the loaves come out like bricks. Something is not right inside.' },
  { machine: 'windmill', tone: 'slow', sender: 'Otto', message: 'The sails turn, but the millstone only crawls. A spoonful of flour an hour! Something inside must be too small.' },
  { machine: 'clock_tower', tone: 'fast', sender: 'Theatre keeper', message: 'The clock tower is chasing the evening, and the theatre doors open before the actors are ready. Could you calm its pace?' },
  { machine: 'clock_tower', tone: 'slow', sender: 'Theatre keeper', message: 'The clock tower ticks so slowly that the curtain is always late and the audience falls asleep in the stalls. Could you hurry it along?' },
  { machine: 'clock_tower', tone: 'short', sender: 'Theatre keeper', message: 'The clock tower chimes a few times and falls silent, and the theatre doors sulk shut again. Could you find what is wearing out?' },
  { machine: 'well', tone: 'fast', sender: 'Gardener', message: 'The fountain gushes in great angry bursts and soaks every planter on the street. Could you gentle it down?' },
  { machine: 'well', tone: 'slow', sender: 'Gardener', message: 'The pump only dribbles, one drop at a time, and the planters are drooping. Could you help the water along?' },
  { machine: 'well', tone: 'short', sender: 'Gardener', message: 'The fountain sputters for a moment, then the water stops, and the planters are thirstier than before. Something gives out too soon.' },
  { machine: 'belfry', tone: 'fast', sender: 'Bell-ringer', message: 'The weathervane spins like a top and the bell can hardly keep up with it. Could you steady the whole thing?' },
  { machine: 'belfry', tone: 'slow', sender: 'Bell-ringer', message: 'The weathervane has gone as slow as the tide, and the bell rings late, if at all. Could you quicken it?' },
  { machine: 'belfry', tone: 'short', sender: 'Bell-ringer', message: 'The bell stirs once, the vane turns a few degrees, and everything stops. Could you see what has gone tired?' },
];

/** Every town's letters. Tockton's are `RACE_LETTERS`; Saltwind's are keyed by their own machine ids (content/saltwind-letters.ts). */
const matching = (machine: MachineId, tone: Tone): Array<{ sender: string; message: string }> =>
  [...RACE_LETTERS, ...SALTWIND_LETTERS].filter((l) => l.machine === machine && l.tone === tone);

/** True when the machine has a letter for this tone: a fault nobody can write about is never offered. */
export const hasLetter = (machine: MachineId, tone: Tone): boolean => matching(machine, tone).length > 0;

/** The letter for a machine and tone; `rng` picks among several. Throws when there is none (check `hasLetter` first). */
export function letterFor(machine: MachineId, tone: Tone, rng: () => number): { sender: string; message: string } {
  const pool = matching(machine, tone);
  if (pool.length === 0) throw new Error(`race core: no letter for ${machine} (${tone})`);
  const { sender, message } = pool[Math.floor(rng() * pool.length)];
  return { sender, message };
}
