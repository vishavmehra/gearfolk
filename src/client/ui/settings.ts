// The Settings group at the foot of the results sheet: Vibration (on or off) and Town lights (auto, day or night). These are the same two settings the 3D Pause panel shows,
// but a race has no way to open Pause, so this is where a player changes them. Taps only; a native <details> opens it, every control is a real button. It reads and writes the
// shared prefs store, so a change made anywhere (the Pause panel too) shows here at once.

import { TOWN_LIGHTS, type TownLights } from '../../shared/game/save';
import { SETTING_ROWS, TOWN_LIGHTS_NAMES } from '../world/ui/copy';
import '../styles/settings.css';
import { browserVibrate } from '../game/haptics';
import { button, h } from './dom';
import type { PrefsStore } from './prefs';

export interface SettingsGroup {
  el: HTMLDetailsElement;
  dispose(): void;
}

const hintOf = (
  key: 'vibration' | 'townLights'
): { label: string; hint: string } => {
  const row = SETTING_ROWS.find((r) => r.key === key);
  return { label: row?.label ?? key, hint: row?.hint ?? '' };
};

export interface SettingsOptions {
  /** Whether this device can buzz at all. A device that cannot (an iPhone, a webview that blocks it) is not offered a Vibration switch that would do nothing. Defaults to asking the browser. */
  canVibrate?: boolean;
}

export function createSettings(
  prefs: PrefsStore,
  opt: SettingsOptions = {}
): SettingsGroup {
  const vibration = hintOf('vibration');
  const lights = hintOf('townLights');
  const canVibrate = opt.canVibrate ?? browserVibrate() !== null;

  // Vibration: a switch, drawn like the flair opt-in's.
  const vibrationSwitch = h('button', 'gf-switch');
  vibrationSwitch.type = 'button';
  vibrationSwitch.setAttribute('role', 'switch');
  vibrationSwitch.setAttribute('aria-labelledby', 'gf-set-vibration');
  vibrationSwitch.setAttribute('aria-describedby', 'gf-set-vibration-hint');
  vibrationSwitch.append(h('span', 'gf-switch-knob'));
  vibrationSwitch.addEventListener('click', () =>
    prefs.set({ vibration: !prefs.get().vibration })
  );
  const vibrationLabel = h('span', 'gf-set-label', vibration.label);
  vibrationLabel.id = 'gf-set-vibration';
  const vibrationHint = h('p', 'gf-set-hint', vibration.hint);
  vibrationHint.id = 'gf-set-vibration-hint';
  const vibrationRow = h(
    'div',
    'gf-set-block',
    h('div', 'gf-set-row', vibrationLabel, vibrationSwitch),
    vibrationHint
  );
  vibrationRow.hidden = !canVibrate;

  // Town lights: three buttons side by side, the chosen one pressed.
  const lightButtons = Object.fromEntries(
    TOWN_LIGHTS.map((value) => {
      const b = button('gf-set-choice', TOWN_LIGHTS_NAMES[value], () =>
        prefs.set({ townLights: value })
      );
      return [value, b];
    })
  ) as Record<TownLights, HTMLButtonElement>;
  const lightsLabel = h('span', 'gf-set-label', lights.label);
  lightsLabel.id = 'gf-set-lights';
  const lightsHint = h('p', 'gf-set-hint', lights.hint);
  lightsHint.id = 'gf-set-lights-hint';
  const choices = h(
    'div',
    'gf-set-choices',
    ...TOWN_LIGHTS.map((v) => lightButtons[v])
  );
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-labelledby', 'gf-set-lights');
  choices.setAttribute('aria-describedby', 'gf-set-lights-hint');
  const lightsRow = h('div', 'gf-set-block', lightsLabel, choices, lightsHint);

  const summary = h('summary', 'gf-set-summary', 'Settings');
  const el = h(
    'details',
    'gf-settings',
    summary,
    h('div', 'gf-set-body', vibrationRow, lightsRow)
  );

  function draw(): void {
    const p = prefs.get();
    vibrationSwitch.setAttribute('aria-checked', String(p.vibration));
    for (const value of TOWN_LIGHTS)
      lightButtons[value].setAttribute(
        'aria-pressed',
        String(p.townLights === value)
      );
  }
  const off = prefs.subscribe(draw);
  draw();
  return { el, dispose: off };
}
