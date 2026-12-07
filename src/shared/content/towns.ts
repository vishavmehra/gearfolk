// The towns a subreddit can host (P2 "more towns"). Plain data and three small pure functions, no DOM and no blueprint import, so the splash, the Gazette
// and the server all read the same names. A machine says which town it belongs to with `MachineBlueprint.town` (absent means Tockton); the pool the day's
// challenge draws from is built from that field (src/shared/race/challenge.ts).

import type { PlotId } from '../game/content';
import { MACHINE_PLOT } from '../game/content';

export const TOWN_IDS = ['tockton', 'saltwind'] as const;
export type TownId = (typeof TOWN_IDS)[number];

/** The town a post names when nothing says otherwise. */
export const DEFAULT_TOWN: TownId = 'tockton';

/** Authored town copy. Text on screen comes only from tables like this one, never from a payload. */
export interface TownMeta {
  readonly id: TownId;
  /** The name players see: "See Saltwind", "Saltwind, daily". */
  readonly name: string;
  /** One line of story for the setting's help text and the town's opening card. */
  readonly story: string;
  /** The town's own colour for kickers and rules (sRGB hex). */
  readonly accent: string;
  /** Machine id to the district that wakes when that machine is mended. */
  readonly districts: Readonly<Record<string, string>>;
}

export const TOWNS: Readonly<Record<TownId, TownMeta>> = {
  tockton: {
    id: 'tockton',
    name: 'Tockton',
    story: 'A town of music boxes and mills that fell asleep one stopped clock at a time.',
    accent: '#C9A227',
    districts: {
      music_box: 'Music Box Row',
      carousel: 'Carousel Green',
      windmill: 'Windmill Hill',
      clock_tower: 'Clock Tower Square',
      well: 'The Well Court',
      belfry: 'Belfry Lane',
    },
  },
  saltwind: {
    id: 'saltwind',
    name: 'Saltwind',
    story: 'A harbour town whose lighthouse and winches stopped the night the tide clock stopped.',
    accent: '#1F5C5C',
    districts: { winch: 'Winch Quay', lighthouse: 'Lantern Pier' },
  },
};

export const isTownId = (value: unknown): value is TownId => typeof value === 'string' && (TOWN_IDS as readonly string[]).includes(value);

/** A payload's town: an absent or unknown id is Tockton (what a payload without a town means). */
export const townOf = (id?: unknown): TownId => (isTownId(id) ? id : DEFAULT_TOWN);

export const townMeta = (id?: unknown): TownMeta => TOWNS[townOf(id)];

/** The town name for copy: `townName(init.settings?.town)`. */
export const townName = (id?: unknown): string => townMeta(id).name;

// ---- The subreddit setting ------------------------------------------------------------------------------------------------

/** The values of the `town` mod setting in devvit.json (a select). `rotate` follows the season: odd seasons Tockton, even Saltwind. */
export const TOWN_SETTINGS = ['tockton', 'saltwind', 'rotate'] as const;
export type TownSetting = (typeof TOWN_SETTINGS)[number];

/** Reads the raw setting (a select hands back a string, or a one-item list): anything unknown is Tockton, the default. */
export function parseTownSetting(raw: unknown): TownSetting {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (TOWN_SETTINGS as readonly unknown[]).includes(value) ? (value as TownSetting) : DEFAULT_TOWN;
}

/** The town a setting hosts in a season (season 1 is the first). A season that is not a whole number from 1 counts as the first. */
export function resolveTown(setting: TownSetting, season: number): TownId {
  if (setting !== 'rotate') return setting;
  const s = Number.isInteger(season) && season >= 1 ? season : 1;
  return s % 2 === 1 ? 'tockton' : 'saltwind';
}

// ---- Districts in the town view -------------------------------------------------------------------------------------------

/**
 * Saltwind's two districts stand where the town view already has a wake source: the Winch Quay on the right (the Windmill's slot), the Lantern Pier on
 * the left (the Clock Tower's), so the ripple, the pennants and the night lamps are the ones Tockton uses. Keyed by machine id.
 */
export const SALTWIND_SLOTS: Readonly<Record<string, PlotId>> = { winch: 'plot_windmill', lighthouse: 'plot_clock_tower' };

/** The plot a machine's district wakes in the town view, or undefined for a machine with none. */
export function plotOfMachine(machine: string): PlotId | undefined {
  const own = (table: Readonly<Record<string, PlotId>>): PlotId | undefined => (Object.hasOwn(table, machine) ? table[machine] : undefined);
  return own(SALTWIND_SLOTS) ?? own(MACHINE_PLOT);
}
