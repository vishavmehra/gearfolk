// The shared tests tsconfig resolves packages with the `browser` condition, under which `@devvit/web/server` is an empty panic stub.
// This declares the part of it the server uses, so the server code can be type-checked there too. The real types are checked by
// `tsc --build` (tools/tsconfig.server.json), which does not include the tests.
declare module '@devvit/web/server' {
  import type { JsonObject, JsonValue } from '@devvit/web/shared';

  type Member = { member: string; score: number };

  type Store = {
    get(key: string): Promise<string | undefined>;
    set(key: string, value: string): Promise<string>;
    del(...keys: string[]): Promise<void>;
    incrBy(key: string, value: number): Promise<number>;
    expire(key: string, seconds: number): Promise<void>;
    hGet(key: string, field: string): Promise<string | undefined>;
    hGetAll(key: string): Promise<Record<string, string>>;
    hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
    hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
    hSetNX(key: string, field: string, value: string): Promise<number>;
    hDel(key: string, fields: string[]): Promise<number>;
    hIncrBy(key: string, field: string, value: number): Promise<number>;
    zAdd(key: string, ...members: Member[]): Promise<number>;
    zCard(key: string): Promise<number>;
    zIncrBy(key: string, member: string, value: number): Promise<number>;
    zRem(key: string, members: string[]): Promise<number>;
    zScore(key: string, member: string): Promise<number | undefined>;
    zRank(key: string, member: string): Promise<number | undefined>;
    zRange(key: string, start: number | string, stop: number | string, options?: { by: 'score' | 'lex' | 'rank'; reverse?: boolean }): Promise<Member[]>;
  };

  /** `global` is the same API over the store every installation shares (P2). */
  export const redis: Store & { global: Store };

  export const reddit: {
    submitCustomPost(opts: { title: string; entry?: string; postData?: JsonObject; textFallback?: { text: string } }): Promise<{ id: `t3_${string}` }>;
    submitComment(opts: { id: `t1_${string}` | `t3_${string}`; text: string; runAs?: 'USER' | 'APP' }): Promise<{ id: `t1_${string}`; distinguish(makeSticky?: boolean): Promise<void> }>;
    setUserFlair(opts: { subredditName: string; username: string; text?: string }): Promise<void>;
    removeUserFlair(subredditName: string, username: string): Promise<void>;
    getComments(opts: { postId: `t3_${string}`; limit?: number; pageSize?: number; sort?: string }): {
      all(): Promise<
        { body: string; authorId: string | undefined; authorName: string; score: number; createdAt: Date; removed: boolean; spam: boolean }[]
      >;
    };
    getCurrentUsername(): Promise<string | undefined>;
    getCurrentSubreddit(): Promise<{ name: string; type: string }>;
    getSnoovatarUrl(username: string): Promise<string | undefined>;
  };

  export const scheduler: { runJob(job: { name: string; data?: JsonObject; runAt: Date }): Promise<string> };

  export const settings: { get<T = string | number | boolean | string[] | undefined>(name: string): Promise<T | undefined> };

  export const notifications: {
    optInCurrentUser(): Promise<{ success: boolean; message?: string }>;
    optOutCurrentUser(): Promise<{ success: boolean; message?: string }>;
    isOptedIn(userId: `t2_${string}`): Promise<boolean>;
    listOptedInUsers(options: { limit?: number; after?: string | undefined }): Promise<{ userIds: string[]; next?: string | undefined }>;
    enqueue(options: {
      title: string;
      body: string;
      recipients: { userId: `t2_${string}`; link: `t1_${string}` | `t3_${string}`; data: { [key: string]: string } }[];
    }): Promise<{ successCount: number; failureCount: number; errors: { userId: `t2_${string}` | undefined; message: string }[] }>;
  };

  export const realtime: { send(channel: string, msg: JsonValue): Promise<void> };

  export const context: {
    userId: `t2_${string}` | undefined;
    username: string | undefined;
    postId: `t3_${string}` | undefined;
    postData: JsonObject | undefined;
    subredditName: string;
  };

  export function createServer(...args: unknown[]): unknown;
  export function getServerPort(): number;
}
