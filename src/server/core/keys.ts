import type { DayKey } from '../../shared/api';

/** 30 days in seconds: the longest a key that holds a user id may live (no account-delete trigger exists, so expiry is the deletion path). */
export const TTL_USER = 2_592_000;

/** Redis key builders (PLAN section 3). Day keys are `YYYY-MM-DD`; `uid` is a `t2_` id. */
export const k = {
  cfg: 'cfg', // seasonStart, rt:last (no user data, no TTL)
  post: (postId: string) => `post:${postId}`, // kind, day, sticky (deleted by onPostDelete)
  dayPost: (d: DayKey) => `daypost:${d}`,
  gazPost: (d: DayKey) => `gazpost:${d}`,
  rollover: (d: DayKey) => `rollover:${d}`,
  run: (d: DayKey, uid: string) => `run:${d}:${uid}`,
  lb: (d: DayKey) => `lb:${d}`,
  names: (d: DayKey) => `names:${d}`,
  ms: (d: DayKey) => `ms:${d}`, // uid -> exact elapsed ms (the zset score only keeps tenths of a second)
  stats: (d: DayKey) => `stats:${d}`,
  streaks: (d: DayKey) => `streaks:${d}`,
  user: (uid: string) => `user:${uid}`,
  share: (d: DayKey) => `share:${d}`,
  gazette: (d: DayKey) => `gazette:${d}`,
  // P1 and P2
  fp: (d: DayKey) => `fp:${d}`, // fingerprint -> how many finishers share it (P1.1)
  gld: (d: DayKey) => `gld:${d}`, // uid -> the guild the player was in when they finished (P1.4)
  gm: (d: DayKey, guild: string) => `gm:${d}:${guild}`, // uid -> total, one zset per guild (P1.4)
  guildDay: (d: DayKey) => `g:${d}`, // guild -> that day's guild score (P1.4)
  cup: (week: string) => `cup:${week}`, // guild -> the week's total (P1.5)
  season: (n: number) => `season:${n}`, // uid -> season total (P1.10)
  town: 'town', // district -> awake day (P1.8); holds no user data, no TTL
  rib: (d: DayKey) => `rib:${d}`, // uid -> ribbons received (P1.3)
  ribv: (d: DayKey, uid: string) => `ribv:${d}:${uid}`, // card uid -> '1' for each ribbon this giver has given (P1.3)
  closed: (d: DayKey) => `closed:${d}`, // set when the day's close began: ribbons stop
  badges: (d: DayKey) => `badges:${d}`, // uid -> badge won at that day's close (P1.6)
  cabinet: (uid: string) => `cabinet:${uid}`, // the Tinkerer's cabinet: badge id -> day earned, `m:{machine}` -> day repaired; 30-day expiry, renewed by every write (server/core/badges.ts)
  sab: (sat: DayKey) => `sab:${sat}`, // designer uid -> JSON design (P2)
  sabv: (sat: DayKey) => `sabv:${sat}`, // designer uid -> votes (P2)
  sabu: (sat: DayKey, uid: string) => `sabu:${sat}:${uid}`, // designer uid -> '1' for each vote this voter cast (P2)
  tip: (d: DayKey) => `tip:${d}`, // the day's townsfolk tip as JSON, cached for TIP_TTL seconds (P1.9)
  sabPick: (sat: DayKey) => `sabpick:${sat}`, // JSON of the chosen design and its challenge (P2)
  gc: (week: string) => `gc:${week}`, // the Great Clock of an ISO week: hash of turns and goals; holds no user data, expires after the week (lane GC)
  enc: (d: DayKey) => `enc:${d}`, // uid -> the player's best Encore time that day, milliseconds (Encore)
  opened: (d: DayKey) => `opened:${d}`, // uid -> when the workshop page's full init (the faulty part) was first served to that player: shuts the day's Sharp Eye guess (lane GX)
  encRun: (d: DayKey, uid: string) => `encrun:${d}:${uid}`, // the player's current Encore attempt: start, stage, wrong, helpers, ms (Encore)
} as const;
