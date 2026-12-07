// Saltwind's letters, in the voice of the Tockton ones (src/shared/race/letters.ts): authored text only, never user input, no links, no digits, no real people.
// Keyed by machine id and by how the machine misbehaves, so the words always agree with what the machine does. The race core reads them beside the
// Tockton letters (`matching` in letters.ts), so a Saltwind fault is offered only because someone wrote about it.
// Story: a harbour town whose lighthouse and winches stopped the night the tide clock stopped. `fast` runs too quickly, `slow` too slowly, `short` stops after a moment.

export interface TownLetter {
  readonly machine: string;
  readonly tone: 'fast' | 'slow' | 'short';
  readonly sender: string;
  readonly message: string;
}

export const SALTWIND_LETTERS: readonly TownLetter[] = [
  // The Winch
  { machine: 'winch', tone: 'fast', sender: 'Harbour master', message: 'The winch hauls the crates up so fast they swing like pendulums and spill across the quay. Since the tide clock stopped nothing keeps its pace. Could you steady it?' },
  { machine: 'winch', tone: 'fast', sender: 'Dockhand', message: 'The winch whips the nets up to the beam before we have hooked them, and the whole quay ducks. Could you take the hurry out of its drum?' },
  { machine: 'winch', tone: 'slow', sender: 'Harbour master', message: 'The winch creeps, one slow turn at a time, and the fishing boats queue to the end of the quay while the tide slips away. Could you hurry it along?' },
  { machine: 'winch', tone: 'slow', sender: 'Net-mender', message: 'The winch is slower than my mending, and I am slow. The catch sits in the sun and the gulls grow bold. Could you wake the drum?' },
  { machine: 'winch', tone: 'slow', sender: 'Ferryman', message: 'I wait at the foot of the winch with the passengers’ trunks, and the rope inches upward like a sleepy snail. Could you give it back its stride?' },
  { machine: 'winch', tone: 'short', sender: 'Harbour master', message: 'The winch lifts one load, groans, and stops with the crate hanging over the water. Something inside must be worn down. Could you find it?' },
  { machine: 'winch', tone: 'short', sender: 'Fishmonger', message: 'A few turns of the winch and it gives up, always with my best crate swinging in the air. Could you see what has gone tired?' },
  // The Lighthouse
  { machine: 'lighthouse', tone: 'fast', sender: 'Lighthouse keeper', message: 'The lamp spins so fast it is only a blur, and the boats cannot read the light. Since the tide clock stopped, nothing keeps its time. Could you slow it down?' },
  { machine: 'lighthouse', tone: 'fast', sender: 'Pilot', message: 'The beam whirls like a wheel in a gale and I lose the channel in the flicker. Could you settle it to a steady sweep?' },
  { machine: 'lighthouse', tone: 'slow', sender: 'Lighthouse keeper', message: 'The beam crawls across the bay so slowly that the dark between sweeps is longer than a long breath. The boats feel their way in. Could you quicken it?' },
  { machine: 'lighthouse', tone: 'slow', sender: 'Ferryman', message: 'The light turns as slowly as the tide used to, and my boat sits out in the fog waiting for it to come round. Could you hurry the lamp?' },
  { machine: 'lighthouse', tone: 'slow', sender: 'Net-mender', message: 'From my window the lighthouse beam moves like a sleepy cat’s tail. The little boats cannot tell where the rocks are. Could you wake it up?' },
  { machine: 'lighthouse', tone: 'short', sender: 'Lighthouse keeper', message: 'The lamp turns a few times and sighs out, and I climb all those stairs for nothing. Could you find out what wears down so soon?' },
  { machine: 'lighthouse', tone: 'short', sender: 'Harbour master', message: 'The lighthouse blinks twice and goes dark, just as the evening boats come round the point. Could you find what has tired?' },
];
