// The score flair's text: the one formatter the server writes to Reddit and the client previews, so the two can never differ.

import { BADGES } from './lists';
import type { BadgeId } from './lists';

/** What may follow the streak in the flair: a one-day category badge (P1.6) and the weekly Guild Cup crown (P1.5). */
export interface FlairExtras {
  /** Today's category badge. */
  badge?: BadgeId;
  /** True when the player's guild holds the crown this week. */
  crown?: boolean;
}

/** The longest flair text Reddit takes is 64 characters; stay under it. */
const MAX_LENGTH = 63;

/** The flair text for a player: their streak when they have one, otherwise a plain mark, then the crown and the badge when they have them. Plain ASCII, under 64 characters. */
export function flairText(streak: number, extras: FlairExtras = {}): string {
  const days = Math.floor(streak);
  const base = days >= 1 ? `Gearfolk ${days}-day streak` : 'Gearfolk apprentice';
  const tags = [extras.crown ? 'Guild Cup' : '', BADGES.find((b) => b.id === extras.badge)?.label ?? ''].filter(Boolean);
  return [base, ...tags].join(' - ').slice(0, MAX_LENGTH);
}
