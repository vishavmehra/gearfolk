// The opening-night fanfare: a short brass call on the music-box comb, through the existing procedural audio (no files). Only the expanded game plays
// it; the inline splash never makes a sound. If the page's audio is still locked (no tap yet) the engine ignores the notes, and the show goes on in silence.

/** What the fanfare needs of `AudioEngine`. */
export interface FanfareAudio {
  pluck(midi: number, velocity?: number, level?: number): void;
}

/** A call (three short, one held, then a rising run) ending on a full C chord: time in ms from the first note, MIDI note, strength. */
export const FANFARE: readonly (readonly [at: number, midi: number, velocity: number])[] = [
  [0, 72, 0.7],
  [170, 72, 0.7],
  [340, 72, 0.75],
  [620, 79, 0.9],
  [1100, 76, 0.7],
  [1280, 79, 0.75],
  [1460, 84, 0.85],
  [1900, 72, 0.8],
  [1900, 76, 0.7],
  [1900, 79, 0.8],
  [1900, 84, 0.95],
];

/** Plays the fanfare; `schedule` is `setTimeout` unless a test hands in a recorder. */
export function playFanfare(audio: FanfareAudio, schedule: (run: () => void, ms: number) => void = (run, ms) => void setTimeout(run, ms)): void {
  for (const [at, midi, velocity] of FANFARE) schedule(() => audio.pluck(midi, velocity), at);
}
