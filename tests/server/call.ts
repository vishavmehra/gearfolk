import type { FinishResponse } from '../../src/shared/api';
import { app } from '../../src/server/app';
import { advance, DAY, GOOD_PART, login } from './harness';

/** Sends one request to the real Hono app and parses the JSON answer. */
export async function call<T = unknown>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await app.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as T };
}

/** A finish request with the working build. */
export const goodFinish = (over: Record<string, unknown> = {}) => ({
  day: DAY,
  build: { s1: GOOD_PART },
  swaps: 1,
  runs: 1,
  helper: false,
  ...over,
});

/** Player `n` starts, takes `ms` milliseconds and finishes with the working build. */
export async function playRanked(n: number, ms: number, over: Record<string, unknown> = {}): Promise<{ status: number; json: FinishResponse }> {
  login(n);
  await call('POST', '/api/race/start');
  advance(ms);
  return call<FinishResponse>('POST', '/api/race/finish', goodFinish(over));
}
