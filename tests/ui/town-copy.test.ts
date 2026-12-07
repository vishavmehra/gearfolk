// @vitest-environment jsdom
// Town-aware copy (P2 "more towns"): the splash's day line, the letter's eyebrow, the card's town tile, the town bar and the Gazette's masthead use the town
// name the server sends, and say what they always said when the payload names no town (Tockton). The "Gearfolk" brand stays.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitResponse } from '../../src/shared/api';
import { renderGazette, renderPending } from '../../src/client/gazette/render';
import { dayLine } from '../../src/client/splash/format';
import { COACH_KEY } from '../../src/client/ui/coach';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { TILE_TEXT, tileText } from '../../src/client/ui/tiles';
import { GAZETTE } from '../splash/fixtures';
import { CARD, fakeController, makeInit } from './fixtures';
import { serveApi } from './p1-fixtures';

const saltwind = (): InitResponse => ({ ...makeInit(), settings: { postHourUtc: 14, town: 'saltwind' } });

let ui: RaceUiHandle | undefined;
let root: HTMLElement;
const text = (sel: string): string => root.querySelector(sel)?.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
  vi.stubGlobal('fetch', vi.fn(serveApi({})));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the splash day line', () => {
  it('is unchanged for Tockton and names any other town', () => {
    expect(dayLine(4, 'Winch')).toBe('Day 4 · Winch');
    expect(dayLine(4, 'Winch', 'tockton')).toBe('Day 4 · Winch');
    expect(dayLine(4, 'Winch', 'nowhere')).toBe('Day 4 · Winch');
    expect(dayLine(4, 'Winch', 'saltwind')).toBe('Day 4 · Winch · Saltwind');
  });
});

describe('the card\'s town tile', () => {
  it('reads "See Tockton" by default and "See Saltwind" for Saltwind; the other tiles do not change', () => {
    expect(tileText('town').title).toBe('See Tockton');
    expect(tileText('town', 'tockton').title).toBe('See Tockton');
    expect(tileText('town', 'saltwind').title).toBe('See Saltwind');
    expect(tileText('town', 'saltwind').caption).toBe(TILE_TEXT.town.caption);
    for (const id of ['replay', 'ribbons', 'saboteur'] as const) expect(tileText(id, 'saltwind')).toBe(TILE_TEXT[id]);
  });
});

describe('the letter and the town bar, mounted', () => {
  it('names the town in the letter\'s eyebrow only when it is not Tockton, and keeps the machine\'s title', () => {
    ui = mountRaceUi(root, fakeController({ phase: 'letter' }), makeInit());
    expect(text('.gf-letter .gf-eyebrow')).toBe('Repair no. 12, The Music Box');
    ui.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    ui = mountRaceUi(root, fakeController({ phase: 'letter' }), saltwind());
    expect(text('.gf-letter .gf-eyebrow')).toBe('Repair no. 12, The Music Box of Saltwind');
  });

  it('puts "See Saltwind" on the finished card and "Saltwind, awake" over the town', async () => {
    const ctrl = fakeController({ phase: 'finished', card: CARD }, { card: CARD });
    ui = mountRaceUi(root, ctrl, saltwind());
    root.querySelector<HTMLButtonElement>('.gf-letter .gf-primary')?.click();
    const tile = [...root.querySelectorAll<HTMLButtonElement>('.gf-tile')].find((b) => (b.textContent ?? '').includes('See Saltwind'));
    expect(tile, 'the town tile').toBeDefined();
    expect([...root.querySelectorAll('.gf-tile')].some((b) => (b.textContent ?? '').includes('Tockton'))).toBe(false);
    tile?.click();
    for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
    expect(text('.gf-modebar')).toContain('Saltwind, awake');
    expect(text('.gf-modebar')).not.toContain('Tockton');
  });
});

describe('the Gazette masthead', () => {
  it('says "Tockton, daily" by default and "Saltwind, daily" for Saltwind, in every edition, under the same title', () => {
    for (const html of [renderGazette(GAZETTE, 'inline'), renderGazette(GAZETTE, 'expanded'), renderPending()]) expect(html).toContain('Tockton, daily');
    for (const html of [renderGazette(GAZETTE, 'inline', 'saltwind'), renderGazette(GAZETTE, 'expanded', 'saltwind'), renderPending('saltwind')]) {
      expect(html).toContain('Saltwind, daily');
      expect(html).not.toContain('Tockton');
      expect(html).toContain('The Gearfolk Gazette');
    }
  });
});
