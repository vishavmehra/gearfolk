// The harbour's letters (Saltwind): one voice per machine and per way it can be wrong, in the same shape as the Tockton letters in letters.ts. Authored text
// only, never user input; no names of real people, no links.
import type { MachineId } from '../game/content';
import type { Tone } from './letters';

export interface SaltwindLetter {
  readonly machine: MachineId;
  readonly tone: Tone;
  readonly sender: string;
  readonly message: string;
}

export const SALTWIND_LETTERS: readonly SaltwindLetter[] = [
  { machine: 'winch', tone: 'fast', sender: 'Dockhand', message: 'The winch is snatching the crates up the quay so fast that the hook swings like a pendulum and the gulls have gone indoors. Could you gentle its pace?' },
  { machine: 'winch', tone: 'slow', sender: 'Dockhand', message: 'The winch crawls. By the time a crate has reached the rail, the tide has been and gone and the cheese has been eaten. Could you wake the drum up?' },
  { machine: 'winch', tone: 'short', sender: 'Dockhand', message: 'It winds the rope in for a heartbeat and then gives up, and the crate sits halfway to the sky, swinging. Is something inside worn out?' },
  { machine: 'lighthouse', tone: 'fast', sender: 'Keeper', message: 'The lamp is whirling like a top, and the ships say the beam looks like a fan at a summer fair. I cannot tell it from a thunderstorm. Could you steady it?' },
  { machine: 'lighthouse', tone: 'slow', sender: 'Keeper', message: 'The beam creeps round so slowly that the boats have to wait for it to find them. Fishermen are getting grumpy. Could you quicken it?' },
  { machine: 'lighthouse', tone: 'short', sender: 'Keeper', message: 'The lamp sweeps round once, flickers, and goes still, right when the fog comes in. Something has run out of breath in the works. Could you find what?' },
];
