// The Tinkerer's cabinet: the long-term goals. Every badge is authored here (id, name, a one-line hint in the town's voice, a tier); the server awards by id
// (`server/core/badges.ts`) and the client draws them from this table, so no text ever comes from a payload. These are not the one-day category badges of
// `lists.ts` (the champion, the fastest hands...): those are worn for a day, these are kept.

import type { DayKey } from './api';

/** How hard a badge is to earn: the rim of its medallion is brass (1), teal enamel (2) or lamp gilt (3). */
export type CabinetTier = 1 | 2 | 3;

export interface CabinetBadge {
  /** Stable id: the Redis field and the key of the API's `badges` map. Never rename one. */
  readonly id: string;
  readonly name: string;
  /** One line in the town's voice: what the badge is for, without the sums. Shown when a locked medallion is tapped. */
  readonly hint: string;
  readonly tier: CabinetTier;
}

/**
 * The cabinet, in the order it is laid out: the first steps, then the skill badges, then the town's own, then the great ones.
 * `medal-gold`, `clean-repair`, `encore`, `sharp-eye` and `great-clock` belong to features that are awarded where those features finish.
 */
export const CABINET_BADGES = [
  { id: 'first-repair', name: 'First Repair', hint: 'Somewhere in town a stopped clock is waiting for a new pair of hands.', tier: 1 },
  { id: 'week-streak', name: 'Seven Bells', hint: 'Seven mornings at the bench, one right after another.', tier: 2 },
  { id: 'swift-hands', name: 'Swift Hands', hint: 'A true repair in under half a minute. The mainspring barely notices you.', tier: 2 },
  { id: 'medal-gold', name: 'Gold Medal', hint: 'Beat the gold par time on the day, and the town pins a medal on you.', tier: 3 },
  { id: 'clean-repair', name: 'Spotless Bench', hint: 'Mend it with no X-ray, no Helper and no wrong Run. Just your own eyes.', tier: 2 },
  { id: 'sharp-eye', name: 'Sharp Eye', hint: 'Name the faulty part from the feed, before the box is even opened.', tier: 2 },
  { id: 'encore', name: 'Encore', hint: 'When the applause comes, stay for the encore, and finish it.', tier: 2 },
  { id: 'saltwind', name: 'Salt in the Gears', hint: 'Harbour clocks keep rougher time. Mend one by the water.', tier: 2 },
  { id: 'all-machines', name: 'Whole Town Humming', hint: 'Mend every machine the town has, and the whole place hums.', tier: 3 },
  { id: 'podium', name: 'Honour Roll', hint: 'Stand among the first three on a day when three or more raced.', tier: 2 },
  { id: 'grand-build', name: 'Master Builder', hint: 'On a Grand Build Sunday, raise a whole machine from the tray.', tier: 3 },
  { id: 'great-clock', name: 'Winder of the Great Clock', hint: 'Help the whole subreddit wind the Great Clock to a milestone.', tier: 3 },
  { id: 'guild-crown', name: 'Crown of the Cup', hint: 'Race for the guild that wins the week, and wear its crown.', tier: 3 },
  { id: 'saboteur-pick', name: "Saboteur's Pride", hint: 'The town chooses your wicked design for Saturday.', tier: 3 },
] as const satisfies readonly CabinetBadge[];

export type CabinetBadgeId = (typeof CABINET_BADGES)[number]['id'];

/** The badges a player holds: each id the day it was earned. */
export type CabinetEarned = Partial<Record<CabinetBadgeId, DayKey>>;

export const isCabinetBadgeId = (value: unknown): value is CabinetBadgeId => CABINET_BADGES.some((b) => b.id === value);

/** The catalogue entry of an id. */
export const cabinetBadge = (id: CabinetBadgeId): CabinetBadge => CABINET_BADGES.find((b) => b.id === id) ?? CABINET_BADGES[0];
