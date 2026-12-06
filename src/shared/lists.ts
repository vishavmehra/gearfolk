// The closed lists and limits of P1 and P2 (contract C-LISTS). Every choice a player makes is an id from one of these lists: there is no free text
// anywhere in the game, so the server checks a request by looking its ids up here. Ids are stable (they are stored in Redis): never rename one.
// Authored text (the labels) is shown by the client; usernames are the only other text on screen and they come from the server.

/** The four guilds, named after the palette (P1.4). `Guild` in `api.ts` is the same union. */
export const GUILDS = ['brass', 'walnut', 'teal', 'lamplight'] as const;

/** The text of each guild's plaque. */
export const GUILD_LABELS = { brass: 'Brass', walnut: 'Walnut', teal: 'Teal', lamplight: 'Lamplight' } as const;

/** The little things a player may set on a machine's flourish anchors (P1.2). The art lane maps each id to a prop; the ids are the contract. */
export const DECOR_ITEMS = [
  { id: 'brass_key', label: 'Brass key' },
  { id: 'oil_can', label: 'Oil can' },
  { id: 'pocket_watch', label: 'Pocket watch' },
  { id: 'spare_cog', label: 'Spare cog' },
  { id: 'lamp', label: 'Little lamp' },
  { id: 'bow', label: 'Ribbon bow' },
  { id: 'flower_pot', label: 'Flower pot' },
  { id: 'bell', label: 'Tiny bell' },
] as const;
export type DecorId = (typeof DECOR_ITEMS)[number]['id'];

/** One-day category badges (P1.6), won at rollover: the champion, the fastest hands, the truest tick, the longest streak, the rarest build. */
export const BADGES = [
  { id: 'champion', label: 'Champion' },
  { id: 'fastest', label: 'Fastest Hands' },
  { id: 'truest', label: 'Truest Tick' },
  { id: 'streak', label: 'Longest Streak' },
  { id: 'rare', label: 'Rare Build' },
] as const;
export type BadgeId = (typeof BADGES)[number]['id'];

// ---- Limits ---------------------------------------------------------------------------------------------------------------

/** The most bytes of recorded actions the server keeps with a run (P1.12): the JSON of the compacted `Command[]`. */
export const REPLAY_MAX_BYTES = 4096;
/** Flourish anchors on each machine (P1.2). */
export const FLOURISH_ANCHORS = 3;
/** Ribbons a finisher may give in one day (P1.3). */
export const RIBBONS_PER_DAY = 3;
/** Votes a player may cast for Saboteur designs in one week (P2). */
export const SABOTEUR_VOTES = 3;
/** The top of each points range the close adds to a total. */
export const ORIGINALITY_MAX = 100;
export const STYLE_MAX = 50;
export const RIBBON_MAX = 50;

// ---- Checks ---------------------------------------------------------------------------------------------------------------

/** True when `value` is a guild id. */
export const isGuild = (value: unknown): value is (typeof GUILDS)[number] => GUILDS.some((g) => g === value);
/** True when `value` is a decor item id. */
export const isDecorId = (value: unknown): value is DecorId => DECOR_ITEMS.some((d) => d.id === value);
/** True when `value` is a badge id. */
export const isBadgeId = (value: unknown): value is BadgeId => BADGES.some((b) => b.id === value);
