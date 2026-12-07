// @vitest-environment jsdom
// The Settings group on the results sheet (Vibration, Town lights): the stored values, the controls, the sheet it sits in, and the link that keeps the 3D Pause panel in step.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkPrefs, type PrefsTarget } from '../../src/client/game/prefs-link';
import { COACH_KEY } from '../../src/client/ui/coach';
import {
  createPrefs,
  DEFAULT_PREFS,
  parsePrefs,
  PREFS_KEY,
} from '../../src/client/ui/prefs';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { createSettings } from '../../src/client/ui/settings';
import { store } from '../../src/client/ui/storage';
import type { TownLights } from '../../src/shared/game/save';
import { fakeController, makeInit } from './fixtures';

beforeEach(() => {
  localStorage.clear();
  store.clear();
});

describe('the stored settings', () => {
  it('start as vibration on and town lights auto, when nothing is stored', () => {
    expect(createPrefs().get()).toEqual({
      vibration: true,
      townLights: 'auto',
    });
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
  });

  it('keep each good field and default each bad one', () => {
    expect(parsePrefs('{"vibration":false,"townLights":"night"}')).toEqual({
      vibration: false,
      townLights: 'night',
    });
    expect(parsePrefs('{"vibration":"no","townLights":"night"}')).toEqual({
      vibration: true,
      townLights: 'night',
    });
    expect(parsePrefs('{"vibration":false,"townLights":"dusk"}')).toEqual({
      vibration: false,
      townLights: 'auto',
    });
    for (const junk of [
      'not json',
      '[]',
      '7',
      'null',
      '{"vibration":false,"pad":"' + 'x'.repeat(300) + '"}',
    ])
      expect(parsePrefs(junk)).toEqual(DEFAULT_PREFS);
  });

  it('save under one versioned key, and the next visit starts from them', () => {
    const first = createPrefs();
    first.set({ vibration: false });
    first.set({ townLights: 'day' });
    expect(PREFS_KEY).toBe('gearfolk:prefs:v1');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '')).toEqual({
      vibration: false,
      townLights: 'day',
    });
    expect(createPrefs().get()).toEqual({
      vibration: false,
      townLights: 'day',
    });
  });

  it('tell the listeners once per real change, and not after they unsubscribe', () => {
    const prefs = createPrefs();
    const heard: unknown[] = [];
    const off = prefs.subscribe((p) => heard.push(p));
    prefs.set({ vibration: true }); // already so
    prefs.set({ townLights: 'night' });
    prefs.set({ townLights: 'night' });
    expect(heard).toEqual([{ vibration: true, townLights: 'night' }]);
    off();
    prefs.set({ vibration: false });
    expect(heard).toHaveLength(1);
  });

  it('refuse a town-lights value that is not one of the three', () => {
    const prefs = createPrefs();
    prefs.set({ townLights: 'dusk' as TownLights });
    expect(prefs.get().townLights).toBe('auto');
  });
});

describe('the Settings group', () => {
  const switchOf = (el: HTMLElement): HTMLButtonElement =>
    el.querySelector<HTMLButtonElement>('[role="switch"]')!;
  const choices = (el: HTMLElement): HTMLButtonElement[] => [
    ...el.querySelectorAll<HTMLButtonElement>('.gf-set-choice'),
  ];
  const pressed = (el: HTMLElement): string[] =>
    choices(el)
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.textContent ?? '');

  it('is a closed disclosure called Settings, with a Vibration switch and Auto, Day and Night', () => {
    const { el } = createSettings(createPrefs(), { canVibrate: true });
    expect(el.tagName).toBe('DETAILS');
    expect(el.open).toBe(false);
    expect(el.querySelector('summary')?.textContent).toBe('Settings');
    expect(el.textContent).toContain('Vibration');
    expect(el.textContent).toContain('Town lights');
    expect(choices(el).map((b) => b.textContent)).toEqual([
      'Auto',
      'Day',
      'Night',
    ]);
    expect(switchOf(el).getAttribute('aria-checked')).toBe('true');
    expect(pressed(el)).toEqual(['Auto']);
  });

  it('is taps only: real buttons in the tab order, no text input, no link', () => {
    const { el } = createSettings(createPrefs(), { canVibrate: true });
    const buttons = [...el.querySelectorAll('button')];
    expect(buttons).toHaveLength(4); // the switch and the three choices
    for (const b of buttons) {
      expect(b.type).toBe('button');
      expect(b.tabIndex).toBe(0);
    }
    expect(
      el.querySelector('input, textarea, select, [contenteditable], a[href]')
    ).toBeNull();
    expect(el.querySelector('summary')?.tabIndex).toBe(0);
  });

  it('names its controls for a screen reader', () => {
    const { el } = createSettings(createPrefs(), { canVibrate: true });
    const labelled = (node: Element | null, attr: string): string =>
      el.querySelector(`#${node?.getAttribute(attr) ?? 'none'}`)?.textContent ??
      '';
    expect(labelled(switchOf(el), 'aria-labelledby')).toBe('Vibration');
    expect(
      labelled(el.querySelector('[role="group"]'), 'aria-labelledby')
    ).toBe('Town lights');
  });

  it('turns Vibration off and on with a tap, and stores it', () => {
    const prefs = createPrefs();
    const { el } = createSettings(prefs, { canVibrate: true });
    switchOf(el).click();
    expect(prefs.get().vibration).toBe(false);
    expect(switchOf(el).getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem(PREFS_KEY)).toContain('"vibration":false');
    switchOf(el).click();
    expect(prefs.get().vibration).toBe(true);
    expect(switchOf(el).getAttribute('aria-checked')).toBe('true');
  });

  it('chooses the town lights with a tap: one pressed at a time', () => {
    const prefs = createPrefs();
    const { el } = createSettings(prefs, { canVibrate: true });
    choices(el)[2]?.click();
    expect(prefs.get().townLights).toBe('night');
    expect(pressed(el)).toEqual(['Night']);
    choices(el)[1]?.click();
    expect(prefs.get().townLights).toBe('day');
    expect(pressed(el)).toEqual(['Day']);
  });

  it('follows a change made elsewhere (the Pause panel), and stops after dispose', () => {
    const prefs = createPrefs();
    const group = createSettings(prefs, { canVibrate: true });
    prefs.set({ vibration: false, townLights: 'day' });
    expect(switchOf(group.el).getAttribute('aria-checked')).toBe('false');
    expect(pressed(group.el)).toEqual(['Day']);
    group.dispose();
    prefs.set({ townLights: 'night' });
    expect(pressed(group.el)).toEqual(['Day']);
  });

  it('shows what was stored', () => {
    localStorage.setItem(PREFS_KEY, '{"vibration":false,"townLights":"night"}');
    const { el } = createSettings(createPrefs(), { canVibrate: true });
    expect(switchOf(el).getAttribute('aria-checked')).toBe('false');
    expect(pressed(el)).toEqual(['Night']);
  });

  it('offers no Vibration switch on a device that cannot buzz, and still the town lights', () => {
    const { el } = createSettings(createPrefs(), { canVibrate: false });
    expect(switchOf(el).closest<HTMLElement>('.gf-set-block')?.hidden).toBe(
      true
    );
    expect(choices(el)).toHaveLength(3);
  });
});

describe('on the results sheet', () => {
  let ui: RaceUiHandle | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    HTMLCanvasElement.prototype.getContext = (() =>
      null) as typeof HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(navigator, 'vibrate', {
      value: () => true,
      configurable: true,
    });
    localStorage.setItem(COACH_KEY, '1');
    document.body.replaceChildren();
  });
  afterEach(() => {
    ui?.dispose();
    ui = undefined;
    Reflect.deleteProperty(navigator, 'vibrate');
    vi.useRealTimers();
  });
  const mount = (loggedIn = true) => {
    const prefs = createPrefs();
    const root = document.body.appendChild(document.createElement('div'));
    ui = mountRaceUi(
      root,
      fakeController({ phase: 'diagnose' }),
      makeInit({ loggedIn }),
      prefs
    );
    return { root, prefs };
  };

  it('sits at the foot of the Board tab and writes through the shared store', () => {
    const { root, prefs } = mount();
    ui?.open('board');
    const settings = root.querySelector<HTMLElement>('.gf-sheet .gf-settings')!;
    expect(settings.hidden).toBe(false);
    expect(settings.parentElement?.lastElementChild).toBe(settings);
    settings.querySelector<HTMLButtonElement>('[role="switch"]')?.click();
    expect(prefs.get().vibration).toBe(false);
    [
      ...settings.querySelectorAll<HTMLButtonElement>('.gf-set-choice'),
    ][1]?.click();
    expect(prefs.get().townLights).toBe('day');
  });

  it('is there for a logged-out player too, and hidden on the Guilds and Season tabs', () => {
    const { root } = mount(false);
    ui?.open('board');
    const settings = root.querySelector<HTMLElement>('.gf-sheet .gf-settings')!;
    expect(settings.hidden).toBe(false);
    for (const tab of ['guild', 'stats'] as const) {
      ui?.open(tab);
      expect(settings.hidden).toBe(true);
    }
    ui?.open('board');
    expect(settings.hidden).toBe(false);
  });
});

describe('the link to the race session', () => {
  const fakeSession = (): PrefsTarget & { log: string[] } => {
    const log: string[] = [];
    return {
      log,
      setSetting: (key, value) => log.push(`${key}=${value}`),
      setTownLights: (value) => log.push(`lights=${value}`),
    };
  };

  it('starts the session from what was stored, and follows the sheet', () => {
    localStorage.setItem(PREFS_KEY, '{"vibration":false,"townLights":"night"}');
    const prefs = createPrefs();
    const session = fakeSession();
    linkPrefs(session, prefs);
    expect(session.log).toEqual(['vibration=false', 'lights=night']);
    prefs.set({ townLights: 'day' });
    expect(session.log.slice(2)).toEqual(['vibration=false', 'lights=day']);
  });

  it('stores what the Pause panel chose, and ignores its other rows', () => {
    const prefs = createPrefs();
    const onEvent = linkPrefs(fakeSession(), prefs);
    onEvent({ type: 'setting', key: 'vibration', value: false });
    onEvent({ type: 'town-lights', value: 'night' });
    expect(prefs.get()).toEqual({ vibration: false, townLights: 'night' });
    onEvent({ type: 'setting', key: 'easySnap', value: false });
    onEvent({ type: 'adjust' });
    expect(prefs.get()).toEqual({ vibration: false, townLights: 'night' });
  });
});
