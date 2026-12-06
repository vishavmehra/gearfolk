import { describe, expect, it } from 'vitest';
import { dayLabel, formatMs, liveLine, startNote, symptomLine } from '../../src/client/splash/format';
import { loopUrls, symptomPlayback } from '../../src/client/splash/video';
import { asLive, liveFromMessage } from '../../src/client/splash/live';
import { raceChannel } from '../../src/shared/channel';
import { INIT } from './fixtures';

describe('formatting', () => {
  it('formats elapsed time as m:ss and survives junk', () => {
    expect(formatMs(41_234)).toBe('0:41');
    expect(formatMs(125_000)).toBe('2:05');
    expect(formatMs(59_600)).toBe('1:00');
    expect(formatMs(-5)).toBe('0:00');
    expect(formatMs(Number.NaN)).toBe('0:00');
  });

  it('labels a UTC day', () => {
    expect(dayLabel('2026-12-08')).toBe('Tue 8 Dec');
    expect(dayLabel('not-a-day')).toBe('not-a-day');
  });

  it('writes the live line', () => {
    expect(liveLine({ racers: 12, bestMs: 41_000 }, true)).toBe('12 tinkerers raced today, best 0:41');
    expect(liveLine({ racers: 1, bestMs: 90_000 }, true)).toBe('1 tinkerer raced today, best 1:30');
    expect(liveLine({ racers: 3, bestMs: null }, true)).toBe('3 tinkerers raced today');
    expect(liveLine({ racers: 0, bestMs: null }, true)).toContain('Be the first');
    expect(liveLine({ racers: 5, bestMs: 50_000 }, false)).toBe('5 tinkerers raced that day, best 0:50');
    expect(liveLine({ racers: 0, bestMs: null }, false)).toBe('Nobody raced that day.');
  });

  it('describes each symptom without naming the part', () => {
    expect(symptomLine({ kind: 'short_runtime', seconds: 1.5 })).toBe('Runs for 1.5 s, then stops.');
    expect(symptomLine({ kind: 'speed_ratio', ratio: 2 })).toBe('Runs twice as fast as it should.');
    expect(symptomLine({ kind: 'speed_ratio', ratio: 1.2 })).toBe('Runs about 1.2 times too fast.');
    expect(symptomLine({ kind: 'speed_ratio', ratio: 10 / 12 })).toBe('Drags at about 83% of its speed.');
    expect(symptomLine({ kind: 'speed_ratio', ratio: 1 })).toBe('Runs a little off.');
  });

  it('says the right thing to a logged-out player, a past-day viewer and a player with a streak', () => {
    expect(startNote({ ...INIT, user: null })).toMatch(/Log in/);
    expect(startNote({ ...INIT, postDay: '2026-12-07' })).toMatch(/closed/);
    expect(startNote(INIT)).toMatch(/streak/i);
    expect(startNote({ ...INIT, user: { ...INIT.user!, rankedDone: true } })).toMatch(/on the board.*Streak: 3 days/);
    expect(startNote({ ...INIT, user: { ...INIT.user!, streak: 0 } })).toBeNull();
  });
});

describe('the loop', () => {
  it('plays a speed fault at the fault ratio and a spring fault for 1.5 s, once through', () => {
    expect(symptomPlayback({ kind: 'speed_ratio', ratio: 2 })).toEqual({ rate: 2, stopAfterMs: null });
    expect(symptomPlayback({ kind: 'short_runtime', seconds: 1.5 })).toEqual({ rate: 1, stopAfterMs: 1500 });
  });

  it('keeps the rate inside what a browser can play', () => {
    expect(symptomPlayback({ kind: 'speed_ratio', ratio: 40 }).rate).toBe(4);
    expect(symptomPlayback({ kind: 'speed_ratio', ratio: 0.01 }).rate).toBe(0.25);
  });

  it('names the three files per machine, relative to the page', () => {
    expect(loopUrls('windmill')).toEqual({ webm: './loops/windmill.webm', mp4: './loops/windmill.mp4', poster: './loops/windmill.jpg' });
  });
});

describe('realtime', () => {
  it('turns a day into a channel name the Devvit client accepts (letters, digits, underscores only)', () => {
    expect(raceChannel('2026-12-08')).toBe('race_2026_12_08');
    expect(raceChannel('2026-12-08')).toMatch(/^[a-zA-Z0-9_]+$/);
  });

  it('reads a finish message and rejects anything else', () => {
    const live = { racers: 4, bestMs: 39_000 };
    expect(liveFromMessage({ type: 'finish', live, top: [] })).toEqual(live);
    expect(liveFromMessage({ type: 'finish', live: { racers: 0, bestMs: null }, top: [] })).toEqual({ racers: 0, bestMs: null });
    expect(liveFromMessage({ type: 'other', live })).toBeNull();
    expect(liveFromMessage({ type: 'finish', live: { racers: 'many', bestMs: 1 } })).toBeNull();
    expect(liveFromMessage({ type: 'finish', live: { racers: -1, bestMs: 1 } })).toBeNull();
    expect(liveFromMessage({ type: 'finish', live: { racers: 2 } })).toBeNull();
    expect(liveFromMessage(null)).toBeNull();
    expect(liveFromMessage('finish')).toBeNull();
    expect(asLive({ racers: 2.9, bestMs: null })).toEqual({ racers: 2, bestMs: null });
  });
});
