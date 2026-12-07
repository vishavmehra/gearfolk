// Short buzzes on a phone: one when a part seats, a longer one when the fault is found (the faulty part is pulled out). The Vibration setting
// (Pause) turns them off. Where the device has no vibration motor (a desktop, an iPhone, a webview that blocks it) every call does nothing.
import { commands } from '../touch/commands';
import type { Command } from '../touch/commands';

export type Pulse = 'seat' | 'fault';

/** Milliseconds, as `navigator.vibrate` takes them: a number is one buzz, an array alternates buzz and pause. */
export const PULSES: Readonly<Record<Pulse, number | readonly number[]>> = {
  seat: 14,
  fault: [24, 50, 36],
};

/** `navigator.vibrate`, or nothing. */
export type Vibrate = (pattern: number | number[]) => boolean;

export interface Haptics {
  /** Buzzes once. False when the setting is off, the device cannot, or the browser refused (it wants a tap first, and a hidden page gets none). */
  pulse(kind: Pulse): boolean;
}

export interface HapticsOptions {
  /** Whether the Vibration setting is on, asked at every pulse so a change in Pause takes effect at once. */
  enabled(): boolean;
  /** The device's buzz. Defaults to `navigator.vibrate`. */
  vibrate?: Vibrate | null;
}

/** The browser's `navigator.vibrate`, guarded: absent, or throwing, it is nothing. */
export function browserVibrate(nav: { vibrate?: unknown } | undefined = typeof navigator === 'undefined' ? undefined : navigator): Vibrate | null {
  if (!nav || typeof nav.vibrate !== 'function') return null;
  const vibrate = nav.vibrate as (pattern: number | number[]) => boolean;
  return (pattern) => {
    try {
      return vibrate.call(nav, pattern) === true;
    } catch {
      return false;
    }
  };
}

export function createHaptics(opt: HapticsOptions): Haptics {
  const vibrate = opt.vibrate === undefined ? browserVibrate() : opt.vibrate;
  return {
    pulse(kind) {
      if (!vibrate || !opt.enabled()) return false;
      const pattern = PULSES[kind];
      return vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
    },
  };
}

/**
 * Buzzes for what the player does on the command bus: a seat is a short buzz, pulling the faulty part out of its socket is the long one. Only real input is on the bus (a
 * replay and the helper's cues go through the executor), so a hint never buzzes. Returns the unsubscribe.
 */
export function buzzOnCommands(haptics: Haptics, faultyPartId: string, bus: { subscribe(cb: (cmd: Command) => void): () => void } = commands): () => void {
  return bus.subscribe((cmd) => {
    if (cmd.kind === 'seat') haptics.pulse('seat');
    else if (cmd.kind === 'pull' && cmd.partId === faultyPartId) haptics.pulse('fault');
  });
}
