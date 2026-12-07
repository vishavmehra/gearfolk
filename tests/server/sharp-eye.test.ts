import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, FinishResponse, InitResponse, ScoreCard } from '../../src/shared/api';
import type { SharpEyeResponse } from '../../src/shared/sharp-eye';
import { SHARP_EYE_BONUS, SHARP_EYE_CAP } from '../../src/shared/sharp-eye';
import { closeDay } from '../../src/server/core/close';
import { addDays } from '../../src/server/core/time';
import { call, goodFinish, playRanked } from './call';
import { advance, at, DAY, fake, keysWithoutTtl, login, logout, openPost, resetWorld, uidOf } from './harness';

// Sharp Eye through the app, with the fake race core (the belfry, faulty socket `s1`); the real generator is in sharp-eye-real.test.ts.

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const ANSWER = 's1';
const get = () => call<SharpEyeResponse>('GET', '/api/sharp-eye');
const pick = (id: string) => call<SharpEyeResponse & ErrorResponse>('POST', '/api/sharp-eye', { pick: id });
/** An option that is not the answer. */
const decoy = async (): Promise<string> => (await get()).json.options!.find((o) => o.id !== ANSWER)!.id;
const start = () => call('POST', '/api/race/start');
const finish = () => call<FinishResponse>('POST', '/api/race/finish', goodFinish());

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

describe('what the card is told before the reveal', () => {
  it('offers four options in a fixed order, the same to every player, with the faulty one among them and unmarked', async () => {
    login(1);
    const a = (await get()).json;
    login(2);
    const b = (await get()).json;
    expect(a).toMatchObject({ day: DAY, status: 'open' });
    expect(a.options).toHaveLength(4);
    expect(new Set(a.options!.map((o) => o.id)).size).toBe(4);
    expect(a.options!.map((o) => o.id)).toContain(ANSWER);
    expect(b).toEqual(a);
    expect(Object.keys(a).sort()).toEqual(['day', 'options', 'status']);
    for (const o of a.options!) expect(Object.keys(o).sort()).toEqual(['family', 'id']); // nothing on a chip says which is faulty
  });

  it('keeps the answer out of every answer until the reveal: open, guessed, started', async () => {
    login(1);
    const seen: string[] = [JSON.stringify((await get()).json)];
    seen.push(JSON.stringify((await pick(await decoy())).json));
    await start();
    seen.push(JSON.stringify((await get()).json));
    for (const body of seen) expect(body).not.toMatch(/reveal|answer|called|bonus|crowd/);
  });

  it('sends the inline card a challenge without the faulty part, the repair sockets and the tray; the full init still has them', async () => {
    login(1);
    const inline = (await call<InitResponse>('GET', '/api/init/inline')).json;
    expect(inline.challenge).toMatchObject({ faultySocket: '', faultyPartId: '', unlocked: [], tray: [], machine: 'belfry', symptom: { kind: 'speed_ratio', ratio: 0.5 } });
    expect(JSON.stringify(inline)).not.toContain(ANSWER);
    const full = (await call<InitResponse>('GET', '/api/init')).json;
    expect(full.challenge).toMatchObject({ faultySocket: ANSWER, faultyPartId: 'p_bad' });
    expect({ ...inline, challenge: null }).toEqual({ ...full, challenge: null });
  });
});

describe('one guess, signed in, before the run', () => {
  it('locks the first guess and refuses a second, even the same one', async () => {
    login(1);
    const first = await pick(ANSWER);
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ status: 'locked', guess: ANSWER });
    expect(first.json.reveal).toBeUndefined();
    expect((await pick(await decoy())).status).toBe(409);
    expect((await pick(ANSWER)).status).toBe(409);
    expect((await get()).json).toMatchObject({ status: 'locked', guess: ANSWER });
  });

  it('refuses a signed-out viewer, a pick that is not one of the four and a body that is not a pick', async () => {
    logout();
    expect((await pick(ANSWER)).status).toBe(401);
    expect((await get()).json).toEqual({ day: DAY, status: 'off' });
    login(1);
    expect((await pick('not_a_socket')).status).toBe(400);
    expect((await call('POST', '/api/sharp-eye', { pick: 7 })).status).toBe(400);
    expect((await call('POST', '/api/sharp-eye', 'not json')).status).toBe(400);
    expect((await get()).json.status).toBe('open'); // none of that cost the player their guess
  });

  it('locks the guess once the player has started the ranked run, and keeps a guess made before it', async () => {
    login(1);
    await start();
    const late = await pick(ANSWER);
    expect(late.status).toBe(409);
    expect(await fake.redis.hGet(`sharp:${DAY}`, uidOf(1))).toBeUndefined();
    expect((await get()).json).toEqual({ day: DAY, status: 'locked', options: (await get()).json.options }); // no guess to show: the tab hides
    login(2);
    await pick(ANSWER);
    await start();
    expect((await get()).json).toMatchObject({ status: 'locked', guess: ANSWER });
  });

  it('shuts the guess when the start lands between the check and the write', async () => {
    login(1);
    const hGet = fake.redis.hGet.bind(fake.redis);
    let reads = 0;
    const spy = vi.spyOn(fake.redis, 'hGet').mockImplementation(async (key: string, field: string) => {
      if (key === `run:${DAY}:${uidOf(1)}` && field === 'start' && ++reads === 2) await fake.redis.hSetNX(key, 'start', String(Date.now())); // the start arrives after the first look
      return hGet(key, field);
    });
    const r = await pick(ANSWER);
    spy.mockRestore();
    expect(r.status).toBe(409);
    expect(await fake.redis.hGet(`sharp:${DAY}`, uidOf(1))).toBeUndefined();
    expect(await fake.redis.hGet(`sharpn:${DAY}`, 'n')).toBeUndefined();
  });

  it('is closed on a past post, a Gazette post and for a viewer who has no race to start', async () => {
    openPost('t3_old', 'race', addDays(DAY, -1));
    login(1);
    expect((await pick(ANSWER)).status).toBe(409);
    openPost('t3_gaz', 'gazette', DAY);
    expect((await get()).json.status).toBe('off');
    expect((await pick(ANSWER)).status).toBe(409);
  });

  it('keeps every key within the 30-day expiry', async () => {
    login(1);
    await pick(ANSWER);
    expect(keysWithoutTtl()).toEqual([]);
    expect(fake.redis.ttl.get(`sharp:${DAY}`)).toBeLessThanOrEqual(2_592_000);
    expect(fake.redis.ttl.get(`sharpn:${DAY}`)).toBeLessThanOrEqual(2_592_000);
  });
});

describe('the workshop page carries the answer, so opening it shuts the guess', () => {
  const full = () => call<InitResponse>('GET', '/api/init');
  const inline = () => call<InitResponse>('GET', '/api/init/inline');

  it('takes a guess made before opening, keeps it through the open, and pays the bonus', async () => {
    login(1);
    expect((await pick(ANSWER)).status).toBe(200);
    expect((await full()).json.challenge.faultySocket).toBe(ANSWER); // the workshop page opens: it is told the answer
    expect((await get()).json).toMatchObject({ status: 'locked', guess: ANSWER });
    await start();
    advance(20_000);
    expect((await finish()).json.card.sharpEye).toEqual({ called: true, bonus: SHARP_EYE_BONUS, answer: ANSWER });
  });

  it('refuses a guess once the full init has been served, writes nothing, and leaves the finish without a bonus', async () => {
    login(1);
    await full();
    expect((await get()).json).toEqual({ day: DAY, status: 'locked', options: (await get()).json.options }); // the chooser is shut: no guess to show
    const late = await pick(ANSWER);
    expect(late.status).toBe(409);
    expect(await fake.redis.hGet(`sharp:${DAY}`, uidOf(1))).toBeUndefined();
    expect(await fake.redis.hGet(`sharpn:${DAY}`, 'n')).toBeUndefined();
    await start();
    advance(20_000);
    const done = await finish();
    expect(done.json.card.sharpEye).toBeUndefined();
    expect(done.json.card.total).toBe(300 + 230 + 100 + 85);
    expect(keysWithoutTtl()).toEqual([]);
    expect(fake.redis.ttl.get(`opened:${DAY}`)).toBeLessThanOrEqual(2_592_000);
  });

  it('shuts it for that player only, and only for that day', async () => {
    login(1);
    await full();
    login(2);
    expect((await pick(ANSWER)).status).toBe(200);
    openPost('t3_old', 'race', addDays(DAY, -1)); // yesterday's post: opening it seals nothing for today
    login(3);
    await full();
    openPost(fake.reddit.posts[0]!.id, 'race', DAY);
    expect((await pick(ANSWER)).status).toBe(200);
  });

  it('is not shut by the inline card, a signed-out visit or a Gazette post', async () => {
    login(1);
    expect((await inline()).status).toBe(200);
    expect(await fake.redis.hGet(`opened:${DAY}`, uidOf(1))).toBeUndefined();
    logout();
    await full();
    expect(fake.redis.hashes.has(`opened:${DAY}`)).toBe(false);
    openPost('t3_gaz', 'gazette', DAY);
    login(1);
    await full();
    expect(fake.redis.hashes.has(`opened:${DAY}`)).toBe(false);
    openPost(fake.reddit.posts[0]!.id, 'race', DAY);
    expect((await pick(ANSWER)).status).toBe(200);
  });

  it('shuts the guess when the open lands between the check and the write', async () => {
    login(1);
    const hGet = fake.redis.hGet.bind(fake.redis);
    let reads = 0;
    const spy = vi.spyOn(fake.redis, 'hGet').mockImplementation(async (key: string, field: string) => {
      if (key === `opened:${DAY}` && ++reads === 2) await fake.redis.hSetNX(key, uidOf(1), String(Date.now())); // the full init is served after the first look
      return hGet(key, field);
    });
    const r = await pick(ANSWER);
    spy.mockRestore();
    expect(r.status).toBe(409);
    expect(await fake.redis.hGet(`sharp:${DAY}`, uidOf(1))).toBeUndefined();
    expect(await fake.redis.hGet(`sharpn:${DAY}`, 'n')).toBeUndefined();
  });

  it('never puts the faulty part, a repair socket or the tray in the inline payload, whoever asks and whatever they have done', async () => {
    const clean = (init: InitResponse): void => {
      expect(init.challenge).toMatchObject({ faultySocket: '', faultyPartId: '', unlocked: [], tray: [] });
      const text = JSON.stringify(init);
      for (const secret of [ANSWER, 'p_bad', 'p_good']) expect(text).not.toContain(secret);
    };
    logout();
    clean((await inline()).json);
    login(1);
    clean((await inline()).json);
    await pick(ANSWER);
    await start();
    clean((await inline()).json); // even a player with a run under way
  });
});

describe('the bonus at a ranked finish', () => {
  it('adds the capped bonus to the total for a correct call, records it on the card, and reveals the answer afterwards', async () => {
    const plain = (await playRanked(9, 20_000)).json.card; // the same run with no guess, for the base total
    resetWorld();
    await call('POST', '/internal/triggers/install', {});
    openPost(fake.reddit.posts[0]!.id, 'race', DAY);
    login(1);
    await pick(ANSWER);
    await start();
    advance(20_000);
    const done = await finish();
    expect(done.json.card.sharpEye).toEqual({ called: true, bonus: SHARP_EYE_BONUS, answer: ANSWER });
    expect(done.json.card.total).toBe(plain.total + SHARP_EYE_BONUS);
    expect(SHARP_EYE_BONUS).toBeLessThanOrEqual(SHARP_EYE_CAP);
    const after = (await get()).json;
    expect(after).toMatchObject({ status: 'revealed', guess: ANSWER, reveal: { answer: ANSWER, called: true, bonus: SHARP_EYE_BONUS } });
    expect(after.reveal?.crowd).toBeUndefined(); // the crowd waits for the close
    expect((await call<{ board: { total: number }[] }>('GET', `/api/board?day=${DAY}`)).json.board[0]?.total).toBe(done.json.card.total);
  });

  it('adds nothing for a miss, but still names the part', async () => {
    login(1);
    await pick(await decoy());
    await start();
    advance(20_000);
    const done = await finish();
    expect(done.json.card.sharpEye).toEqual({ called: false, bonus: 0, answer: ANSWER });
    expect(done.json.card.total).toBe(300 + 230 + 100 + 85); // the fake scorer's total for 20 s and one swap
    expect((await get()).json).toMatchObject({ status: 'revealed', reveal: { answer: ANSWER, called: false, bonus: 0 } });
  });

  it('puts nothing on the card of a player who did not guess, and counts the bonus once however often the finish is sent', async () => {
    login(1);
    await start();
    advance(20_000);
    expect((await finish()).json.card.sharpEye).toBeUndefined();
    expect((await get()).json).toMatchObject({ status: 'revealed', reveal: { answer: ANSWER, called: false, bonus: 0 } });
    login(2);
    await pick(ANSWER);
    await start();
    advance(20_000);
    const once = await finish();
    const twice = await finish();
    expect(twice.json.card.total).toBe(once.json.card.total);
    expect(twice.json.card.sharpEye).toEqual(once.json.card.sharpEye);
  });

  it('gives no bonus to a practice run, whatever was guessed', async () => {
    login(1);
    await pick(ANSWER);
    logout();
    const practice = await call<FinishResponse>('POST', '/api/race/finish', goodFinish({ clientMs: 30_000 }));
    expect(practice.json.card.sharpEye).toBeUndefined();
    expect(practice.json.card.practice).toBe(true);
  });

  it('keeps the bonus in the total through the day\'s close', async () => {
    login(1);
    await pick(ANSWER);
    await start();
    advance(20_000);
    const done = (await finish()).json.card;
    at(`${addDays(DAY, 1)}T00:10:00.000Z`);
    await closeDay(DAY);
    const stored = JSON.parse((await fake.redis.hGet(`run:${DAY}:${uidOf(1)}`, 'card')) ?? '{}') as ScoreCard;
    expect(stored.sharpEye).toEqual(done.sharpEye);
    expect(stored.total).toBeGreaterThanOrEqual(done.total); // the close adds originality and ribbons on top, never takes the bonus away
  });
});

describe('after the day closes', () => {
  it('reveals the answer to everybody, with how many called it, and takes no more guesses', async () => {
    for (const [n, right] of [[1, true], [2, true], [3, false]] as const) {
      login(n);
      await pick(right ? ANSWER : await decoy());
    }
    login(4); // never guessed, never raced
    at(`${addDays(DAY, 1)}T09:00:00.000Z`);
    const late = (await get()).json;
    expect(late).toMatchObject({ status: 'revealed', reveal: { answer: ANSWER, called: false, bonus: 0, crowd: { pct: 67, guesses: 3 } } });
    expect(late.guess).toBeUndefined();
    login(1);
    expect((await get()).json).toMatchObject({ status: 'revealed', guess: ANSWER, reveal: { called: true, bonus: 0 } }); // no ranked run: no points
    logout();
    expect((await get()).json).toMatchObject({ status: 'revealed', reveal: { answer: ANSWER, crowd: { pct: 67 } } });
    expect((await pick(ANSWER)).status).toBe(401);
    login(5);
    expect((await pick(ANSWER)).status).toBe(409);
  });

  it('shows no crowd when nobody guessed', async () => {
    at(`${addDays(DAY, 1)}T09:00:00.000Z`);
    expect((await get()).json.reveal).toEqual({ answer: ANSWER, called: false, bonus: 0 });
  });
});
