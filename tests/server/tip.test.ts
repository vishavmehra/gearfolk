import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, TipResponse } from '../../src/shared/api';
import { pickTip, tipText, TIP_MAX, TIP_TTL, type TipComment } from '../../src/server/core/tip';
import { call, playRanked } from './call';
import { DAY, fake, keysWithoutTtl, login, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

afterEach(() => vi.useRealTimers());

// ---- the body filter ------------------------------------------------------------------------------------------------------------------------

describe('tipText: which comment bodies are tips', () => {
  const ok: [string, string, string][] = [
    ['the plain form', 'Tip: >!seat the big gear first!<', 'seat the big gear first'],
    ['any case, after a trim', '  tIp:   >!wind it eight times!<\n', 'wind it eight times'],
    ['the 4 character floor', 'Tip: >!swap!<', 'swap'],
    ['the 160 character ceiling', `Tip: >!${'a'.repeat(TIP_MAX)}!<`, 'a'.repeat(TIP_MAX)],
    ['a hint over two lines of one paragraph', 'Tip: >!look at the\nspring first!<', 'look at the spring first'],
    ['spoiler markup escaped as HTML', 'Tip: &gt;!check the pallet!&lt;', 'check the pallet'],
    ['words outside the spoiler are not shown', 'Tip: for the stuck one >!try the pallet!<', 'try the pallet'],
    ['a name that looks like a handle', 'Tip: >!ask u/someone about it!<', 'ask u/someone about it'],
  ];
  it.each(ok)('accepts %s', (_name, body, hint) => {
    expect(tipText(body)).toBe(hint);
  });

  const no: [string, string][] = [
    ['no Tip: prefix', '>!seat the big gear first!<'],
    ['Tip: not at the start', 'My tip: >!seat the big gear first!<'],
    ['no spoiler markup', 'Tip: seat the big gear first'],
    ['an unclosed spoiler', 'Tip: >!seat the big gear first'],
    ['an empty spoiler', 'Tip: >!!<'],
    ['a hint of 3 characters', 'Tip: >!abc!<'],
    ['a hint of 161 characters', `Tip: >!${'a'.repeat(TIP_MAX + 1)}!<`],
    ['a long comment around a short spoiler', `Tip: ${'word '.repeat(60)}>!seat it!<`],
    ['two paragraphs', 'Tip: >!seat the big gear!<\n\nAlso, thanks for the game'],
    ['an http link', 'Tip: >!see http://example.org for the answer!<'],
    ['a link outside the spoiler', 'Tip: >!seat the gear!< (see http://example.org)'],
    ['a bare www link', 'Tip: >!try www.example.org!<'],
    ['a markdown link', 'Tip: >![the answer](example.org)!<'],
  ];
  it.each(no)('rejects %s', (_name, body) => {
    expect(tipText(body)).toBeNull();
  });

  it('strips control and bidi-override characters from the hint', () => {
    expect(tipText('Tip: >!seat the \u202egear\u0007 first!<')).toBe('seat the gear first');
  });
});

// ---- the pick -------------------------------------------------------------------------------------------------------------------------------

const comment = (over: Partial<TipComment> = {}): TipComment => ({
  body: 'Tip: >!seat the big gear first!<',
  authorId: 't2_a',
  authorName: 'gearhand',
  score: 1,
  createdAt: 1_000,
  removed: false,
  spam: false,
  ...over,
});
const allFinished = async (): Promise<boolean> => true;

describe('pickTip: who wins', () => {
  it('takes the highest score', async () => {
    const tip = await pickTip(
      [comment({ authorId: 't2_a', authorName: 'low', score: 2, body: 'Tip: >!the low one!<' }), comment({ authorId: 't2_b', authorName: 'high', score: 9, body: 'Tip: >!the high one!<' })],
      allFinished,
    );
    expect(tip).toEqual({ text: 'the high one', author: 'high' });
  });

  it('breaks a tie for the earliest comment', async () => {
    const tip = await pickTip(
      [
        comment({ authorId: 't2_b', authorName: 'later', score: 5, createdAt: 9_000, body: 'Tip: >!the later one!<' }),
        comment({ authorId: 't2_a', authorName: 'earlier', score: 5, createdAt: 2_000, body: 'Tip: >!the earlier one!<' }),
      ],
      allFinished,
    );
    expect(tip?.author).toBe('earlier');
  });

  it('skips a better-voted comment that is not eligible and takes the next one', async () => {
    const fine = comment({ authorId: 't2_ok', authorName: 'fine', score: 1, body: 'Tip: >!the fine one!<' });
    const finished = async (uid: string): Promise<boolean> => uid === 't2_ok';
    const skipped: [string, Partial<TipComment>][] = [
      ['a link', { body: 'Tip: >!see www.example.org!<' }],
      ['a hint that is too long', { body: `Tip: >!${'a'.repeat(TIP_MAX + 1)}!<` }],
      ['no spoiler markup', { body: 'Tip: plain words' }],
      ['an author who did not finish', { authorId: 't2_idle', authorName: 'idler' }],
      ['a removed comment', { removed: true, authorId: 't2_ok' }],
      ['a spam comment', { spam: true, authorId: 't2_ok' }],
      ['a deleted author', { authorName: '[deleted]', authorId: 't2_ok' }],
      ['no author id', { authorId: undefined }],
    ];
    for (const [what, over] of skipped) {
      const tip = await pickTip([comment({ score: 50, ...over }), fine], finished);
      expect(tip, what).toEqual({ text: 'the fine one', author: 'fine' });
    }
  });

  it('answers null when nothing qualifies', async () => {
    expect(await pickTip([], allFinished)).toBeNull();
    expect(await pickTip([comment({ body: 'nice game' })], allFinished)).toBeNull();
    expect(await pickTip([comment()], async () => false)).toBeNull();
  });

  it('stops asking about finishers after 25 candidates', async () => {
    const many = Array.from({ length: 40 }, (_, i) => comment({ authorId: `t2_${i}`, authorName: `user${i}`, score: 100 - i }));
    const asked = vi.fn(async () => false);
    expect(await pickTip(many, asked)).toBeNull();
    expect(asked).toHaveBeenCalledTimes(25);
  });
});

// ---- the endpoint ---------------------------------------------------------------------------------------------------------------------------

let reddit: ReturnType<typeof vi.fn>;
let comments: TipComment[];

/** What the fake Reddit client returns for `getComments`. */
const serve = (list: TipComment[]): void => {
  comments = list;
  reddit = vi.fn(() => ({ all: async () => comments.map((c) => ({ ...c, createdAt: new Date(c.createdAt) })) }));
  Object.assign(fake.reddit, { getComments: reddit });
};
const tipOf = async (day = DAY): Promise<TipResponse> => (await call<TipResponse>('GET', `/api/tip?day=${day}`)).json;
const byFinisher = (n: number, over: Partial<TipComment> = {}): TipComment =>
  comment({ authorId: uidOf(n), authorName: `player${n}`, body: `Tip: >!hint from ${n}!<`, ...over });

beforeEach(async () => {
  resetWorld();
  serve([]);
  expect((await call('POST', '/internal/triggers/install', {})).status).toBe(200); // the race post, as the install trigger makes it
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});

describe('GET /api/tip', () => {
  it('answers the top tip from a finisher, as plain text', async () => {
    await playRanked(1, 41_000);
    await playRanked(2, 52_000);
    serve([byFinisher(1, { score: 3 }), byFinisher(2, { score: 7, body: 'Tip: >!<b>hello</b> try the pallet!<' }), byFinisher(3, { score: 99 })]); // player 3 never finished
    expect(await tipOf()).toEqual({ tip: { text: '<b>hello</b> try the pallet', author: 'player2' } });
    expect(reddit).toHaveBeenCalledWith(expect.objectContaining({ postId: fake.reddit.posts[0]!.id }));
  });

  it('answers no tip when there is none, with the same shape', async () => {
    await playRanked(1, 41_000);
    expect(await tipOf()).toEqual({ tip: null });
    serve([byFinisher(1, { body: 'nice game' })]);
    expect((await call<TipResponse>('GET', '/api/tip')).json).toEqual({ tip: null }); // no day: the post's own
  });

  it('asks for no comments when the day has no race post', async () => {
    expect(await tipOf('2026-11-01')).toEqual({ tip: null });
    expect(reddit).not.toHaveBeenCalled();
  });

  it('refuses a malformed day', async () => {
    const r = await call<ErrorResponse>('GET', '/api/tip?day=soon');
    expect(r.status).toBe(400);
  });

  it('is open to a logged-out viewer', async () => {
    await playRanked(1, 41_000);
    serve([byFinisher(1)]);
    fake.context.userId = undefined;
    fake.context.username = undefined;
    expect((await tipOf()).tip?.author).toBe('player1');
  });

  it('answers no tip, and caches nothing, when Reddit fails', async () => {
    await playRanked(1, 41_000);
    reddit = vi.fn(() => ({
      all: async () => {
        throw new Error('reddit is down');
      },
    }));
    Object.assign(fake.reddit, { getComments: reddit });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await tipOf()).toEqual({ tip: null });
    expect(await fake.redis.get(`tip:${DAY}`)).toBeUndefined();
    quiet.mockRestore();
  });

  describe('the cache', () => {
    it('reads Reddit once, and keeps the answer for five minutes', async () => {
      await playRanked(1, 41_000);
      serve([byFinisher(1)]);
      const first = await tipOf();
      expect(first.tip?.author).toBe('player1');
      expect(await tipOf()).toEqual(first);
      expect(reddit).toHaveBeenCalledTimes(1);
      expect(fake.redis.ttl.get(`tip:${DAY}`)).toBe(TIP_TTL);
      expect(TIP_TTL).toBe(300);
      expect(keysWithoutTtl()).toEqual([]);
    });

    it('caches a day with no tip too', async () => {
      await playRanked(1, 41_000);
      await tipOf();
      await tipOf();
      expect(reddit).toHaveBeenCalledTimes(1);
      expect(fake.redis.ttl.get(`tip:${DAY}`)).toBe(TIP_TTL);
    });

    it('treats a damaged entry as a miss', async () => {
      await playRanked(1, 41_000);
      serve([byFinisher(1)]);
      await fake.redis.set(`tip:${DAY}`, '{not json');
      expect((await tipOf()).tip?.author).toBe('player1');
      expect(reddit).toHaveBeenCalledTimes(1);
    });

    it('is cleared when a comment on the post is deleted, so the next bench asks again', async () => {
      await playRanked(1, 41_000);
      serve([byFinisher(1, { score: 5 }), byFinisher(1, { score: 1, body: 'Tip: >!the second best!<', createdAt: 5_000 })]);
      expect((await tipOf()).tip?.text).toBe('hint from 1');
      serve([byFinisher(1, { score: 1, body: 'Tip: >!the second best!<', createdAt: 5_000 })]); // the better comment was deleted
      expect((await tipOf()).tip?.text).toBe('hint from 1'); // still cached
      const gone = await call('POST', '/internal/triggers/comment-delete', { commentId: 't1_gone', postId: fake.reddit.posts[0]!.id });
      expect(gone.status).toBe(200);
      expect(await fake.redis.get(`tip:${DAY}`)).toBeUndefined();
      expect((await tipOf()).tip?.text).toBe('the second best');
    });
  });

  it('works for another player who finished, whoever asks', async () => {
    await playRanked(1, 41_000);
    serve([byFinisher(1)]);
    login(9);
    expect((await tipOf()).tip?.author).toBe('player1');
  });
});
