import type { GazetteData, InitResponse } from '../../src/shared/api';

/** A Gazette with every P0 honour filled in. Names are plain Reddit-style names. */
export const GAZETTE: GazetteData = {
  day: '2026-12-08',
  machine: 'windmill',
  racers: 12,
  podium: [
    { rank: 1, name: 'cogsworth', total: 742, ms: 41_234 },
    { rank: 2, name: 'tinkerella', total: 701, ms: 52_900 },
    { rank: 3, name: 'brass_owl', total: 688, ms: 63_100 },
  ],
  fastestHands: { name: 'cogsworth', value: 38_400 },
  truestTick: { name: 'tinkerella', value: 148 },
  streaks: [
    { name: 'brass_owl', value: 12 },
    { name: 'cogsworth', value: 1 },
  ],
  townTeaser: 'The Bakery chimney is warm again. Something in the Belfry stirs.',
};

/** A race post for today, logged in, with a few finishers. */
export const INIT: InitResponse = {
  today: '2026-12-08',
  postDay: '2026-12-08',
  postKind: 'race',
  challenge: {
    day: '2026-12-08',
    seasonDay: 12,
    machine: 'music_box',
    letter: { sender: 'Mabel the Baker', message: 'My music box plays for a moment and then goes quiet. Could you take a look at it?' },
    faultySocket: 'spring',
    faultyPartId: 'spring_worn_brass',
    unlocked: ['spring'],
    tray: [{ partId: 'spring_standard_brass', quantity: 1 }],
    symptom: { kind: 'short_runtime', seconds: 1.5 },
  },
  user: { name: 'cogsworth', rankedDone: false, streak: 3, best: 742, flairOn: false },
  live: { racers: 12, bestMs: 41_000 },
  board: [],
};
