// The two settings a player can change in a race (Vibration, Town lights), kept under one small versioned key in localStorage. A race's own session has no storage, so this is
// where they live: the sheet's Settings group writes them, the buzz and the town's lighting read them, and the 3D Pause panel (opened through `?debug` only) is kept in step by
// game/prefs-link.ts. A refused or damaged store gives the defaults; nothing here ever throws.

import { isOneOf } from '../../shared/game/content';
import { TOWN_LIGHTS, type TownLights } from '../../shared/game/save';
import { store } from './storage';

export const PREFS_KEY = 'gearfolk:prefs:v1';

export interface Prefs {
  readonly vibration: boolean;
  readonly townLights: TownLights;
}

export const DEFAULT_PREFS: Prefs = { vibration: true, townLights: 'auto' };

/** What was stored, field by field: a missing or foreign value falls back to the default for that field only. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw || raw.length > 256) return DEFAULT_PREFS;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return DEFAULT_PREFS;
    const { vibration, townLights } = data as Record<string, unknown>;
    return {
      vibration:
        typeof vibration === 'boolean' ? vibration : DEFAULT_PREFS.vibration,
      townLights: isOneOf(TOWN_LIGHTS, townLights)
        ? townLights
        : DEFAULT_PREFS.townLights,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export interface PrefsStore {
  get(): Prefs;
  /** Changes some of the settings, saves them, and tells the listeners. The same values again change and tell nothing. */
  set(patch: Partial<Prefs>): void;
  /** Called after every change, whoever made it. Returns the unsubscribe. */
  subscribe(listener: (prefs: Prefs) => void): () => void;
}

/** A store over `localStorage` (through `storage.ts`, so a refused one falls back to memory). Reads the key once, on the first `get`. */
export function createPrefs(): PrefsStore {
  let current: Prefs | null = null;
  const listeners = new Set<(prefs: Prefs) => void>();
  const get = (): Prefs => (current ??= parsePrefs(store.get(PREFS_KEY)));
  return {
    get,
    set(patch) {
      const before = get();
      const next: Prefs = {
        vibration: patch.vibration ?? before.vibration,
        townLights:
          patch.townLights !== undefined &&
          isOneOf(TOWN_LIGHTS, patch.townLights)
            ? patch.townLights
            : before.townLights,
      };
      if (
        next.vibration === before.vibration &&
        next.townLights === before.townLights
      )
        return;
      current = next;
      store.set(PREFS_KEY, JSON.stringify(next));
      for (const listener of [...listeners]) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The page's one store: the sheet, the buzz and the town's lights all read this. */
export const prefs: PrefsStore = createPrefs();
