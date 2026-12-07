import { describe, expect, it } from 'vitest';
import { ALL_LETTER_IDS } from '../../../src/shared/game/content';
import {
  DEFAULT_SETTINGS,
  freshSave,
  MAX_SAVE_CHARS,
  migrateSave,
  parseSave,
  SAVE_KEY,
  SAVE_VERSION,
  serializeSave,
  validateSave,
} from '../../../src/shared/game/save';
import { deepFreeze, playStory } from './helpers';

/** A valid save as raw JSON-ish data, to be broken one field at a time. */
const valid = (): Record<string, unknown> => JSON.parse(serializeSave(playStory()));
const withField = (key: string, value: unknown) => ({ ...valid(), [key]: value });
const reject = (data: unknown) => {
  const r = parseSave(typeof data === 'string' ? data : JSON.stringify(data));
  expect(r.status).toBe('corrupt');
  expect(r.save).toEqual(freshSave());
  expect(typeof r.reason).toBe('string');
};

describe('SaveV1 basics', () => {
  it('uses the specified key and version', () => {
    expect(SAVE_KEY).toBe('gearfolk.save');
    expect(SAVE_VERSION).toBe(1);
    expect(freshSave().version).toBe(1);
  });

  it('creates a valid fresh save for a new player, as a new object each time', () => {
    const a = freshSave();
    expect(validateSave(a).ok).toBe(true);
    expect(a.townPlaced).toBe(false);
    expect(a.dailyDone).toBeNull();
    expect(a.machines).toEqual([]);
    expect(Object.keys(a.letters)).toEqual([...ALL_LETTER_IDS]); // the story's letters, then the optional ones
    expect(a.settings).toEqual(DEFAULT_SETTINGS);
    expect(freshSave()).not.toBe(a);
    expect(freshSave().settings).not.toBe(a.settings);
  });

  it('has exactly the fields PRODUCT_SPEC §14 requires', () => {
    expect(Object.keys(freshSave()).sort()).toEqual(['dailyDone', 'learned', 'letters', 'machines', 'settings', 'townPlaced', 'version']);
    expect(Object.keys(freshSave().settings).sort()).toEqual(['difficulty', 'easySnap', 'gazeMode', 'night', 'rayMode', 'townLights', 'vibration', 'xrayHint']);
    expect(freshSave().settings.difficulty).toBeNull(); // chosen at the first build (ADR-050)
  });
});

describe('loading', () => {
  it('treats nothing stored as a new player ("migration from nothing")', () => {
    const r = parseSave(null);
    expect(r.status).toBe('fresh');
    expect(r.save).toEqual(freshSave());
  });

  it('round-trips a played save exactly', () => {
    const played = playStory();
    const r = parseSave(serializeSave(played));
    expect(r.status).toBe('loaded');
    expect(r.save).toEqual(played);
  });

  it('keeps letters, built and placed machines, daily completion and settings across a reload', () => {
    const played = {
      ...playStory(),
      townPlaced: true,
      dailyDone: '2026-11-14',
      settings: { easySnap: true, gazeMode: false, rayMode: true, xrayHint: false, night: true, vibration: false, townLights: 'night' as const, difficulty: 'master' as const },
    };
    const r = parseSave(serializeSave(played));
    expect(r.status).toBe('loaded');
    expect(r.save.townPlaced).toBe(true);
    expect(r.save.dailyDone).toBe('2026-11-14');
    expect(r.save.settings).toEqual({ easySnap: true, gazeMode: false, rayMode: true, xrayHint: false, night: true, vibration: false, townLights: 'night', difficulty: 'master' });
    expect(r.save.letters.letter_5).toBe('completed');
    expect(r.save.machines.find((m) => m.blueprintId === 'windmill')).toEqual({ blueprintId: 'windmill', built: true, placed: true, plotId: 'plot_windmill' });
  });

  it('defaults a missing settings object and missing individual settings (SAVE §4.5)', () => {
    const noSettings = valid();
    delete noSettings.settings;
    expect(parseSave(JSON.stringify(noSettings)).save.settings).toEqual(DEFAULT_SETTINGS);
    const partial = { ...valid(), settings: { gazeMode: true } };
    expect(parseSave(JSON.stringify(partial)).save.settings).toEqual({ ...DEFAULT_SETTINGS, gazeMode: true });
  });

  it('treats a letter missing from the map as still locked', () => {
    const data = { ...valid(), letters: { letter_1: 'available' } };
    const r = parseSave(JSON.stringify(data));
    expect(r.status).toBe('loaded');
    expect(r.save.letters.letter_1).toBe('available');
    expect(r.save.letters.letter_2).toBe('locked');
  });
});

describe('the Vibration and Town lights settings', () => {
  const withSettings = (settings: unknown) => parseSave(JSON.stringify({ ...valid(), settings }));

  it('start on (a short buzz) and auto (the device clock lights the town), also for a save written before they existed', () => {
    expect(DEFAULT_SETTINGS.vibration).toBe(true);
    expect(DEFAULT_SETTINGS.townLights).toBe('auto');
    const old = withSettings({ easySnap: true, gazeMode: false, xrayHint: true, night: false });
    expect(old.status).toBe('loaded');
    expect(old.save.settings.vibration).toBe(true);
    expect(old.save.settings.townLights).toBe('auto');
  });

  it.each(['auto', 'day', 'night'] as const)('keeps Town lights %s and Vibration off across a reload', (lights) => {
    const r = withSettings({ ...DEFAULT_SETTINGS, townLights: lights, vibration: false });
    expect(r.status).toBe('loaded');
    const again = parseSave(serializeSave(r.save));
    expect(again.save.settings.townLights).toBe(lights);
    expect(again.save.settings.vibration).toBe(false);
  });

  it('rejects a Town lights value that is not auto, day or night, and a Vibration that is not a boolean', () => {
    for (const bad of ['dusk', 'Day', '', 1, true, null, {}]) {
      const r = withSettings({ ...DEFAULT_SETTINGS, townLights: bad });
      expect(r.status, JSON.stringify(bad)).toBe('corrupt');
      expect(r.reason).toBe('townLights is not auto, day or night');
    }
    expect(withSettings({ ...DEFAULT_SETTINGS, vibration: 'on' }).status).toBe('corrupt');
  });
});

describe('the build difficulty setting (ADR-050)', () => {
  const withSettings = (settings: unknown) => parseSave(JSON.stringify({ ...valid(), settings }));

  it('is null in a new save and in a save written before it existed, with no version bump', () => {
    const old = { easySnap: true, gazeMode: false, xrayHint: true, night: false };
    const r = withSettings(old);
    expect(r.status).toBe('loaded');
    expect(r.save.settings).toEqual({ ...old, rayMode: false, vibration: true, townLights: 'auto', difficulty: null });
    expect(SAVE_VERSION).toBe(1);
  });

  it.each(['relaxed', 'standard', 'master'] as const)('keeps %s across a reload', (level) => {
    const r = withSettings({ ...DEFAULT_SETTINGS, difficulty: level });
    expect(r.status).toBe('loaded');
    expect(r.save.settings.difficulty).toBe(level);
    expect(parseSave(serializeSave(r.save)).save.settings.difficulty).toBe(level);
  });

  it('accepts an explicit null and rejects anything that is not a level or null', () => {
    expect(withSettings({ ...DEFAULT_SETTINGS, difficulty: null }).save.settings.difficulty).toBeNull();
    for (const bad of ['hard', 'Standard', '', 1, true, {}, []]) {
      const r = withSettings({ ...DEFAULT_SETTINGS, difficulty: bad });
      expect(r.status, JSON.stringify(bad)).toBe('corrupt');
      expect(r.reason).toBe('difficulty is not a known level or null');
    }
  });

  it('is never read from a boolean setting key: a level where a flag belongs is still corruption', () => {
    expect(withSettings({ ...DEFAULT_SETTINGS, night: 'master' }).status).toBe('corrupt');
  });
});

describe('the Well and the Belfry in a save (ADR-048)', () => {
  /** A save written before they existed: six letters, four machines, version 1 (what a player who finished the story in an earlier build has). */
  const sixLetters = (): Record<string, unknown> => {
    const data = valid();
    const letters = data.letters as Record<string, string>;
    delete letters.letter_7;
    delete letters.letter_8;
    data.machines = (data.machines as Array<{ blueprintId: string }>).filter((m) => m.blueprintId !== 'well' && m.blueprintId !== 'belfry');
    return data;
  };

  it('still loads an older version 1 save: Letters 7 and 8 are simply locked, and the four machines are as they were', () => {
    const r = parseSave(JSON.stringify(sixLetters()));
    expect(r.status).toBe('loaded');
    expect(r.save.version).toBe(1);
    expect(r.save.letters).toMatchObject({ letter_5: 'completed', letter_6: 'completed', letter_7: 'locked', letter_8: 'locked' });
    expect(r.save.machines.map((m) => m.blueprintId).sort()).toEqual(['carousel', 'clock_tower', 'music_box', 'windmill']);
    expect(Object.keys(r.save.letters)).toEqual([...ALL_LETTER_IDS]); // the map is whole again
  });

  it('round-trips both machines on their own plots and rejects each on the other plot', () => {
    const r = parseSave(serializeSave(playStory()));
    expect(r.status).toBe('loaded');
    expect(r.save.machines.find((m) => m.blueprintId === 'well')).toEqual({ blueprintId: 'well', built: true, placed: true, plotId: 'plot_well' });
    expect(r.save.machines.find((m) => m.blueprintId === 'belfry')).toEqual({ blueprintId: 'belfry', built: true, placed: true, plotId: 'plot_belfry' });
    const swap = (machine: string, plot: string) => ({ ...valid(), machines: (valid().machines as Array<Record<string, unknown>>).map((m) => (m.blueprintId === machine ? { ...m, plotId: plot } : m)) });
    reject(swap('well', 'plot_belfry'));
    reject(swap('belfry', 'plot_well'));
  });

  it('does not accept Letter 8 before Letter 7, nor a Letter 9', () => {
    const letters = { ...(valid().letters as Record<string, string>), letter_7: 'accepted', letter_8: 'available' };
    reject({ ...valid(), letters });
    reject({ ...valid(), letters: { ...(valid().letters as Record<string, string>), letter_9: 'locked' } });
  });
});

describe('rejecting corrupt or foreign data (SAVE §9)', () => {
  it.each([
    ['empty string', ''],
    ['not JSON', 'not json at all'],
    ['truncated JSON', '{"version":1,"townPla'],
    ['a JSON string', '"gearfolk"'],
    ['a number', '42'],
    ['null', 'null'],
    ['an array', '[1,2,3]'],
    ['an empty object', '{}'],
    ['another app\'s object', '{"theme":"dark","user":{"name":"x"}}'],
  ])('falls back to a fresh save for %s', (_name, raw) => reject(raw));

  it.each([
    ['version 0', withField('version', 0)],
    ['version as text', withField('version', '1')],
    ['fractional version', withField('version', 1.5)],
    ['negative version', withField('version', -1)],
    ['missing version', (() => { const d = valid(); delete d.version; return d; })()],
    ['townPlaced as text', withField('townPlaced', 'yes')],
    ['letters as array', withField('letters', ['letter_1'])],
    ['letters as null', withField('letters', null)],
    ['unknown letter id', withField('letters', { ...(valid().letters as object), letter_99: 'completed' })],
    ['invalid letter status', withField('letters', { ...(valid().letters as object), letter_1: 'done' })],
    ['letter status as number', withField('letters', { ...(valid().letters as object), letter_1: 3 })],
    ['letters out of order', withField('letters', { letter_1: 'locked', letter_2: 'accepted' })],
    ['a later letter ahead of an unfinished one', withField('letters', { letter_1: 'completed', letter_2: 'available', letter_3: 'available' })],
    ['machines as object', withField('machines', {})],
    ['too many machines', withField('machines', Array.from({ length: 5 }, () => ({ blueprintId: 'music_box', built: true, placed: false })))],
    ['machine as string', withField('machines', ['music_box'])],
    ['unknown blueprint', withField('machines', [{ blueprintId: 'steam_engine', built: true, placed: false }])],
    ['duplicate machine', withField('machines', [{ blueprintId: 'music_box', built: true, placed: false }, { blueprintId: 'music_box', built: true, placed: false }])],
    ['machine flags as text', withField('machines', [{ blueprintId: 'music_box', built: 'true', placed: false }])],
    ['placed but not built', withField('machines', [{ blueprintId: 'music_box', built: false, placed: true, plotId: 'plot_music_box' }])],
    ['placed without a plot', withField('machines', [{ blueprintId: 'music_box', built: true, placed: true }])],
    ['unknown plot', withField('machines', [{ blueprintId: 'music_box', built: true, placed: true, plotId: 'plot_moon' }])],
    ['machine on another machine\'s plot', withField('machines', [{ blueprintId: 'music_box', built: true, placed: true, plotId: 'plot_carousel' }])],
    ['plot without placement', withField('machines', [{ blueprintId: 'music_box', built: true, placed: false, plotId: 'plot_music_box' }])],
    ['dailyDone as number', withField('dailyDone', 20261114)],
    ['dailyDone as undefined', (() => { const d = valid(); delete d.dailyDone; return d; })()],
    ['dailyDone not a date', withField('dailyDone', 'yesterday')],
    ['dailyDone impossible date', withField('dailyDone', '2026-02-30')],
    ['dailyDone unpadded', withField('dailyDone', '2026-1-5')],
    ['settings as array', withField('settings', [])],
    ['setting as text', withField('settings', { ...DEFAULT_SETTINGS, easySnap: 'on' })],
    ['an unknown difficulty', withField('settings', { ...DEFAULT_SETTINGS, difficulty: 'nightmare' })],
    ['difficulty as a boolean', withField('settings', { ...DEFAULT_SETTINGS, difficulty: true })],
  ])('rejects a save with %s', (_name, data) => reject(data));

  it('rejects an oversized value without parsing it', () => {
    const huge = JSON.stringify({ ...valid(), pad: 'x'.repeat(MAX_SAVE_CHARS) });
    const r = parseSave(huge);
    expect(r.status).toBe('corrupt');
    expect(r.reason).toBe('too large');
  });

  it('is not fooled by __proto__ or constructor keys, and pollutes nothing', () => {
    const raw = `{"__proto__":{"polluted":true},"version":1,"townPlaced":false,"letters":{"__proto__":"completed"},"machines":[],"dailyDone":null}`;
    expect(parseSave(raw).status).toBe('corrupt'); // an unknown letter id
    const raw2 = `{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"version":1,"townPlaced":false,"letters":{},"machines":[],"dailyDone":null}`;
    const r = parseSave(raw2);
    expect(r.status).toBe('loaded'); // unknown top-level keys are dropped, not interpreted
    expect(Object.keys(r.save).sort()).toEqual(['dailyDone', 'learned', 'letters', 'machines', 'settings', 'townPlaced', 'version']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((r.save as unknown as Record<string, unknown>).polluted).toBeUndefined();
    reject(`{"version":1,"townPlaced":false,"letters":{},"machines":[{"__proto__":{"blueprintId":"music_box"}}],"dailyDone":null}`);
  });
});

describe('versions (SAVE §10)', () => {
  it('does not reinterpret a newer save: it reports it and starts fresh in memory', () => {
    const r = parseSave(JSON.stringify({ ...valid(), version: 2, somethingNew: true }));
    expect(r.status).toBe('newer-version');
    expect(r.save).toEqual(freshSave());
  });

  it('treats an older or unknown version number as unreadable, not newer', () => {
    expect(migrateSave({ ...valid(), version: 0 }).status).toBe('corrupt');
    expect(migrateSave({ ...valid(), version: 'two' }).status).toBe('corrupt');
  });
});

describe('validateSave', () => {
  it('returns a canonical copy and never the input, and does not mutate the input', () => {
    const input = deepFreeze({ ...valid(), extra: { nested: true } });
    const out = validateSave(input);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.save).not.toBe(input);
      expect('extra' in out.save).toBe(false);
    }
  });

  it('never throws on arbitrary input', () => {
    for (const junk of [undefined, null, 0, NaN, '', 'x', true, [], {}, () => 1, Symbol('s'), { version: 1 }, { version: 1, townPlaced: true, letters: null }]) {
      expect(() => validateSave(junk)).not.toThrow();
      expect(validateSave(junk).ok).toBe(false);
    }
  });
});

describe('the difficulty setting (ADR-050, no version bump)', () => {
  it('is null until the player answers the choice card, in a fresh save and in a save written before it existed', () => {
    expect(freshSave().settings.difficulty).toBeNull();
    const old = valid();
    old.settings = { easySnap: true, gazeMode: false, xrayHint: true, night: false }; // the four booleans of every earlier build
    const r = parseSave(JSON.stringify(old));
    expect(r.status).toBe('loaded');
    expect(r.save.settings).toEqual({ easySnap: true, gazeMode: false, rayMode: false, xrayHint: true, night: false, vibration: true, townLights: 'auto', difficulty: null });
    expect(SAVE_VERSION).toBe(1);
  });

  it('keeps each of the three levels, and an explicit null, across a reload', () => {
    for (const difficulty of ['relaxed', 'standard', 'master', null] as const) {
      const played = { ...playStory(), settings: { ...DEFAULT_SETTINGS, difficulty } };
      const r = parseSave(serializeSave(played));
      expect(r.status).toBe('loaded');
      expect(r.save.settings.difficulty).toBe(difficulty);
    }
  });

  it('defaults a missing difficulty without touching the other settings', () => {
    const r = parseSave(JSON.stringify({ ...valid(), settings: { gazeMode: true } }));
    expect(r.save.settings).toEqual({ ...DEFAULT_SETTINGS, gazeMode: true, difficulty: null });
  });
});
