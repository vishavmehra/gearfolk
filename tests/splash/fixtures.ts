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

/** A Gazette with every P1 and P2 section filled in, a Saturday edition (so it carries the weekend duel and the Saboteur credit). */
export const RICH_GAZETTE: GazetteData = {
  ...GAZETTE,
  day: '2026-12-12',
  machine: 'music_box',
  racers: 41,
  podium: [
    { rank: 1, name: 'cogsworth', total: 842, ms: 41_234 },
    { rank: 2, name: 'tinkerella', total: 801, ms: 52_900 },
    { rank: 3, name: 'brass_owl', total: 788, ms: 63_100 },
  ],
  solutions: [
    { partId: 'gear_spur_22_m1_brass', share: 0.18, class: 'near' },
    { partId: 'gear_spur_20_m1_brass', share: 0.71, class: 'exact' },
    { partId: 'gear_spur_24_m1_brass', share: 0.11, class: 'wrong' },
  ],
  rareBuild: { name: 'brass_owl', value: 3 },
  rareFinders: ['brass_owl', 'tinkerella'],
  guilds: [
    { guild: 'brass', score: 790, members: 9, rank: 2 },
    { guild: 'teal', score: 812, members: 12, rank: 1 },
    { guild: 'walnut', score: 640, members: 1, rank: 3 },
  ],
  cup: {
    week: '2026-W50',
    standings: [
      { guild: 'brass', total: 2100 },
      { guild: 'teal', total: 2410 },
    ],
    crowned: 'walnut',
  },
  duel: { weekend: '2026-12-12', a: 'teal', b: 'brass', scoreA: 812, scoreB: 790 },
  ribbonsPodium: [
    { name: 'tinkerella', value: 7 },
    { name: 'cogsworth', value: 1 },
  ],
  badges: [
    { badge: 'champion', name: 'cogsworth' },
    { badge: 'truest', name: 'tinkerella' },
  ],
  snoovatars: { cogsworth: 'https://i.redd.it/snoovatar/avatars/cogsworth.png', tinkerella: null },
  saboteur: { credit: 'brass_owl', machine: 'music_box', votes: 14 },
};
