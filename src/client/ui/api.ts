// A tiny typed fetch over the endpoint table (C-API): `api('POST /api/share')` knows its request and response types.

import type { ApiEndpoints, BuildRejection, ErrorResponse, SaboteurRejection } from '../../shared/api';

type Key = keyof ApiEndpoints;
type Req<K extends Key> = ApiEndpoints[K]['req'];
type Res<K extends Key> = ApiEndpoints[K]['res'];

/** A non-2xx answer (or no answer: status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason?: BuildRejection,
    readonly saboteurReason?: SaboteurRejection
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Calls an endpoint. GET sends the request as a query string, POST as JSON. Throws `ApiError`. */
export async function api<K extends Key>(key: K, ...args: Req<K> extends void ? [] : [req: Req<K>]): Promise<Res<K>> {
  const [method, path] = key.split(' ') as ['GET' | 'POST', string];
  const req = args[0] as Record<string, unknown> | undefined;
  let url = path;
  const init: RequestInit = { method, headers: { Accept: 'application/json' } };
  if (method === 'GET' && req) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(req)) if (v !== undefined) q.set(k, String(v));
    if ([...q].length > 0) url += `?${q.toString()}`;
  } else if (method === 'POST') {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    if (req !== undefined) init.body = JSON.stringify(req);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(0, 'No connection to the workshop. Try again in a moment.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as Partial<ErrorResponse> | null;
    throw new ApiError(res.status, body?.error ?? `The workshop answered ${res.status}.`, body?.reason, body?.saboteurReason);
  }
  return (await res.json()) as Res<K>;
}
