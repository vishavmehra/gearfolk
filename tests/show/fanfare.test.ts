import { describe, expect, it } from 'vitest';
import { FANFARE, playFanfare } from '../../src/client/show/fanfare';

describe('the fanfare', () => {
  it('plays every note through the audio at its time, and ends on a chord of C', () => {
    const plucks: { at: number; midi: number; velocity?: number }[] = [];
    let clock = 0;
    const audio = { pluck: (midi: number, velocity?: number) => void plucks.push({ at: clock, midi, velocity }) };
    playFanfare(audio, (run, ms) => {
      clock = ms;
      run();
    });
    expect(plucks).toHaveLength(FANFARE.length);
    expect(plucks.map((p) => p.at)).toEqual(FANFARE.map((f) => f[0]));
    const last = plucks.filter((p) => p.at === plucks.at(-1)!.at).map((p) => p.midi % 12);
    expect(new Set(last)).toEqual(new Set([0, 4, 7]));
    expect(FANFARE.every(([, midi, velocity]) => midi >= 60 && midi <= 96 && velocity > 0 && velocity <= 1)).toBe(true);
    expect(Math.max(...FANFARE.map((f) => f[0]))).toBeLessThan(3_000);
  });

  it('is a quiet no-op against an audio engine that is still locked', () => {
    const calls: number[] = [];
    playFanfare({ pluck: (m) => void calls.push(m) }, (run) => run());
    expect(calls.length).toBe(FANFARE.length);
  });
});
