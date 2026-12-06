// A tiny typed fetch helper, keyed by the endpoint table of the API contract (`ApiEndpoints`). One place knows how a key
// ('POST /api/race/finish') becomes a request, so the race controller never builds a URL or parses a body by hand.

import type { ApiEndpoints, ErrorResponse } from '../../shared/api';

export type ApiKey = keyof ApiEndpoints;

/** The request argument of an endpoint: none when its `req` is `void`, else the body (POST) or the query (GET). */
export type ApiArgs<K extends ApiKey> = [ApiEndpoints[K]['req']] extends [void] ? [] : [req: ApiEndpoints[K]['req']];

/** A non-2xx answer: its status and the server's `ErrorResponse` body when it had one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorResponse | null,
  ) {
    super(body?.error ?? `API error ${status}`);
    this.name = 'ApiError';
  }
}

/** The part of `fetch` this helper needs; tests pass a stub. */
export type Fetcher = (url: string, init: { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'json' | 'text'>>;

/** How long a request may take before it counts as failed, milliseconds. */
export const API_TIMEOUT_MS = 15_000;

const defaultFetcher: Fetcher = (url, init) => fetch(url, { ...init, credentials: 'same-origin' });

const splitKey = (key: string): { method: string; path: string } => {
  const space = key.indexOf(' ');
  return { method: key.slice(0, space), path: key.slice(space + 1) };
};

/** `?a=1&b=2` for the defined entries of a query object, or an empty string. */
function queryOf(req: unknown): string {
  if (typeof req !== 'object' || req === null) return '';
  const pairs = Object.entries(req as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null);
  return pairs.length === 0 ? '' : `?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')}`;
}

/**
 * Calls one endpoint. GET puts `req` in the query string, POST sends it as a JSON body. Resolves with the parsed body; rejects with an
 * `ApiError` for a non-2xx answer, or with the network error. Absolute paths (`/api/...`): the web view is served from the app's own origin.
 */
export async function callApi<K extends ApiKey>(key: K, ...args: ApiArgs<K>): Promise<ApiEndpoints[K]['res']> {
  return callApiWith(defaultFetcher, key, ...args);
}

/** `callApi` with an explicit fetcher (tests, and a controller that is handed its own). */
export async function callApiWith<K extends ApiKey>(fetcher: Fetcher, key: K, ...args: ApiArgs<K>): Promise<ApiEndpoints[K]['res']> {
  const { method, path } = splitKey(key);
  const req: unknown = args[0];
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), API_TIMEOUT_MS) : null;
  try {
    const url = method === 'GET' ? `${path}${queryOf(req)}` : path;
    const init: Parameters<Fetcher>[1] = { method, signal: controller?.signal };
    if (method !== 'GET' && req !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(req);
    }
    const res = await fetcher(url, init);
    if (!res.ok) {
      let body: ErrorResponse | null = null;
      try {
        body = (await res.json()) as ErrorResponse;
      } catch {
        // an error page or an empty body: the status is all there is
      }
      throw new ApiError(res.status, body);
    }
    return (await res.json()) as ApiEndpoints[K]['res'];
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** The calls the race controller makes, as a function type, so a test can hand it a fake. */
export type RaceApi = <K extends ApiKey>(key: K, ...args: ApiArgs<K>) => Promise<ApiEndpoints[K]['res']>;
