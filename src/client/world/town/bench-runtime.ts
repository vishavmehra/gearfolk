/**
 * What a machine on the race bench needs from the town runtime and nothing else: its finished rig steps (`stepRig`), the Music Box melody plays from the
 * cylinder's angle, and the X-ray lens opens the machine. The race has no town, so there is no wake, night, plot or Otto here (runtime.ts has them).
 * Nothing here allocates per frame.
 */
import type { TownAudio } from '../audio/engine';
import { notesBetween } from '../audio/notes';
import type { MelodyNote } from '../audio/notes';
import { disposeBaked } from './bake';
import { stepRig } from './motion';
import type { MachineRig } from './motion';
import { XRAY_SHELL, XRayView, xrayMovers } from './xray-view';

const TAU = Math.PI * 2;

/** A frame longer than this (a hidden tab, a hitch) is cut, so the melody never leaps. */
const MAX_FRAME_S = 0.1;

export class BenchRuntime {
  /** What X-ray does to the picture: the bench machine and every rig added here. */
  readonly xray = new XRayView();
  private readonly rigs: MachineRig[] = [];
  private readonly xrayOf = new Map<MachineRig, () => void>();
  private readonly playNote = (note: MelodyNote): void => this.audio?.pluck(note.midi, note.velocity, 1);

  constructor(private readonly audio: TownAudio | null = null) {}

  /** Registers a finished machine: it is stepped every frame and the lens can open it. */
  addRig(rig: MachineRig): void {
    rig.audio = this.audio;
    if (this.rigs.includes(rig)) return;
    this.rigs.push(rig);
    this.xrayOf.set(rig, this.xray.add({ root: rig.root, prefixes: XRAY_SHELL[rig.machineId] ?? [], lens: () => true, moving: () => xrayMovers(rig) }));
  }

  /** Takes a rig away for good: its merged geometries go with it. */
  removeRig(rig: MachineRig): void {
    const i = this.rigs.indexOf(rig);
    if (i >= 0) this.rigs.splice(i, 1);
    this.xrayOf.get(rig)?.();
    this.xrayOf.delete(rig);
    disposeBaked(rig);
  }

  /** True while anything on the bench is changing: a machine running or easing, X-ray fading. */
  get busy(): boolean {
    if (this.xray.busy) return true;
    for (let i = 0; i < this.rigs.length; i++) if (this.rigs[i].running || this.rigs[i].speed > 0) return true;
    return false;
  }

  update(delta: number, time: number): void {
    const dt = delta < MAX_FRAME_S ? delta : MAX_FRAME_S;
    for (let i = 0; i < this.rigs.length; i++) {
      const rig = this.rigs[i];
      stepRig(rig, dt, time);
      this.playMelody(rig);
    }
    this.xray.update(dt);
  }

  /** The cylinder is a music-box cylinder: the pins that pass the comb since last frame ring. */
  private playMelody(rig: MachineRig): void {
    const rotor = rig.melody;
    if (!rotor || rig.speed === 0) return;
    const turns = rotor.theta / TAU;
    if (turns <= rig.melodyAt) return;
    notesBetween(rig.melodyAt, turns, this.playNote);
    rig.melodyAt = turns;
  }
}
