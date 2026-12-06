/**
 * The game's one AudioContext and its small mixer (TECHNICAL_ARCHITECTURE §18). Nothing is created or played until a user
 * gesture unlocks it, so nothing sounds at startup (ACCEPTANCE_TESTS §14). Until then every call is a silent no-op, which also
 * makes the engine safe to use headless and in tests.
 *
 *   voices -> bus (music / sfx / chime) -> master -> compressor -> destination
 */
import type { PlotId } from '../../../shared/game/content';
import { WAKE_CHIMES } from './notes';
import {
  BELFRY_BELL_PRIME_HZ,
  bellVoice,
  bonkVoice,
  chimeVoice,
  dialTickVoice,
  lidThumpVoice,
  makeNoise,
  materialSnapVoice,
  pluckVoice,
  revealRiseVoice,
  snapVoice,
  stageChordVoice,
  tickVoice,
  windVoice,
} from './voices';
import type { SnapVoice } from './voices';

/** What the town and the interaction layer need from the audio. `AudioEngine` implements it; tests pass a recorder. */
export interface TownAudio {
  pluck(midi: number, velocity?: number, level?: number): void;
  chime(plot: PlotId): void;
  /** The ratchet of a running Well (one click a tooth). Optional: a recorder that does not care leaves it out. */
  tick?(parity: 0 | 1): void;
  /** One toll of the Belfry bell. Optional like `tick`. */
  toll?(): void;
}

export interface AudioEngineOptions {
  /** Defaults to `new AudioContext()`; returns null when the browser has none. Injected in tests. */
  createContext?: () => AudioContext | null;
  /** Master volume 0 to 1. */
  volume?: number;
}

/** At most this many comb tines ring at once; further notes are dropped rather than stacking up. */
export const MAX_PLUCK_VOICES = 12;
const GESTURE_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;
/** The object form: a bare `true` is read as "not capture" by Node's EventTarget when removing, so it never matched. */
const CAPTURE = { capture: true } as const;

function browserContext(): AudioContext | null {
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

export class AudioEngine implements TownAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private sfx: GainNode | null = null;
  private bells: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private plucking = 0;
  private volume: number;
  private readonly create: () => AudioContext | null;
  private readonly endPluck = (): void => {
    this.plucking = Math.max(0, this.plucking - 1);
  };

  constructor(options: AudioEngineOptions = {}) {
    this.create = options.createContext ?? browserContext;
    this.volume = options.volume ?? 0.8;
  }

  /** True once a context exists, that is after the first successful `unlock`. */
  get unlocked(): boolean {
    return this.ctx !== null;
  }

  /**
   * Creates the context on the first call and resumes it on every call. Call it from a user gesture (a click, a pinch that
   * the page sees as pointer input, the "Enter VR" button). Returns false when the browser has no Web Audio.
   */
  unlock(): boolean {
    if (!this.ctx) {
      try {
        this.build();
      } catch (error) {
        console.warn('[gearfolk] Web Audio is not available; the game stays silent.', error);
        this.ctx = null;
        return false;
      }
    }
    const ctx = this.ctx;
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return true;
  }

  /**
   * Unlocks on the first gesture on `target`, and stops listening once the context is running. A key that does not count as a
   * user activation (Shift, Esc) leaves a new context suspended, so the next real gesture must still get a try. Returns the
   * function that removes the listeners early.
   */
  installGestureUnlock(target: EventTarget = window): () => void {
    const off = (): void => GESTURE_EVENTS.forEach((e) => target.removeEventListener(e, onGesture, CAPTURE));
    const onGesture = (): void => {
      if (this.unlock() && this.ctx?.state === 'running') off();
    };
    GESTURE_EVENTS.forEach((e) => target.addEventListener(e, onGesture, CAPTURE));
    return off;
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume * 0.7, this.ctx.currentTime, 0.02);
  }

  /** A music-box tine (the comb). `level` scales it for a second tune sharing the mix. */
  pluck(midi: number, velocity = 0.8, level = 1): void {
    const ctx = this.ready();
    if (!ctx || !this.music || this.plucking >= MAX_PLUCK_VOICES) return;
    this.plucking++;
    pluckVoice(ctx, this.music, midi, velocity * level, this.endPluck);
  }

  /** One wind unit gained: the ratchet. */
  wind(units: number): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) windVoice(ctx, this.sfx, this.noise, units);
  }

  /** A part seated. */
  snap(): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) snapVoice(ctx, this.sfx, this.noise);
  }

  /**
   * A part seating, with the sound of its material (`voice`, a catalogue `feedback.voice`). `step` counts the placements of the
   * current stage before this one, so the pitch climbs a short scale (INTRICATE_ASSEMBLY_DESIGN §10.1).
   */
  snapMaterial(voice: SnapVoice, step = 0): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) materialSnapVoice(ctx, this.sfx, this.noise, voice, step);
  }

  /** The chord that closes stage `index` (0 first) of `total`: a rising scale whose last stage resolves on the home chord. */
  stageChord(index: number, total: number): void {
    const ctx = this.ready();
    if (ctx && this.bells) stageChordVoice(ctx, this.bells, index, total);
  }

  /** The progress dial advancing one tick. */
  dialTick(): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) dialTickVoice(ctx, this.sfx, this.noise);
  }

  /** The Music Box lid shutting. */
  lidThump(): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) lidThumpVoice(ctx, this.sfx, this.noise);
  }

  /** The soft rise as the lid lifts and the melody is about to start. */
  revealRise(): void {
    const ctx = this.ready();
    if (ctx && this.bells) revealRiseVoice(ctx, this.bells);
  }

  /** A part refused. */
  bonk(): void {
    const ctx = this.ready();
    if (ctx && this.sfx) bonkVoice(ctx, this.sfx);
  }

  /** The soft chime of a plot waking. */
  chime(plot: PlotId): void {
    const ctx = this.ready();
    if (ctx && this.bells) chimeVoice(ctx, this.bells, WAKE_CHIMES[plot]);
  }

  /** One strike of the Clock Tower bell: `index` of `total` strikes of the hour. */
  bell(index: number, total: number): void {
    const ctx = this.ready();
    if (ctx && this.bells && this.noise) bellVoice(ctx, this.bells, this.noise, index >= total);
  }

  /** One toll of the Belfry's bell as it rocks (ADR-048): the tower bell's voice, a fourth higher and a little shorter. */
  toll(): void {
    const ctx = this.ready();
    if (ctx && this.bells && this.noise) bellVoice(ctx, this.bells, this.noise, false, BELFRY_BELL_PRIME_HZ, 0.7);
  }

  /** One beat of the Clock Tower pendulum: tick (0) and tock (1). */
  tick(parity: 0 | 1): void {
    const ctx = this.ready();
    if (ctx && this.sfx && this.noise) tickVoice(ctx, this.sfx, this.noise, parity);
  }

  /** The context, resumed if the browser suspended it again, or null while locked. */
  private ready(): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  }

  private build(): void {
    const ctx = this.create();
    if (!ctx) throw new Error('no AudioContext');
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-18, ctx.currentTime);
    compressor.ratio.setValueAtTime(3, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.25, ctx.currentTime);
    compressor.connect(ctx.destination);
    const master = ctx.createGain();
    master.gain.setValueAtTime(this.volume * 0.7, ctx.currentTime);
    master.connect(compressor);
    const bus = (level: number): GainNode => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, ctx.currentTime);
      g.connect(master);
      return g;
    };
    this.music = bus(0.55);
    this.sfx = bus(0.8);
    this.bells = bus(0.6);
    this.master = master;
    this.noise = makeNoise(ctx);
    this.ctx = ctx;
  }
}
