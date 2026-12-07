import { describe, expect, it } from 'vitest';
import { dayHeading, dayLabel, dayStamp, formatMs, GRAND_SYMPTOM, guildChips, guildSummary, liveLine, PREVIEW_NOTE, startLabel, startNote, symptomLine } from '../../src/client/splash/format';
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
    expect(asLive({ racers: 2, bestMs: 9000, leadingGuild: 'teal' })).toEqual({ racers: 2, bestMs: 9000, leadingGuild: 'teal' });
    expect(asLive({ racers: 2, bestMs: 9000, leadingGuild: 'purple' })).toEqual({ racers: 2, bestMs: 9000 }); // not one of the four: dropped
  });
});

describe('the day stamp', () => {
  it('stamps a Saboteur Saturday with its designer, and a Grand Build without one', () => {
    expect(dayStamp({ isSaboteurDay: true, saboteurCredit: 'brass_owl' })).toEqual({ label: 'Saboteur Saturday', credit: 'Fault by u/brass_owl' });
    expect(dayStamp({ isSaboteurDay: true })).toEqual({ label: 'Saboteur Saturday' });
    expect(dayStamp({ isSaboteurDay: true, saboteurCredit: '  ' })).toEqual({ label: 'Saboteur Saturday' });
    expect(dayStamp({ isGrandBuildDay: true })).toEqual({ label: 'Grand Build Sunday' });
  });

  it('names a Grand Build Sunday in the day line and the Start label, and an ordinary day as before', () => {
    expect(dayHeading({ isGrandBuildDay: true }, 8, 'Music Box')).toBe('Day 8 · Grand Build Sunday');
    expect(dayHeading({}, 8, 'Music Box')).toBe('Day 8 · Music Box');
    expect(startLabel({ isGrandBuildDay: true }, true)).toBe("Start today's build");
    expect(startLabel({ isGrandBuildDay: true }, false)).toBe('Practice this build');
    expect(startLabel({}, true)).toBe("Start today's repair");
    expect(GRAND_SYMPTOM).toMatch(/seven stages/);
  });

  it('says Preview, plainly and everywhere, on a moderator\'s Grand Build preview post', () => {
    const init = { isGrandBuildDay: true, preview: true } as const;
    expect(dayStamp(init)).toEqual({ label: 'Grand Build · Preview' });
    expect(dayStamp({ ...init, isSaboteurDay: true })?.label).toBe('Grand Build · Preview');
    expect(dayHeading(init, 1, 'Music Box')).toBe('Grand Build · Preview'); // no day number: it is not a day of the season
    expect(startLabel(init, false)).toBe('Try the Grand Build (preview, not ranked)');
    expect(startNote({ ...init, today: '2026-12-08', postDay: '2026-01-04', user: null })).toMatch(/^Preview: practice only\. Nothing here is ranked/);
    expect(startNote({ ...init, today: '2026-12-08', postDay: '2026-01-04', user: { name: 'a', rankedDone: false, streak: 3, best: 0, flairOn: false } })).toBe(PREVIEW_NOTE);
    expect(liveLine({ racers: 0, bestMs: null }, false, true)).toBe('A preview: nobody races this one.');
    expect(liveLine({ racers: 0, bestMs: null }, false)).toBe('Nobody raced that day.'); // unchanged without the flag
  });

  it('leaves an ordinary day bare, and a Saboteur day outranks a Grand Build flag', () => {
    expect(dayStamp({})).toBeNull();
    expect(dayStamp({ isSaboteurDay: false, isGrandBuildDay: false, saboteurCredit: 'x' })).toBeNull();
    expect(dayStamp({ isSaboteurDay: true, isGrandBuildDay: true })?.label).toBe('Saboteur Saturday');
  });
});

describe('the guild strip', () => {
  const standings = [
    { guild: 'brass', score: 790, rank: 2 },
    { guild: 'teal', score: 812, rank: 1 },
    { guild: 'walnut', score: 0, rank: 3 },
  ] as const;

  it('orders by rank, labels each guild and lights the first once it has scored', () => {
    const chips = guildChips(standings);
    expect(chips.map((c) => c.label)).toEqual(['Teal', 'Brass', 'Walnut']);
    expect(chips.filter((c) => c.lead).map((c) => c.guild)).toEqual(['teal']);
    expect(chips[1]).toEqual({ guild: 'brass', label: 'Brass', score: 790, lead: false });
  });

  it('follows the live line\'s leader when it has moved, and lights nobody before anyone has scored', () => {
    expect(guildChips(standings, 'brass').filter((c) => c.lead).map((c) => c.guild)).toEqual(['brass']);
    expect(guildChips([{ guild: 'teal', score: 0 }, { guild: 'brass', score: 0 }]).some((c) => c.lead)).toBe(false);
  });

  it('shows just the leader when only the live line knows it, and nothing when it knows nothing', () => {
    expect(guildChips(undefined, 'lamplight')).toEqual([{ guild: 'lamplight', label: 'Lamplight', score: null, lead: true }]);
    expect(guildChips([], 'teal')).toHaveLength(1);
    expect(guildChips([])).toEqual([]);
    expect(guildChips(undefined)).toEqual([]);
  });

  it('reads the strip aloud', () => {
    expect(guildSummary(guildChips(standings))).toBe('Guilds today: Teal leads with 812, Brass 790, Walnut 0.');
    expect(guildSummary(guildChips(undefined, 'teal'))).toBe('Guilds today: Teal leads.');
    expect(guildSummary([])).toBe('');
  });
});
