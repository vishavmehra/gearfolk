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
} as const;

/** The realtime channel of a day. */
export const channelOf = (d: DayKey): `race_${DayKey}` => `race_${d}`;
