// Keeps the race session's Vibration and Town lights in step with the page's stored settings (ui/prefs.ts), in both directions, so the sheet's Settings group and the 3D Pause
// panel (opened through `?debug` only) always show one value. The race session has no storage of its own: it starts from what was stored, and follows every change.
import type { TownLights } from '../../shared/game/save';
import type { PrefsStore } from '../ui/prefs';
import type { FlowEvent } from '../world/ui';

/** The two session setters the link needs (`GameSession` has them). */
export interface PrefsTarget {
  setSetting(key: 'vibration', value: boolean): unknown;
  setTownLights(value: TownLights): unknown;
}

/**
 * Seeds `session` from `prefs` and follows later changes. Returns the flow-event hook: the Pause panel's Vibration and Town lights rows write the session first and then
 * announce it, and this stores what they chose, so the sheet shows it and the next visit starts there.
 */
export function linkPrefs(
  session: PrefsTarget,
  prefs: PrefsStore
): (event: FlowEvent) => void {
  const push = (): void => {
    const p = prefs.get();
    session.setSetting('vibration', p.vibration);
    session.setTownLights(p.townLights);
  };
  push();
  prefs.subscribe(push);
  return (event) => {
    if (event.type === 'setting' && event.key === 'vibration')
      prefs.set({ vibration: event.value });
    else if (event.type === 'town-lights')
      prefs.set({ townLights: event.value });
  };
}
