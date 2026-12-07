// Test harness for the server lane: a Map-backed fake Redis that records expiries, fakes for the Reddit client, realtime and request
// context, and a fake race core (so these tests do not depend on the real generator, solver or scoring).
import { vi } from 'vitest';
import type { Challenge, PartClass, SaboteurDesign, SaboteurOption, ScoreCard } from '../../src/shared/api';
import { dayNumber } from '../../src/shared/game/date';
import type { SaboteurCheck, ScoreInput } from '../../src/shared/race';

type Zmember = { member: string; score: number };

/** The subset of the Devvit Redis client the server uses. Sorted sets keep members in a Map; ranges sort on read. */
export class FakeRedis {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  zsets = new Map<string, Map<string, number>>();
  /** key -> seconds, from the last `expire` (or never set). */
  ttl = new Map<string, number>();
  /** `redis.global`: the same API over a second store that every installation shares. `fake.redis.global` is set below; the inner one has none. */
  global: FakeRedis | undefined;

  keys(): string[] {
    return [...this.strings.keys(), ...this.hashes.keys(), ...this.zsets.keys()];
  }
  size(): number {
    return this.keys().length;
  }
  clear(): void {
    this.strings.clear();
    this.hashes.clear();
    this.zsets.clear();
    this.ttl.clear();
    this.global?.clear();
  }

  private hash(key: string): Map<string, string> {
    let h = this.hashes.get(key);
    if (!h) this.hashes.set(key, (h = new Map()));
    return h;
  }
  private zset(key: string): Map<string, number> {
    let z = this.zsets.get(key);
    if (!z) this.zsets.set(key, (z = new Map()));
    return z;
  }

  async get(key: string): Promise<string | undefined> {
    return this.strings.get(key);
  }
  async set(key: string, value: string): Promise<string> {
    this.strings.set(key, value);
    return 'OK';
  }
  async del(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.strings.delete(key);
      this.hashes.delete(key);
      this.zsets.delete(key);
      this.ttl.delete(key);
    }
  }
  async incrBy(key: string, n: number): Promise<number> {
    const v = Number(this.strings.get(key) ?? 0) + n;
    this.strings.set(key, String(v));
    return v;
  }
  async expire(key: string, seconds: number): Promise<void> {
    if (this.keys().includes(key)) this.ttl.set(key, seconds);
  }

  async hGet(key: string, field: string): Promise<string | undefined> {
    return this.hashes.get(key)?.get(field);
  }
  async hGetAll(key: string): Promise<Record<string, string>> {
    return Object.fromEntries(this.hashes.get(key) ?? []);
  }
  async hMGet(key: string, fields: string[]): Promise<(string | null)[]> {
    return fields.map((f) => this.hashes.get(key)?.get(f) ?? null);
  }
  async hSet(key: string, fv: Record<string, string>): Promise<number> {
    const h = this.hash(key);
    let added = 0;
    for (const [f, v] of Object.entries(fv)) {
      if (!h.has(f)) added++;
      h.set(f, v);
    }
    return added;
  }
  async hSetNX(key: string, field: string, value: string): Promise<number> {
    const h = this.hash(key);
    if (h.has(field)) return 0;
    h.set(field, value);
    return 1;
  }
  async hDel(key: string, fields: string[]): Promise<number> {
    const h = this.hashes.get(key);
    let n = 0;
    for (const f of fields) if (h?.delete(f)) n++;
    if (h && h.size === 0) this.hashes.delete(key);
    return n;
  }
  async hIncrBy(key: string, field: string, n: number): Promise<number> {
    const h = this.hash(key);
    const v = Number(h.get(field) ?? 0) + n;
    h.set(field, String(v));
    return v;
  }

  async zAdd(key: string, ...members: Zmember[]): Promise<number> {
    const z = this.zset(key);
    for (const m of members) z.set(m.member, m.score);
    return members.length;
  }
  async zIncrBy(key: string, member: string, n: number): Promise<number> {
    const z = this.zset(key);
    const v = (z.get(member) ?? 0) + n;
    z.set(member, v);
    return v;
  }
  async zRem(key: string, members: string[]): Promise<number> {
    const z = this.zsets.get(key);
    let n = 0;
    for (const m of members) if (z?.delete(m)) n++;
    if (z && z.size === 0) this.zsets.delete(key);
    return n;
  }
  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }
  async zScore(key: string, member: string): Promise<number | undefined> {
    return this.zsets.get(key)?.get(member);
  }
  private sorted(key: string): Zmember[] {
    return [...(this.zsets.get(key) ?? [])]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
  }
  async zRank(key: string, member: string): Promise<number | undefined> {
    const i = this.sorted(key).findIndex((m) => m.member === member);
    return i < 0 ? undefined : i;
  }
  async zRange(key: string, start: number, stop: number, opts?: { reverse?: boolean; by?: string }): Promise<Zmember[]> {
    const all = this.sorted(key);
    if (opts?.reverse) all.reverse();
    return all.slice(start, stop < 0 ? all.length + stop + 1 : stop + 1);
  }
}

export interface FakeComment {
  id: string;
  parent: string;
  text: string;
  runAs: string | undefined;
  distinguish: ReturnType<typeof vi.fn>;
}

/** The Reddit client: records the posts and comments the app creates. */
export class FakeReddit {
  posts: { id: string; title: string; entry?: string; postData?: Record<string, unknown>; textFallback?: { text: string } }[] = [];
  comments: FakeComment[] = [];
  failNextComment = false;
  setUserFlair = vi.fn(async (_o: unknown) => undefined);
  removeUserFlair = vi.fn(async (_s: string, _u: string) => undefined);
  getCurrentUsername = vi.fn(async () => fake.context.username);
  /** What `getCurrentSubreddit().type` answers: 'public' by default; `'throw'` makes the lookup fail. */
  subredditType: string = 'public';
  getCurrentSubreddit = vi.fn(async () => {
    if (this.subredditType === 'throw') throw new Error('subreddit unavailable');
    return { name: fake.context.subredditName, type: this.subredditType };
  });
  /** Snoovatar urls by name; a name that is missing has none, and `'throw'` makes the lookup fail. */
  snoovatars: Record<string, string | 'throw'> = {};
  getSnoovatarUrl = vi.fn(async (name: string) => {
    const url = this.snoovatars[name];
    if (url === 'throw') throw new Error('account unavailable');
    return url;
  });

  async submitCustomPost(o: { title: string; entry?: string; postData?: Record<string, unknown>; textFallback?: { text: string } }) {
    const id = `t3_post${this.posts.length + 1}`;
    this.posts.push({ id, ...o });
    return { id };
  }
  async submitComment(o: { id: string; text: string; runAs?: string }) {
    if (this.failNextComment) {
      this.failNextComment = false;
      throw new Error('reddit refused');
    }
    const c: FakeComment = { id: `t1_c${this.comments.length + 1}`, parent: o.id, text: o.text, runAs: o.runAs, distinguish: vi.fn(async () => undefined) };
    this.comments.push(c);
    return c;
  }
  reset(): void {
    this.posts = [];
    this.comments = [];
    this.failNextComment = false;
    Reflect.deleteProperty(this, 'submitCustomPost'); // drop a test's override
    this.setUserFlair.mockClear();
    this.removeUserFlair.mockClear();
    this.snoovatars = {};
    this.subredditType = 'public';
    this.getCurrentSubreddit.mockClear();
  }
}

export class FakeRealtime {
  sent: { channel: string; msg: unknown }[] = [];
  send = vi.fn(async (channel: string, msg: unknown) => {
    this.sent.push({ channel, msg });
  });
}

export class FakeScheduler {
  jobs: { name: string; data?: Record<string, unknown>; runAt: Date }[] = [];
  fail = false;
  runJob = vi.fn(async (job: { name: string; data?: Record<string, unknown>; runAt: Date }) => {
    if (this.fail) throw new Error('scheduler down');
    this.jobs.push(job);
    return `job${this.jobs.length}`;
  });
}

export class FakeSettings {
  values: Record<string, unknown> = {};
  fail = false;
  get = vi.fn(async (name: string) => {
    if (this.fail) throw new Error('settings down');
    return this.values[name];
  });
}

/** The notifications client: opt-ins, the opted-in list (paged by `limit` and a numeric cursor) and what was enqueued. `mode` makes the opt calls refuse or throw. */
export class FakeNotifications {
  optedIn: string[] = [];
  mode: 'ok' | 'refuse' | 'throw' = 'ok';
  failEnqueue = false;
  enqueued: { title: string; body: string; recipients: { userId: string; link: string; data: Record<string, string> }[] }[] = [];
  private opt(on: boolean): { success: boolean; message?: string } {
    if (this.mode === 'throw') throw new Error('notifications are closed to this app');
    if (this.mode === 'refuse') return { success: false, message: 'not in the beta' };
    const uid = fake.context.userId;
    if (uid) this.optedIn = on ? [...new Set([...this.optedIn, uid])] : this.optedIn.filter((u) => u !== uid);
    return { success: true };
  }
  optInCurrentUser = vi.fn(async () => this.opt(true));
  optOutCurrentUser = vi.fn(async () => this.opt(false));
  /** Reddit's own answer: whoever is in `optedIn`, whichever install they opted in through. */
  isOptedIn = vi.fn(async (userId: string) => {
    if (this.mode === 'throw') throw new Error('notifications are closed to this app');
    return this.optedIn.includes(userId);
  });
  listOptedInUsers = vi.fn(async (o: { limit?: number; after?: string }) => {
    if (this.mode === 'throw') throw new Error('notifications are closed to this app');
    const from = o.after ? Number(o.after) : 0;
    const userIds = this.optedIn.slice(from, from + (o.limit ?? 1000));
    const end = from + userIds.length;
    return { userIds, next: end < this.optedIn.length ? String(end) : undefined };
  });
  enqueue = vi.fn(async (o: FakeNotifications['enqueued'][number]) => {
    if (this.failEnqueue) throw new Error('enqueue refused');
    this.enqueued.push(o);
    return { successCount: o.recipients.length, failureCount: 0, errors: [] as { userId: string | undefined; message: string }[] };
  });
  reset(): void {
    this.optedIn = [];
    this.mode = 'ok';
    this.failEnqueue = false;
    this.enqueued = [];
    this.optInCurrentUser.mockClear();
    this.optOutCurrentUser.mockClear();
    this.listOptedInUsers.mockClear();
    this.isOptedIn.mockClear();
    this.enqueue.mockClear();
  }
}

export interface FakeContext {
  userId: string | undefined;
  username: string | undefined;
  postId: string | undefined;
  postData: Record<string, unknown> | undefined;
  subredditName: string;
}

const redisWithGlobal = (): FakeRedis => Object.assign(new FakeRedis(), { global: new FakeRedis() });

export const fake = {
  redis: redisWithGlobal(),
  reddit: new FakeReddit(),
  realtime: new FakeRealtime(),
  scheduler: new FakeScheduler(),
  settings: new FakeSettings(),
  notifications: new FakeNotifications(),
  context: { userId: undefined, username: undefined, postId: undefined, postData: undefined, subredditName: 'gearfolk_race_dev' } as FakeContext,
};

/** The factory for `vi.mock('@devvit/web/server', ...)`. */
export const devvitServerMock = () => ({
  redis: fake.redis,
  reddit: fake.reddit,
  realtime: fake.realtime,
  scheduler: fake.scheduler,
  settings: fake.settings,
  notifications: fake.notifications,
  context: fake.context,
});

// ---- The fake race core ------------------------------------------------------------------------------------------------

export const GOOD_PART = 'p_good';
/** An in-band alternative: it runs, and the classifier calls it `near`. */
export const NEAR_PART = 'p_near';

export const fakeChallenge = (day: string, seasonStart: string): Challenge => ({
  day,
  seasonDay: dayNumber(day) - dayNumber(seasonStart) + 1,
  machine: 'belfry',
  letter: { sender: 'Old Hob', message: 'The bell rings slow.' },
  faultySocket: 's1',
  faultyPartId: 'p_bad',
  unlocked: ['s1'],
  tray: [{ partId: GOOD_PART, quantity: 1 }],
  symptom: { kind: 'speed_ratio', ratio: 0.5 },
});

/** Speed: 250 minus a point a second; thrift: 100 minus 15 a swap; precision: `fake.precision`. Total is their sum plus 300. */
export const fakeScore = (i: ScoreInput): ScoreCard => {
  const speed = Math.max(0, 250 - Math.floor(i.ms / 1000));
  const thrift = Math.max(0, 100 - 15 * i.swaps);
  const precision = fakeRace.precision;
  return { fix: 300, speed, precision, thrift, total: 300 + speed + precision + thrift, ms: i.ms, ranked: false, practice: false };
};

export const fakeRace = {
  precision: 100,
  challengeFor: vi.fn(fakeChallenge),
  checkBuild: vi.fn((_c: Challenge, build: Record<string, string>) =>
    build.s1 === GOOD_PART || build.s1 === NEAR_PART ? { ok: true as const, solve: {} as never } : { ok: false as const, reason: 'not_running' as const }
  ),
  scoreRun: vi.fn(fakeScore),
};

/** The race-core P1 functions, as simple stand-ins: the real ones are the race lane's and have their own tests. */
export const fakeClassify = (c: Challenge): Record<string, PartClass> =>
  Object.fromEntries(c.tray.map((t) => [t.partId, t.partId === GOOD_PART ? 'exact' : t.partId === NEAR_PART ? 'near' : 'wrong']));
/** 0 when everyone built alike, up to 100 for a build nobody else made. */
export const fakeOriginality = (count: number, total: number): number => (total <= 1 ? 0 : Math.round(100 * (1 - count / total)));
export const fakeRare = (count: number, total: number): boolean => total >= 3 && count / total <= 0.34;
/** 10 points for each decor item put on a real anchor, at most 50. */
export const fakeStyle = (decor: Record<string, string> | undefined, anchors: readonly string[]): number =>
  Math.min(50, 10 * Object.keys(decor ?? {}).filter((a) => anchors.includes(a)).length);

export const FAKE_OPTIONS: SaboteurOption[] = [{ machine: 'belfry', sockets: [{ socket: 's1', partIds: ['p_bad', GOOD_PART, NEAR_PART, 'p_other'] }] }];
/** Accepts any part of the list except the working one (it "runs fine"), on the one repairable socket. */
export const fakeValidateSaboteur = (d: SaboteurDesign, day: string, start: string): SaboteurCheck => {
  const opt = FAKE_OPTIONS.find((o) => o.machine === d.machine);
  if (!opt || !opt.sockets.some((s) => s.partIds.includes(d.partId))) return { ok: false, reason: d.socket === 'hardware' ? 'unreachable' : 'unknown' };
  if (!opt.sockets.some((s) => s.socket === d.socket)) return { ok: false, reason: 'unreachable' };
  if (d.partId === GOOD_PART || d.partId === NEAR_PART) return { ok: false, reason: 'runs_fine' };
  return { ok: true, fault: {} as never, challenge: { ...fakeChallenge(day, start), faultyPartId: d.partId, letter: { sender: 'Saboteur', message: 'A fault from the town.' } } };
};

/** The factory for `vi.mock('../../src/shared/race', ...)`: the real `fingerprint`, `isToday`, `flourishAnchors` and `isValidDecor`; a fake generator, checker, scorer and the fake P1 functions above. */
export const raceMock = (orig: Record<string, unknown>) => ({
  ...orig,
  challengeFor: (...a: Parameters<typeof fakeChallenge>) => fakeRace.challengeFor(...a),
  checkBuild: (...a: Parameters<typeof fakeRace.checkBuild>) => fakeRace.checkBuild(...a),
  scoreRun: (i: ScoreInput) => fakeRace.scoreRun(i),
  classifyTray: fakeClassify,
  originalityPoints: fakeOriginality,
  isRareBuild: fakeRare,
  stylePoints: fakeStyle,
  saboteurOptions: () => FAKE_OPTIONS,
  validateSaboteur: (...a: Parameters<typeof fakeValidateSaboteur>) => fakeValidateSaboteur(...a),
});

// ---- Scenario helpers ---------------------------------------------------------------------------------------------------

/** A challenge whose tray holds the intended part, an in-band alternative and a wrong one: what the classifier needs to tell apart. */
export const useNearTray = (): void => {
  fakeRace.challengeFor.mockImplementation((day, start) => ({
    ...fakeChallenge(day, start),
    tray: [GOOD_PART, NEAR_PART, 'p_bad'].map((partId) => ({ partId, quantity: 1 })),
  }));
};

export const DAY = '2026-12-08';
export const NOON = `${DAY}T12:00:00.000Z`;

/** Resets every fake and freezes the clock (Date only: promises and timers still run). */
export function resetWorld(at: string = NOON): void {
  fake.redis.clear();
  fake.reddit.reset();
  fake.realtime.sent = [];
  fake.realtime.send.mockClear();
  fake.scheduler.jobs = [];
  fake.scheduler.fail = false;
  fake.scheduler.runJob.mockClear();
  fake.settings.values = {};
  fake.settings.fail = false;
  fake.notifications.reset();
  fake.context.userId = undefined;
  fake.context.username = undefined;
  fake.context.postId = undefined;
  fake.context.postData = undefined;
  fakeRace.precision = 100;
  fakeRace.challengeFor.mockImplementation(fakeChallenge);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at));
}

export const at = (iso: string): void => void vi.setSystemTime(new Date(iso));
export const advance = (ms: number): void => void vi.setSystemTime(Date.now() + ms);

export const login = (n: number, name = `player${n}`): void => {
  fake.context.userId = `t2_user${n}`;
  fake.context.username = name;
};
export const logout = (): void => {
  fake.context.userId = undefined;
  fake.context.username = undefined;
};
export const uidOf = (n: number): string => `t2_user${n}`;

/** Makes the next requests come from a post: `postData` as the platform would send it. */
export function openPost(postId: string, kind: 'race' | 'gazette', day: string): void {
  fake.context.postId = postId;
  fake.context.postData = { kind, day };
}

/** Every key must expire within 30 days, except the config hash, which holds no user data. */
export function keysWithoutTtl(): string[] {
  const exempt = (k: string) => k === 'cfg' || k === 'town' || k.startsWith('post:');
  return fake.redis.keys().filter((key) => !exempt(key) && !((fake.redis.ttl.get(key) ?? 0) > 0 && (fake.redis.ttl.get(key) ?? 0) <= 2_592_000));
}
