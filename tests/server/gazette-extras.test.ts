import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GazetteResponse } from '../../src/shared/api';
import { addDays } from '../../src/server/core/time';
import { call, goodFinish, playRanked } from './call';
import { advance, at, DAY, fake, keysWithoutTtl, login, openPost, resetWorld, uidOf } from './harness';

vi.mock('@devvit/web/server', async () => (await import('./harness')).devvitServerMock());
vi.mock('../../src/shared/race', async (orig) => (await import('./harness')).raceMock(await orig<Record<string, unknown>>()));

const NEXT = addDays(DAY, 1);

beforeEach(async () => {
  resetWorld();
  await call('POST', '/internal/triggers/install', {});
  openPost(fake.reddit.posts[0]!.id, 'race', DAY);
});
afterEach(() => vi.useRealTimers());

/** Three guilded players race, one gets a ribbon, then the day rolls over. */
async function busyDay(): Promise<void> {
  for (const [n, g] of [[1, 'brass'], [2, 'brass'], [3, 'teal']] as const) {
    login(n);
    await call('POST', '/api/guild', { guild: g });
    await call('POST', '/api/flair', { on: true });
  }
  await playRanked(1, 20_000, { swaps: 0 });
  await playRanked(2, 25_000);
  await playRanked(3, 30_000);
  login(2);
  await call('POST', '/api/ribbon', { day: DAY, id: uidOf(1), on: true });
  at(`${NEXT}T00:00:00.000Z`);
  await call('POST', '/internal/cron/rollover');
}

describe('the Gazette extras (P1.7, P1.1, P1.4, P1.5, P1.3)', () => {
  it('carries guilds, ribbons and snoovatars, with a null for anyone Reddit has no picture of or will not say', async () => {
    fake.reddit.snoovatars = { player1: 'snoo:player1', player3: 'throw' };
    await busyDay();
    const g = (await call<GazetteResponse>('GET', `/api/gazette?day=${DAY}`)).json.gazette!;
    expect(g.guilds?.map((x) => [x.guild, x.members])).toEqual([['brass', 2], ['teal', 1]]);
    expect(g.ribbonsPodium?.[0]).toMatchObject({ name: 'player1' });
    expect(g.snoovatars).toMatchObject({ player1: 'snoo:player1', player2: null, player3: null });
    expect(Object.keys(g.snoovatars ?? {}).every((n) => g.podium.some((r) => r.name === n) || g.ribbonsPodium?.some((r) => r.name === n))).toBe(true);
  });

  it('posts a Markdown fallback with the guilds, the cup, the ribbons and no link', async () => {
    await busyDay();
    const posted = fake.reddit.posts.find((p) => p.postData?.kind === 'gazette')!;
    const md = posted.textFallback?.text ?? '';
    expect(md).toContain('**Guilds:** Brass 733, Teal 710');
    expect(md).toContain('**Guild Cup, 2026-W50:**');
    expect(md).toContain('**Crowd ribbons:** player1 (1)');
    expect(md).not.toMatch(/https?:|\]\(|www\./);
  });

  it('escapes a name that would turn into Markdown', async () => {
    login(1, '[click]_me*');
    await call('POST', '/api/race/start');
    advance(20_000);
    await call('POST', '/api/race/finish', goodFinish());
    at(`${NEXT}T00:00:00.000Z`);
    await call('POST', '/internal/cron/rollover');
    const md = fake.reddit.posts.find((p) => p.postData?.kind === 'gazette')!.textFallback?.text ?? '';
    expect(md).toContain(String.raw`\[click\]\_me\*`);
    expect(md).not.toContain('[click]');
  });

  it('keeps every key that holds a player to a TTL of at most 30 days', async () => {
    await busyDay();
    await call('POST', '/api/saboteur', { design: { machine: 'belfry', socket: 's1', partId: 'p_bad' } });
    login(1);
    await call('GET', '/api/town');
    expect(fake.redis.keys().length).toBeGreaterThan(20);
    expect(keysWithoutTtl()).toEqual([]);
  });
});
