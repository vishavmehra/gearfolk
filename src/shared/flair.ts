// The score flair's text: the one formatter the server writes to Reddit and the client previews, so the two can never differ.

/** The flair text for a player: their streak when they have one, otherwise a plain mark. Plain ASCII, under 64 characters. */
export function flairText(streak: number): string {
  const days = Math.floor(streak);
  return days >= 1 ? `Gearfolk ${days}-day streak` : 'Gearfolk apprentice';
}
