import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command, ErrorResponse, ReplayResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, playRanked } from './call';
import { at, DAY, fake, login, logout, openPost, resetWorld } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const A: Command[] = [{ t: 500, kind: 'seat', partId: 'p_good', socket: 's1' }];
const B: Command[] = [{ t: 900, kind: 'seat', partId: 'p_good', socket: 's1' }, { t: 1200, kind: 'run' }];

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('GET /api/replay (P1.12)', () => {
  it('gives a finisher the best run with its time and total, and their own time beside it', async () => {
    await playRanked(1, 20_000, { actions: A });
    await playRanked(2, 41_000, { actions: B });
    const r = await call<ReplayResponse>('GET', `/api/replay?day=${DAY}`); // player 2 is the viewer
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ day: DAY, name: 'player1', actions: A, ms: 20_000, total: 715, yourMs: 41_000 });
  });

  it('defaults to the day of the post it is asked from', async () => {
    await playRanked(1, 20_000, { actions: A });
    expect((await call<ReplayResponse>('GET', '/api/replay')).json.day).toBe(DAY);
  });

  it('stays shut to anyone who has not finished while the day is on, so it cannot hand out the fix', async () => {
    await playRanked(1, 20_000, { actions: A });
    login(2);
    expect((await call<ErrorResponse>('GET', `/api/replay?day=${DAY}`)).status).toBe(403);
    logout();
    expect((await call<ErrorResponse>('GET', `/api/replay?day=${DAY}`)).status).toBe(403);
  });

  it('opens to everyone once the day is over, with no time of their own for a player who did not race', async () => {
    await playRanked(1, 20_000, { actions: A });
    at(`${addDays(DAY, 1)}T01:00:00.000Z`);
    logout();
    const r = await call<ReplayResponse>('GET', `/api/replay?day=${DAY}`);
    expect(r.status).toBe(200);
    expect(r.json.yourMs).toBeUndefined();
    expect(r.json.actions).toEqual(A);
  });

  it('skips a top run that kept no actions and shows the next best', async () => {
    const long = Array.from({ length: 120 }, (_, i) => ({ t: i, kind: 'seat', partId: `part_${i}_${'x'.repeat(14)}`, socket: 's1' }));
    await playRanked(1, 20_000, { actions: long }); // over 4 KB: dropped whole
    await playRanked(2, 41_000, { actions: B });
    const r = await call<ReplayResponse>('GET', `/api/replay?day=${DAY}`);
    expect(r.json).toMatchObject({ name: 'player2', actions: B });
  });

  it('answers 404 when nobody finished the day or no run kept a replay', async () => {
    login(1);
    expect((await call('GET', '/api/replay?day=2026-01-01')).status).toBe(404);
    await playRanked(1, 20_000); // no actions sent
    expect((await call<ErrorResponse>('GET', `/api/replay?day=${DAY}`)).status).toBe(404);
    expect((await call('GET', '/api/replay?day=bad')).status).toBe(400);
  });
});
