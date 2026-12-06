import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../src/client/ui/api';
import { shareView } from '../../src/client/ui/share';

const ok = { name: 'gearhand', practice: false, shared: false, sending: false };

describe('shareView', () => {
  it('offers "Reply as u/name" and one explanation line when it can post', () => {
    const v = shareView(ok);
    expect(v).toMatchObject({ disabled: false, label: 'Reply as u/gearhand', isError: false });
    expect(v.note.length).toBeGreaterThan(10);
    expect(v.reason).toBeUndefined();
  });
  it('is disabled when logged out', () => {
    expect(shareView({ ...ok, name: null })).toMatchObject({ disabled: true, label: 'Reply as u/you', reason: 'logged_out' });
  });
  it('is disabled once shared today', () => {
    expect(shareView({ ...ok, shared: true })).toMatchObject({ disabled: true, label: 'Shared', reason: 'shared' });
  });
  it('is disabled for a practice run, and while sending', () => {
    expect(shareView({ ...ok, practice: true })).toMatchObject({ disabled: true, reason: 'practice' });
    expect(shareView({ ...ok, sending: true })).toMatchObject({ disabled: true, label: 'Sending…', reason: 'sending' });
  });
  it('logged out wins over every other reason, and shared wins over practice', () => {
    expect(shareView({ name: null, practice: true, shared: true, sending: true }).reason).toBe('logged_out');
    expect(shareView({ ...ok, practice: true, shared: true }).reason).toBe('shared');
  });
  it('shows a failure in place of the usual line and lets the player try again', () => {
    const v = shareView({ ...ok, error: 'The workshop answered 500.' });
    expect(v).toMatchObject({ disabled: false, isError: true, note: 'The workshop answered 500.' });
  });
});

describe('api', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('sends a GET request as a query string and skips undefined fields', async () => {
    const fetchMock = vi.fn(async () => reply({ day: '2026-12-07', board: [], live: { racers: 0, bestMs: null } }));
    vi.stubGlobal('fetch', fetchMock);
    await api('GET /api/board', { day: '2026-12-07' });
    await api('GET /api/board', {});
    expect(fetchMock.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/api/board?day=2026-12-07', '/api/board']);
  });
  it('sends a POST body as JSON, and none when the endpoint takes none', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await api('POST /api/share');
    await api('POST /api/flair', { on: true });
    const [share, flair] = fetchMock.mock.calls.map((c) => c[1] as RequestInit);
    expect(share.method).toBe('POST');
    expect(share.body).toBeUndefined();
    expect(flair.body).toBe('{"on":true}');
  });
  it('throws an ApiError carrying the status and the server message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ error: 'Already shared today.' }, 409)));
    await expect(api('POST /api/share')).rejects.toMatchObject({ status: 409, message: 'Already shared today.' });
  });
  it('turns a dead network into an ApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    const err = await api('POST /api/share').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
  });
});
