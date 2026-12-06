import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, InitResponse, SaboteurDesign, SaboteurStateResponse, SaboteurSubmitResponse, SaboteurVoteResponse } from '../../src/shared/api';
import { buildGazette, gazetteMarkdown } from '../../src/server/core/gazette';
import { call, playOn } from './call';
import { advance, at, DAY, fake, GOOD_PART, login, logout, NEAR_PART, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const SAT = '2026-12-12';
const design = (partId = 'p_bad', socket = 's1', machine = 'belfry'): SaboteurDesign => ({ machine, socket, partId }) as SaboteurDesign;
const submit = (n: number, d: unknown) => {
  login(n);
  return call<SaboteurSubmitResponse & ErrorResponse>('POST', '/api/saboteur', { design: d });
};
const vote = (n: number, n2: number, on = true) => {
  login(n);
  return call<SaboteurVoteResponse & ErrorResponse>('POST', '/api/saboteur/vote', { id: uidOf(n2), on });
};
const state = (day = '') => call<SaboteurStateResponse>('GET', `/api/saboteur${day ? `?day=${day}` : ''}`);

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('designing a fault (P2)', () => {
  it('shows the fixed lists for the next Saturday to anyone, logged in or not', async () => {
    logout();
    const r = (await state()).json;
    expect(r).toMatchObject({ day: SAT, phase: 'open', entries: [], votesLeft: 3 });
    expect(r.options).toEqual([{ machine: 'belfry', sockets: [{ socket: 's1', partIds: ['p_bad', GOOD_PART, NEAR_PART, 'p_other'] }] }]);
    expect((await state('2026-12-09')).status).toBe(400); // a Wednesday
    expect((await state('bad')).status).toBe(400);
  });

  it('stores a design the solver proves, as the player\'s only entry', async () => {
    const r = await submit(1, design());
    expect(r.json.entry).toEqual({ id: uidOf(1), name: 'player1', design: design(), votes: 0, voted: false, mine: true });
    login(1);
    expect((await state()).json.mine).toMatchObject({ design: design(), mine: true });
    logout();
    expect((await state()).json.mine).toBeUndefined();
  });

  it('refuses a design off the lists, one that runs fine, one a hand cannot reach, and a bad body', async () => {
    const why = async (n: number, d: unknown) => (await submit(n, d)).json.saboteurReason;
    expect(await why(1, design(GOOD_PART))).toBe('runs_fine');
    expect(await why(1, design('p_not_listed'))).toBe('unknown');
    expect(await why(1, design('p_bad', 's1', 'carousel'))).toBe('unknown');
    expect(await why(1, design('p_bad', 'hardware'))).toBe('unreachable');
    expect((await submit(1, design(GOOD_PART))).status).toBe(422);
    expect((await submit(1, { machine: 'belfry' })).status).toBe(400);
    expect((await submit(1, 'free text: break the bell')).status).toBe(400);
    expect((await submit(1, { ...design(), partId: 'x'.repeat(300) })).status).toBe(400);
    logout();
    expect((await call('POST', '/api/saboteur', { design: design() })).status).toBe(401);
    login(1);
    expect((await state()).json.entries).toEqual([]);
  });

  it('lets a designer change their design until it has votes', async () => {
    await submit(1, design('p_bad'));
    expect((await submit(1, design('p_other'))).status).toBe(200);
    login(1);
    const entries = (await state()).json.entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]!.design.partId).toBe('p_other');
    await submit(2, design());
    await vote(2, 1);
    expect((await submit(1, design('p_bad'))).status).toBe(409);
  });

  it('takes designs only in the week before the Saturday', async () => {
    at(`${SAT}T12:00:00.000Z`); // on the Saturday itself the next one is a week away
    expect((await submit(1, design())).status).toBe(409);
    at('2026-12-13T09:00:00.000Z');
    expect((await submit(1, design())).status).toBe(200);
    expect((await state()).json.day).toBe('2026-12-19');
  });
});

describe('voting (P2)', () => {
  beforeEach(async () => {
    for (let n = 1; n <= 4; n++) await submit(n, design(n % 2 ? 'p_bad' : 'p_other'));
  });

  it('gives each player three votes, never for their own design, and lets them take one back', async () => {
    expect((await vote(5, 1)).json).toEqual({ votes: 1, votesLeft: 2 });
    expect((await vote(5, 1)).json).toEqual({ votes: 1, votesLeft: 2 }); // a double tap
    await vote(5, 2);
    await vote(5, 3);
    const over = await vote(5, 4);
    expect(over.status).toBe(409);
    expect((await vote(5, 3, false)).json).toEqual({ votes: 0, votesLeft: 1 });
    expect((await vote(5, 4)).json.votes).toBe(1);
    expect((await vote(1, 1)).status).toBe(400);
    login(5);
    expect((await call('POST', '/api/saboteur/vote', { id: 't2_nobody', on: true })).status).toBe(404);
    expect((await call('POST', '/api/saboteur/vote', { id: uidOf(1) })).status).toBe(400);
    logout();
    expect((await call('POST', '/api/saboteur/vote', { id: uidOf(1), on: true })).status).toBe(401);
  });

  it('lists the designs by votes and says which ones the viewer voted for', async () => {
    await vote(5, 3);
    await vote(6, 3);
    await vote(5, 2);
    login(5);
    const r = (await state()).json;
    expect(r.entries.map((e) => [e.name, e.votes, e.voted])).toEqual([['player3', 2, true], ['player2', 1, true], ['player1', 0, false], ['player4', 0, false]]);
    expect(r.votesLeft).toBe(1);
  });
});

describe('Saturday (P2)', () => {
  async function pickWinner(): Promise<void> {
    await submit(1, design('p_bad'));
    advance(1000);
    await submit(2, design('p_other'));
    await vote(3, 2);
    await vote(4, 2);
    await vote(5, 1);
  }

  it('runs the most-voted design as the Saturday challenge, with its credit', async () => {
    await pickWinner();
    at(`${SAT}T00:30:00.000Z`);
    openPost('t3_sat', 'race', SAT);
    logout();
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init).toMatchObject({ isSaboteurDay: true, saboteurCredit: 'player2' });
    expect(init.challenge).toMatchObject({ day: SAT, faultyPartId: 'p_other', letter: { sender: 'Saboteur' } });
    const s = (await state()).json;
    expect(s).toMatchObject({ day: SAT, phase: 'chosen', chosen: { design: design('p_other'), credit: 'player2', votes: 2 } });
    // the pick is stored once, so later requests do not recompute it
    expect(JSON.parse((await fake.redis.get(`sabpick:${SAT}`)) ?? '{}')).toMatchObject({ uid: uidOf(2), votes: 2 });
    expect((await playOn(SAT, 6, 20_000)).status).toBe(200); // it can be raced like any day
  });

  it('breaks a tie for the design that came first', async () => {
    await submit(1, design('p_bad'));
    advance(1000);
    await submit(2, design('p_other'));
    await vote(3, 2);
    await vote(4, 1);
    at(`${SAT}T00:30:00.000Z`);
    openPost('t3_sat', 'race', SAT);
    expect((await call<InitResponse>('GET', '/api/init')).json.saboteurCredit).toBe('player1');
  });

  it('is the ordinary challenge when nobody designed one, and on every other day of the week', async () => {
    at(`${SAT}T00:30:00.000Z`);
    openPost('t3_sat', 'race', SAT);
    const init = (await call<InitResponse>('GET', '/api/init')).json;
    expect(init.isSaboteurDay).toBeUndefined();
    expect(init.challenge.faultyPartId).toBe('p_bad');
    expect((await state()).json.chosen).toBeUndefined();
    expect(await fake.redis.get(`sabpick:${SAT}`)).toBe('none');
    at('2026-12-13T10:00:00.000Z');
    openPost('t3_sun', 'race', '2026-12-13');
    expect((await call<InitResponse>('GET', '/api/init')).json.isSaboteurDay).toBeUndefined();
  });

  it('credits the designer in the Gazette and its Markdown, without a link', async () => {
    await pickWinner();
    await playOn(SAT, 6, 20_000);
    const g = await buildGazette(SAT);
    expect(g.saboteur).toEqual({ credit: 'player2', machine: 'belfry', votes: 2 });
    expect(gazetteMarkdown(g)).toContain('designed by player2, with 2 votes');
    expect(gazetteMarkdown(g)).not.toMatch(/https?:|\]\(/);
  });
});
