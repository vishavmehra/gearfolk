import { describe, expect, it } from 'vitest';
import { asShow, clockOffset, SHOW_CHANNEL, SHOW_MS, SHOW_SEATS, SHOW_TIMELINE, showClock, showFromMessage } from '../../src/shared/show';

const SHOW = { season: 2, town: 'Tockton', startAt: 1_000_000, top: [{ name: 'brassfox', snoovatarUrl: 'https://i.example/a.png' }, { name: 'lampwick' }] };

describe('asShow and showFromMessage: the channel and the endpoint are untrusted', () => {
  it('accepts a well-formed show and keeps only the known fields', () => {
    expect(asShow({ ...SHOW, day: '2026-12-21', source: 'cron' })).toEqual(SHOW);
    expect(showFromMessage({ type: 'show', show: SHOW, now: 5 })).toEqual({ show: SHOW, now: 5 });
  });

  it('refuses the wrong shape', () => {
    for (const bad of [null, 'x', 7, [], {}, { ...SHOW, season: 0 }, { ...SHOW, season: 1.5 }, { ...SHOW, town: '' }, { ...SHOW, town: 'x'.repeat(41) }, { ...SHOW, startAt: Number.NaN }, { ...SHOW, startAt: 'now' }, { ...SHOW, top: 'p1' }, { ...SHOW, top: [{ name: 4 }] }, { ...SHOW, top: [null] }]) {
      expect(asShow(bad)).toBeNull();
    }
    expect(showFromMessage({ type: 'finish', show: SHOW, now: 1 })).toBeNull();
    expect(showFromMessage({ type: 'show', show: SHOW })).toBeNull();
    expect(showFromMessage({ type: 'show', show: { ...SHOW, top: 3 }, now: 1 })).toBeNull();
    expect(showFromMessage(undefined)).toBeNull();
  });

  it('drops seats past the eighth and an avatar address that is not a string or is absurdly long', () => {
    const top = Array.from({ length: 12 }, (_, i) => ({ name: `p${i}`, snoovatarUrl: i === 1 ? 'x'.repeat(513) : i === 2 ? (7 as unknown as string) : undefined }));
    const show = asShow({ ...SHOW, top })!;
    expect(show.top).toHaveLength(SHOW_SEATS);
    expect(show.top[1]).toEqual({ name: 'p1' });
    expect(show.top[2]).toEqual({ name: 'p2' });
  });

  it('names an installation-wide channel that connectRealtime accepts', () => {
    expect(SHOW_CHANNEL).toBe('gearfolk_show');
    expect(SHOW_CHANNEL).toMatch(/^[A-Za-z0-9_]+$/);
  });
});

describe('clockOffset', () => {
  it('places the server clock mid-flight: a page 2 s slow and a 300 ms round trip', () => {
    const server = 100_000;
    const slowBy = 2_000;
    const sentAt = server - slowBy - 150; // the page clock when it asked
    const receivedAt = server - slowBy + 150;
    expect(clockOffset(server, sentAt, receivedAt)).toBe(slowBy);
    expect(receivedAt + clockOffset(server, sentAt, receivedAt) - 150).toBe(server);
  });

  it('is negative for a page whose clock runs ahead', () => {
    expect(clockOffset(1_000, 5_000, 5_100)).toBe(-4_050);
  });
});

describe('the timeline', () => {
  it('lasts the show: every scene starts after the one before, and the last has room to be read', () => {
    expect(SHOW_MS).toBe(40_000);
    expect(SHOW_TIMELINE.map((p) => p.phase)).toEqual(['curtain', 'house', 'rise', 'bows', 'fall', 'card']);
    SHOW_TIMELINE.forEach((p, i) => i > 0 && expect(p.at).toBeGreaterThan(SHOW_TIMELINE[i - 1]!.at));
    expect(SHOW_MS - SHOW_TIMELINE.at(-1)!.at).toBeGreaterThanOrEqual(4_000);
  });

  it('says which scene is on at a time: waiting, each scene, over', () => {
    const s = { startAt: 1_000_000 };
    expect(showClock(s, 990_000)).toEqual({ phase: 'waiting', next: 10_000 });
    expect(showClock(s, 1_000_000)).toEqual({ phase: 'curtain', next: 4_000 });
    expect(showClock(s, 1_003_999)).toEqual({ phase: 'curtain', next: 1 });
    expect(showClock(s, 1_004_000)).toEqual({ phase: 'house', next: 11_000 });
    expect(showClock(s, 1_016_000)).toEqual({ phase: 'rise', next: 8_000 });
    expect(showClock(s, 1_030_000)).toEqual({ phase: 'bows', next: 2_000 });
    expect(showClock(s, 1_033_000)).toEqual({ phase: 'fall', next: 2_000 });
    expect(showClock(s, 1_039_000)).toEqual({ phase: 'card', next: 1_000 });
    expect(showClock(s, 1_040_000)).toEqual({ phase: 'over', next: 0 });
    expect(showClock(s, 9_999_999)).toEqual({ phase: 'over', next: 0 });
  });
});
