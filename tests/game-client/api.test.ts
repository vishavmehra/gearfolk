import { describe, expect, it, vi } from 'vitest';
import { ApiError, callApiWith } from '../../src/client/game/api';
import type { Fetcher } from '../../src/client/game/api';

const reply = (status: number, body: unknown): ReturnType<Fetcher> =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
    text: () => Promise.resolve(JSON.stringify(body)),
  });

describe('callApiWith', () => {
  it('sends a GET with no query and resolves with the parsed body', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(200, { today: '2026-12-08' }));
    const res = await callApiWith(fetcher, 'GET /api/init');
    expect(res).toEqual({ today: '2026-12-08' });
    expect(fetcher.mock.calls[0][0]).toBe('/api/init');
    expect(fetcher.mock.calls[0][1].method).toBe('GET');
    expect(fetcher.mock.calls[0][1].body).toBeUndefined();
  });

  it('puts a GET request in the query string, encoded, skipping undefined', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(200, { rows: [] }));
    await callApiWith(fetcher, 'GET /api/board', { day: '2026-12-08' });
    await callApiWith(fetcher, 'GET /api/board', {});
    expect(fetcher.mock.calls[0][0]).toBe('/api/board?day=2026-12-08');
    expect(fetcher.mock.calls[1][0]).toBe('/api/board');
  });

  it('sends a POST body as JSON', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(200, { card: {} }));
    await callApiWith(fetcher, 'POST /api/race/finish', { day: '2026-12-08', build: { spring: 'spring_standard_brass' }, swaps: 1, runs: 1, helper: false });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('/api/race/finish');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body ?? '{}')).toMatchObject({ build: { spring: 'spring_standard_brass' }, swaps: 1 });
  });

  it('sends a bodiless POST with no body and no content type', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(200, { ranked: true }));
    await callApiWith(fetcher, 'POST /api/race/start');
    expect(fetcher.mock.calls[0][1].body).toBeUndefined();
    expect(fetcher.mock.calls[0][1].headers).toBeUndefined();
  });

  it('rejects with an ApiError carrying the status and the server message', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(422, { error: 'not running', reason: 'not_running' }));
    const err = await callApiWith(fetcher, 'POST /api/race/start').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(422);
    expect((err as ApiError).body?.reason).toBe('not_running');
    expect((err as ApiError).message).toBe('not running');
  });

  it('rejects with an ApiError even when the error body is not JSON', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(502, undefined));
    const err = await callApiWith(fetcher, 'GET /api/init').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).body).toBeNull();
  });

  it('passes a network failure through untouched', async () => {
    const fetcher = vi.fn<Fetcher>(() => Promise.reject(new TypeError('offline')));
    await expect(callApiWith(fetcher, 'GET /api/init')).rejects.toThrow('offline');
  });

  it('only ever asks for same-origin paths', async () => {
    const fetcher = vi.fn<Fetcher>(() => reply(200, {}));
    await callApiWith(fetcher, 'GET /api/stats');
    await callApiWith(fetcher, 'GET /api/replay', { day: '2026-12-08' });
    for (const [url] of fetcher.mock.calls) expect(url.startsWith('/api/')).toBe(true);
  });
});
