import { describe, expect, it } from 'vitest';
import { CLOSING_CARD, type MachineId, type PlotId } from '../../../src/shared/game/content';
import { drawablePool } from '../../../src/shared/game/daily';
import { dateKey } from '../../../src/shared/game/date';
import { GameSession } from '../../../src/client/world/game/session';
import { parseSave, SAVE_KEY } from '../../../src/shared/game/save';
import { FakeStorage } from './helpers';

const TODAY = '2026-11-14';

/** One accepted command: it must return true. */
function ok(accepted: boolean, what: string): void {
  expect(accepted, what).toBe(true);
}

/** Letter 1 to Letter n done through the real commands. */
function playUntil(game: GameSession, lastLetter: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8): void {
  const build = (n: number, machine: MachineId, plot: PlotId) => {
    ok(game.acceptLetter(`letter_${n}` as 'letter_1'), `accept ${n}`);
    ok(game.assemblyComplete(), `assembled ${n}`);
    ok(game.machineRanCorrectly(machine), `ran ${n}`);
    ok(game.machinePlaced(machine, plot), `placed ${n}`);
  };
  const repair = (n: number, id: 'worn_spring' | 'wrong_gear', machine: 'music_box' | 'windmill', plot: 'plot_music_box' | 'plot_windmill') => {
    ok(game.acceptLetter(`letter_${n}` as 'letter_2'), `accept ${n}`);
    ok(game.assemblyComplete(), `assembled ${n}`);
    ok(game.repairVerified(id), `repaired ${n}`);
    ok(game.machineRanCorrectly(machine), `ran ${n}`);
    ok(game.machinePlaced(machine, plot), `placed ${n}`);
  };
  ok(game.openTrunk(), 'trunk');
  build(1, 'music_box', 'plot_music_box');
  if (lastLetter >= 2) repair(2, 'worn_spring', 'music_box', 'plot_music_box');
  if (lastLetter >= 3) build(3, 'carousel', 'plot_carousel');
  if (lastLetter >= 4) build(4, 'windmill', 'plot_windmill');
  if (lastLetter >= 5) repair(5, 'wrong_gear', 'windmill', 'plot_windmill');
  if (lastLetter >= 6) build(6, 'clock_tower', 'plot_clock_tower');
  if (lastLetter >= 7) build(7, 'well', 'plot_well');
  if (lastLetter >= 8) build(8, 'belfry', 'plot_belfry');
}

describe('GameSession: the core loop', () => {
  it('starts a new player at the trunk introduction with no letter', () => {
    const game = new GameSession({ storage: new FakeStorage() });
    expect(game.mode).toBe('intro');
    expect(game.loadStatus).toBe('fresh');
    expect(game.letter).toBeNull();
    expect(game.closing).toBeNull();
  });

  it('walks the first machine from the trunk to a woken plot, one legal step at a time', () => {
    const game = new GameSession({ storage: new FakeStorage() });
    ok(game.openTrunk(), 'open the trunk');
    expect([game.mode, game.letter?.id, game.save.letters.letter_1]).toEqual(['town', 'letter_1', 'available']);
    ok(game.acceptLetter('letter_1'), 'accept');
    expect([game.mode, game.save.letters.letter_1]).toEqual(['build', 'accepted']);
    ok(game.assemblyComplete(), 'assembly complete');
    expect(game.mode).toBe('wind');
    ok(game.machineRanCorrectly('music_box'), 'machine ran');
    expect(game.mode).toBe('place');
    expect(game.save.machines).toEqual([{ blueprintId: 'music_box', built: true, placed: false }]);
    expect(game.save.letters.letter_1).toBe('accepted'); // run, but not placed yet
    ok(game.machinePlaced('music_box', 'plot_music_box'), 'placed');
    expect(game.mode).toBe('town');
    expect(game.save.letters).toMatchObject({ letter_1: 'completed', letter_2: 'available' });
    expect(game.letter?.id).toBe('letter_2');
  });

  it('refuses commands that are not legal right now, and changes nothing', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    expect(game.acceptLetter('letter_1')).toBe(false); // intro, letter locked
    expect(game.assemblyComplete()).toBe(false);
    expect(game.machineRanCorrectly('music_box')).toBe(false);
    expect(game.machinePlaced('music_box', 'plot_music_box')).toBe(false);
    expect(game.openGift()).toBe(false);
    expect(game.resume()).toBe(false);
    ok(game.openTrunk(), 'trunk');
    expect(game.openTrunk()).toBe(false); // twice
    expect(game.acceptLetter('letter_2')).toBe(false); // locked
    expect(game.machinePlaced('music_box', 'plot_music_box')).toBe(false); // never built
    ok(game.acceptLetter('letter_1'), 'accept');
    expect(game.acceptLetter('letter_1')).toBe(false); // already building
    ok(game.assemblyComplete(), 'assembled');
    ok(game.machineRanCorrectly('music_box'), 'ran');
    expect(game.machinePlaced('music_box', 'plot_carousel')).toBe(false); // someone else's plot
    expect(game.mode).toBe('place');
    expect(game.save.letters.letter_1).toBe('accepted');
    expect(storage.writes).toBe(3); // trunk, accept, built. The refusals wrote nothing.
  });

  it('does not leave Wind for a machine that cannot count as built, so Place is never a dead end', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    ok(game.openTrunk(), 'trunk');
    ok(game.acceptLetter('letter_1'), 'accept');
    ok(game.assemblyComplete(), 'assembled');
    const writes = storage.writes;
    expect(game.machineRanCorrectly('carousel')).toBe(false); // its letter is still locked
    expect(game.machineRanCorrectly('clock_tower')).toBe(false); // its letter is still locked
    expect(game.mode).toBe('wind');
    expect(game.save.machines).toEqual([]);
    expect(storage.writes).toBe(writes);
    ok(game.machineRanCorrectly('music_box'), 'the machine of the accepted letter');
    expect(game.mode).toBe('place');
  });

  it('sends a wrong or jammed machine back to Build and lets the player try again', () => {
    const game = new GameSession({ storage: null });
    ok(game.openTrunk(), 'trunk');
    ok(game.acceptLetter('letter_1'), 'accept');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.backToBuild(), 'back');
    expect(game.mode).toBe('build');
    ok(game.assemblyComplete(), 'assembled again');
    expect(game.mode).toBe('wind');
  });

  it('plays the whole story to the closing card without the daily repair (DAILY-05)', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 8);
    expect(game.save.dailyDone).toBeNull();
    expect(game.closing).toBe(CLOSING_CARD);
    expect(game.letter?.optional).toBe(true); // the story has no letter left; only the optional ones come after it
    expect(game.mode).toBe('town');
  });

  it('ends the story after Letter 5 when the Clock Tower is cut', () => {
    const game = new GameSession({ storage: null, progression: { clockTower: false } });
    playUntil(game, 5);
    expect(game.closing).toBe(CLOSING_CARD);
    expect(game.letter?.optional).toBe(true);
    expect(game.save.letters.letter_6).toBe('locked');
  });

  it('shows Letter 6 and moves the closing card behind it: the Clock Tower is on by default (ADR-047)', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 5);
    expect(game.closing).toBeNull();
    expect(game.letter?.id).toBe('letter_6');
    ok(game.acceptLetter('letter_6'), 'accept 6');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.machineRanCorrectly('clock_tower'), 'ran');
    ok(game.machinePlaced('clock_tower', 'plot_clock_tower'), 'placed');
    expect(game.closing).toBeNull(); // the story goes on: the Gardener writes next (ADR-048)
    expect(game.letter?.id).toBe('letter_7');
  });

  it('writes the Gardener, then the Bell-ringer, and ends on the closing card behind Letter 8 (ADR-048)', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 6);
    expect(game.letter).toMatchObject({ id: 'letter_7', sender: 'Gardener', objective: { type: 'build_and_run', blueprintId: 'well' } });
    ok(game.acceptLetter('letter_7'), 'accept 7');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.machineRanCorrectly('well'), 'ran');
    expect(game.machinePlaced('well', 'plot_belfry')).toBe(false); // only its own plot
    ok(game.machinePlaced('well', 'plot_well'), 'placed');
    expect(game.closing).toBeNull();
    expect(game.letter).toMatchObject({ id: 'letter_8', sender: 'Bell-ringer' });
    ok(game.acceptLetter('letter_8'), 'accept 8');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.machineRanCorrectly('belfry'), 'ran');
    ok(game.machinePlaced('belfry', 'plot_belfry'), 'placed');
    expect(game.closing).toBe(CLOSING_CARD);
    expect(game.letter?.optional).toBe(true); // no story letter is left: the optional repair letters come after Letter 8, behind the closing card
  });

  it('offers Letter 7 to a player whose save from an older build ended on the closing card after Letter 6 (ADR-048)', () => {
    const first = new GameSession({ storage: new FakeStorage() });
    playUntil(first, 6);
    const data = JSON.parse(JSON.stringify(first.save)) as { letters: Record<string, string>; machines: unknown[] };
    delete data.letters.letter_7;
    delete data.letters.letter_8;
    const storage = new FakeStorage({ [SAVE_KEY]: JSON.stringify(data) });
    const returning = new GameSession({ storage });
    expect(returning.loadStatus).toBe('loaded');
    expect(returning.save.letters.letter_7).toBe('available'); // settle unlocks it on load, as it did for Letter 6
    expect(returning.letter?.id).toBe('letter_7');
    expect(returning.closing).toBeNull();
  });

  it('keeps the Belfry out of the story when it is cut: Letter 7 is then the last (ADR-048 cut order)', () => {
    const game = new GameSession({ storage: null, progression: { clockTower: true, belfry: false } });
    playUntil(game, 7);
    expect(game.closing).toBe(CLOSING_CARD);
    expect(game.save.letters.letter_8).toBe('locked');
  });
});

describe('GameSession: saving (SAVE_PERSISTENCE_SPEC §6)', () => {
  it('writes once per meaningful change and never otherwise', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    ok(game.townPlaced(), 'town placed');
    expect(game.townPlaced()).toBe(false); // already placed: no write
    ok(game.openTrunk(), 'trunk');
    ok(game.acceptLetter('letter_1'), 'accept');
    ok(game.assemblyComplete(), 'assembled'); // a mode change only
    ok(game.machineRanCorrectly('music_box'), 'ran'); // built
    ok(game.pause(), 'pause');
    ok(game.resume(), 'resume');
    ok(game.machinePlaced('music_box', 'plot_music_box'), 'placed'); // placed and letter completed in one write
    expect(storage.writes).toBe(5);
    ok(game.setSetting('easySnap', true), 'setting');
    expect(game.setSetting('easySnap', true)).toBe(false); // unchanged
    expect(storage.writes).toBe(6);
    for (let frame = 0; frame < 500; frame++) game.can('pause'); // reading state is free
    expect(storage.writes).toBe(6);
  });

  it('restores progress after a reload', () => {
    const storage = new FakeStorage();
    const first = new GameSession({ storage });
    playUntil(first, 3);
    first.townPlaced();
    first.setSetting('gazeMode', true);

    const second = new GameSession({ storage });
    expect(second.loadStatus).toBe('loaded');
    expect(second.save).toEqual(first.save);
    expect(second.mode).toBe('town'); // the trunk plays once
    expect(second.letter?.id).toBe('letter_4');
    expect(second.save.townPlaced).toBe(true);
    expect(second.save.settings.gazeMode).toBe(true);
    ok(second.acceptLetter('letter_4'), 'carry on');
  });

  it('saves the Vibration and Town lights settings, writes only when they change, and brings them back after a reload', () => {
    const storage = new FakeStorage();
    const first = new GameSession({ storage });
    expect(first.save.settings.vibration).toBe(true);
    expect(first.save.settings.townLights).toBe('auto');
    const writes = storage.writes;
    expect(first.setTownLights('auto')).toBe(false); // unchanged: nothing written
    expect(storage.writes).toBe(writes);
    ok(first.setTownLights('night'), 'town lights');
    ok(first.setSetting('vibration', false), 'vibration');
    expect(storage.writes).toBe(writes + 2);
    const second = new GameSession({ storage });
    expect(second.save.settings.townLights).toBe('night');
    expect(second.save.settings.vibration).toBe(false);
  });

  it('resumes a half-finished letter from the town, not from a half-built machine', () => {
    const storage = new FakeStorage();
    const first = new GameSession({ storage });
    ok(first.openTrunk(), 'trunk');
    ok(first.acceptLetter('letter_1'), 'accept');
    const second = new GameSession({ storage });
    expect(second.mode).toBe('town');
    expect(second.save.letters.letter_1).toBe('accepted');
    expect(second.letter?.id).toBe('letter_1');
  });

  it('lets a reloaded player start the accepted letter again, writing nothing and finishing it normally', () => {
    const storage = new FakeStorage();
    const first = new GameSession({ storage });
    ok(first.openTrunk(), 'trunk');
    ok(first.acceptLetter('letter_1'), 'accept');
    const second = new GameSession({ storage });
    const writes = storage.writes;
    ok(second.acceptLetter('letter_1'), 'take it up again');
    expect([second.mode, second.save.letters.letter_1]).toEqual(['build', 'accepted']);
    expect(storage.writes).toBe(writes); // progression did not change, so nothing is saved
    expect(second.acceptLetter('letter_1')).toBe(false); // already building
    expect(second.acceptLetter('letter_3')).toBe(false); // locked letters stay locked
    ok(second.assemblyComplete(), 'assembled');
    ok(second.machineRanCorrectly('music_box'), 'ran');
    ok(second.machinePlaced('music_box', 'plot_music_box'), 'placed');
    expect(second.save.letters).toMatchObject({ letter_1: 'completed', letter_2: 'available' });
  });

  it('does not reopen a completed letter', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 1);
    expect(game.acceptLetter('letter_1')).toBe(false);
    expect(game.mode).toBe('town');
  });

  it('keeps running on memory when storage fails, and says so', () => {
    const storage = new FakeStorage();
    storage.failSet = true;
    const game = new GameSession({ storage });
    expect(game.persisted).toBe(true); // nothing has failed yet
    ok(game.openTrunk(), 'trunk');
    expect(game.persisted).toBe(false);
    expect(game.save.letters.letter_1).toBe('available');
    storage.failSet = false;
    ok(game.acceptLetter('letter_1'), 'accept');
    expect(game.persisted).toBe(true);
    expect(parseSave(storage.data.get(SAVE_KEY) ?? null).save.letters.letter_1).toBe('accepted');
  });

  it('survives storage that cannot even be read', () => {
    const storage = new FakeStorage();
    storage.failGet = storage.failSet = storage.failRemove = true;
    const game = new GameSession({ storage });
    expect(game.mode).toBe('intro');
    ok(game.openTrunk(), 'trunk');
    ok(game.pause(), 'pause');
    ok(game.requestRestart(), 'request');
    ok(game.confirmRestart(), 'confirm');
    expect(game.mode).toBe('intro');
  });

  it('starts fresh from corrupt data and leaves a newer save untouched until a confirmed restart', () => {
    const corrupt = new GameSession({ storage: new FakeStorage({ [SAVE_KEY]: '{oops' }) });
    expect(corrupt.loadStatus).toBe('corrupt');
    expect(corrupt.mode).toBe('intro');

    const newer = JSON.stringify({ version: 2, future: true });
    const storage = new FakeStorage({ [SAVE_KEY]: newer });
    const game = new GameSession({ storage });
    expect(game.loadStatus).toBe('newer-version');
    ok(game.openTrunk(), 'play on in memory');
    expect(game.persisted).toBe(false);
    expect(storage.data.get(SAVE_KEY)).toBe(newer);
    ok(game.pause(), 'pause');
    ok(game.requestRestart(), 'request');
    ok(game.confirmRestart(), 'confirm');
    expect(storage.data.has(SAVE_KEY)).toBe(false);
    ok(game.openTrunk(), 'trunk again');
    expect(game.persisted).toBe(true);
  });
});

describe('GameSession: pause and restart (PRODUCT_SPEC §17, SAVE §12)', () => {
  it('pauses from Build and resumes to Build', () => {
    const game = new GameSession({ storage: null });
    ok(game.openTrunk(), 'trunk');
    ok(game.acceptLetter('letter_1'), 'accept');
    ok(game.pause(), 'pause');
    expect(game.mode).toBe('pause');
    expect(game.pause()).toBe(false);
    expect(game.acceptLetter('letter_1')).toBe(false);
    ok(game.resume(), 'resume');
    expect(game.mode).toBe('build');
  });

  it('deletes nothing until the second, deliberate step', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 2);
    const progress = game.save;
    expect(game.requestRestart()).toBe(false); // not paused
    expect(game.confirmRestart()).toBe(false);
    ok(game.pause(), 'pause');
    expect(game.confirmRestart()).toBe(false); // not requested
    ok(game.requestRestart(), 'request');
    expect(game.modeState.restartArmed).toBe(true);
    expect(game.save).toBe(progress);
    expect(storage.data.has(SAVE_KEY)).toBe(true);
    ok(game.cancelRestart(), 'cancel');
    expect(game.confirmRestart()).toBe(false);
    expect(storage.data.has(SAVE_KEY)).toBe(true);
    ok(game.requestRestart(), 'request again');
    ok(game.confirmRestart(), 'confirm');
    expect(game.mode).toBe('intro');
    expect(game.save.letters.letter_1).toBe('locked');
    expect(game.save.machines).toEqual([]);
    expect(storage.data.has(SAVE_KEY)).toBe(false);
  });

  it('keeps accessibility settings through a restart', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 1);
    game.setSetting('gazeMode', true);
    game.setSetting('easySnap', true);
    ok(game.pause(), 'pause');
    ok(game.requestRestart(), 'request');
    ok(game.confirmRestart(), 'confirm');
    expect(game.save.settings).toMatchObject({ gazeMode: true, easySnap: true });
    expect(game.save.letters.letter_1).toBe('locked');
    const reloaded = new GameSession({ storage });
    expect(reloaded.save.settings).toMatchObject({ gazeMode: true, easySnap: true });
    expect(reloaded.mode).toBe('intro');
  });
});

describe('GameSession: the gift gate', () => {
  it('opens the gift panel only from the town, after Letter 2 is completed (PRODUCT_SPEC §13)', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 1);
    expect(game.giftAvailable).toBe(false);
    expect(game.openGift()).toBe(false);
    ok(game.acceptLetter('letter_2'), 'accept 2');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.repairVerified('worn_spring'), 'repaired');
    expect(game.openGift()).toBe(false); // Wind is not the town
    ok(game.machineRanCorrectly('music_box'), 'ran');
    ok(game.machinePlaced('music_box', 'plot_music_box'), 'placed back');
    expect(game.giftAvailable).toBe(true);
    ok(game.openGift(), 'open gift');
    expect(game.mode).toBe('gift');
    expect(game.acceptLetter('letter_3')).toBe(false);
    ok(game.closeGift(), 'close gift');
    expect(game.mode).toBe('town');
  });

  it('does not change the save when a gift is opened and closed', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 2);
    const writes = storage.writes;
    const before = game.save;
    ok(game.openGift(), 'open');
    ok(game.closeGift(), 'close');
    expect(game.save).toBe(before);
    expect(storage.writes).toBe(writes);
  });
});

describe('GameSession: the daily repair', () => {
  it('is offered once Letter 5 is done, runs through Build, Wind and Place, and is done for the date', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 4);
    expect(game.dailyRepair(TODAY)).toBeNull();
    expect(game.beginDailyRepair(TODAY)).toBe(false);
    ok(game.acceptLetter('letter_5'), 'accept 5');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.repairVerified('wrong_gear'), 'repaired');
    ok(game.machineRanCorrectly('windmill'), 'ran');
    ok(game.machinePlaced('windmill', 'plot_windmill'), 'placed');

    const repair = game.dailyRepair(TODAY);
    expect(repair).not.toBeNull();
    expect(game.dailyRepair(TODAY)).toBe(repair);
    ok(game.beginDailyRepair(TODAY), 'begin');
    expect(game.mode).toBe('build');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.dailyRepairVerified(TODAY), 'daily verified');
    expect(game.save.dailyDone).toBe(TODAY);
    expect(game.dailyRepairVerified(TODAY)).toBe(false); // once per date
    ok(game.machineRanCorrectly('windmill'), 'ran');
    ok(game.machinePlaced('windmill', 'plot_windmill'), 'back in place');
    expect(game.mode).toBe('town');
    expect(game.dailyRepair(TODAY)).toBeNull();
    expect(game.beginDailyRepair(TODAY)).toBe(false);

    expect(new GameSession({ storage }).dailyRepair(TODAY)).toBeNull(); // survives a reload
    expect(new GameSession({ storage }).dailyRepair('2026-11-15')).not.toBeNull();
  });

  it('gives the same repair for the same date after a reload, and steps through the pool by date', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 5);
    const n = drawablePool(game.save).length; // the repairs of the machines that stand in the town (the Well's and the Belfry's wait for theirs)
    const days = Array.from({ length: n + 1 }, (_, i) => `2026-11-${14 + i}`);
    const first = days.map((d) => game.dailyRepair(d)?.id);
    const reloaded = new GameSession({ storage });
    expect(days.map((d) => reloaded.dailyRepair(d)?.id)).toEqual(first); // the date alone decides, not the session
    expect(new Set(first).size).toBe(n); // every repair of the pool comes up
    expect(first[0]).toBe(first[n]);
    expect(first[0]).not.toBe(first[1]);
    expect(reloaded.save.dailyDone).toBeNull(); // looking is free: nothing was written
  });

  it('counts a repair started before midnight and finished after it for the day it was started on, and still offers the new day', () => {
    const storage = new FakeStorage();
    const game = new GameSession({ storage });
    playUntil(game, 5);
    const started = '2026-11-14';
    const next = '2026-11-15';
    ok(game.beginDailyRepair(started), 'begin');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.dailyRepairVerified(started), 'verified'); // the integrator passes the date the build started on
    expect(game.save.dailyDone).toBe(started);
    expect(game.dailyRepair(started)).toBeNull();
    expect(game.dailyRepair(next)).not.toBeNull(); // midnight passed: tomorrow's repair is on offer
    expect(new GameSession({ storage }).save.dailyDone).toBe(started); // saved with the real save
  });

  it('is not offered after the story alone: Letter 6 and the closing card do not touch it', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 6);
    expect(game.save.dailyDone).toBeNull();
    expect(game.dailyRepair(TODAY)).not.toBeNull(); // still there after the story is over: repeat play
    ok(game.beginDailyRepair(TODAY), 'begin after the closing card');
  });

  it('cannot be completed outside Wind or Place, or before it was offered', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 5);
    expect(game.dailyRepairVerified(TODAY)).toBe(false); // in the town
    const early = new GameSession({ storage: null });
    ok(early.openTrunk(), 'trunk');
    ok(early.acceptLetter('letter_1'), 'accept');
    ok(early.assemblyComplete(), 'assembled');
    expect(early.dailyRepairVerified(TODAY)).toBe(false); // not offered yet
    expect(early.save.dailyDone).toBeNull();
  });

  it('reads the date from the caller: the local date helper agrees with the saved value', () => {
    const game = new GameSession({ storage: null });
    playUntil(game, 5);
    const today = dateKey(new Date(2026, 10, 14, 23, 59));
    ok(game.beginDailyRepair(today), 'begin');
    ok(game.assemblyComplete(), 'assembled');
    ok(game.dailyRepairVerified(today), 'verified');
    expect(game.save.dailyDone).toBe('2026-11-14');
  });
});

// ---- Architecture rules from CLAUDE.md §11 and SAVE_PERSISTENCE_SPEC §2, §13 ---------------------------------------------

describe('module boundaries', () => {
  // Vite inlines each source file as text, so this needs no Node typings.
  // The game core is split in two folders: the pure rules in src/shared/game (the server imports them), the session and the save store in the client's game folder.
  const raw = {
    ...import.meta.glob('../../../src/shared/game/*.ts', { query: '?raw', import: 'default', eager: true }),
    ...import.meta.glob('../../../src/client/world/game/*.ts', { query: '?raw', import: 'default', eager: true }),
  } as Record<string, string>;
  const sources = Object.entries(raw).map(([path, code]) => ({ name: path.slice(path.lastIndexOf('/') + 1), code }));
  const importsOf = (code: string) => [...code.matchAll(/^\s*(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);

  it('has the files this test expects, so the scan below is not vacuous', () => {
    expect(sources.map((s) => s.name).sort()).toEqual(['content.ts', 'daily.ts', 'date.ts', 'gift.ts', 'index.ts', 'modes.ts', 'progression.ts', 'save.ts', 'session.ts', 'store.ts']);
  });

  it('imports no rendering, no three and no IWSDK, and nothing outside the game folder', () => {
    for (const { name, code } of sources) {
      for (const from of importsOf(code)) {
        expect(/^(\.\/|(\.\.\/)+shared\/game\/)/.test(from ?? ''), `${name} imports ${from}`).toBe(true);
      }
    }
  });

  it('touches localStorage only in the save store', () => {
    for (const { name, code } of sources) {
      const stripped = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(/\b(localStorage|sessionStorage|indexedDB)\b/.test(stripped), name).toBe(name === 'store.ts');
    }
  });

  it('keeps the gift codec away from the save, so a gift can never alter the recipient\'s progress', () => {
    const gift = sources.find((s) => s.name === 'gift.ts')?.code ?? '';
    expect(importsOf(gift)).toEqual(['./content']);
    expect(gift).not.toMatch(/localStorage|SAVE_KEY|gearfolk.save/);
  });

  it('keeps the pure rules free of storage and the clock', () => {
    for (const name of ['content.ts', 'daily.ts', 'date.ts', 'modes.ts', 'progression.ts', 'save.ts']) {
      const code = (sources.find((s) => s.name === name)?.code ?? '').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, name).not.toMatch(/Date\.now|new Date\(\)|performance\.now|Math\.random|setTimeout/);
    }
  });
});
