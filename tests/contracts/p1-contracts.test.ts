import { describe, expect, it } from 'vitest';
import type { ApiEndpoints, Guild } from '../../src/shared/api';
import { flairText } from '../../src/shared/flair';
import { BADGES, DECOR_ITEMS, FLOURISH_ANCHORS, GUILDS, isDecorId, isGuild } from '../../src/shared/lists';
import { classifyTray, flourishAnchors, grandBuildScore, isRareBuild, isValidDecor, originalityPoints, saboteurOptions, stylePoints, validateSaboteur } from '../../src/shared/race';
import { MACHINE_IDS } from '../../src/shared/game/content';

// Compile-time: the guild list and the `Guild` union are the same set, and the P1/P2 endpoints are all in the table.
const _guildsMatch: readonly Guild[] = GUILDS;
const _guildUnion: (typeof GUILDS)[number] = 'brass' as Guild;
const _endpoints: (keyof ApiEndpoints)[] = [
  'GET /api/replay', 'POST /api/guild', 'GET /api/guild', 'GET /api/stats', 'GET /api/ribbons', 'POST /api/ribbon', 'GET /api/town',
  'GET /api/saboteur', 'POST /api/saboteur', 'POST /api/saboteur/vote',
];

describe('P1/P2 contracts', () => {
  it('keeps the closed lists closed', () => {
    expect(_guildsMatch.length + _endpoints.length).toBeGreaterThan(0);
    expect(_guildUnion).toBe('brass');
    expect(GUILDS.every(isGuild) && !isGuild('mauve')).toBe(true);
    expect(DECOR_ITEMS.every((d) => isDecorId(d.id)) && !isDecorId('anything typed')).toBe(true);
    expect(new Set(BADGES.map((b) => b.id)).size).toBe(BADGES.length);
  });

  it('names three flourish anchors per machine and validates decor against them', () => {
    for (const m of MACHINE_IDS) expect(flourishAnchors(m)).toHaveLength(FLOURISH_ANCHORS);
    const [a] = flourishAnchors('music_box');
    expect(isValidDecor('music_box', { [a]: 'bell' })).toBe(true);
    expect(isValidDecor('music_box', undefined)).toBe(true);
    expect(isValidDecor('music_box', { nope: 'bell' })).toBe(false);
    expect(isValidDecor('music_box', { [a]: 'nope' })).toBe(false);
    expect(isValidDecor('carousel', { [a]: 'bell' })).toBe(false);
  });

  it('leaves the race-core P1/P2 bodies to their lane', () => {
    const boom = 'race core: not implemented';
    expect(() => classifyTray({} as never)).toThrow(boom);
    expect(() => originalityPoints(1, 1)).toThrow(boom);
    expect(() => isRareBuild(1, 1)).toThrow(boom);
    expect(() => stylePoints({}, [])).toThrow(boom);
    expect(() => saboteurOptions()).toThrow(boom);
    expect(() => validateSaboteur({ machine: 'music_box', socket: 's', partId: 'p' }, '2026-12-12', '2026-12-01')).toThrow(boom);
    expect(() => grandBuildScore({ machine: 'music_box', stages: 7, stagesDone: 7, ms: 1, swaps: 0, helper: false })).toThrow(boom);
  });

  it('writes the flair as before and adds the crown and the badge', () => {
    expect(flairText(0)).toBe('Gearfolk apprentice');
    expect(flairText(5)).toBe('Gearfolk 5-day streak');
    expect(flairText(12, { crown: true, badge: 'fastest' })).toBe('Gearfolk 12-day streak - Guild Cup - Fastest Hands');
    expect(flairText(1234567, { crown: true, badge: 'streak' }).length).toBeLessThan(64);
  });
});
