import { describe, expect, it } from 'vitest';
import { commandOf, plaqueCommand, resolveDown, resolvePointer } from '../../src/client/touch/resolve';
import type { Hit } from '../../src/client/touch/resolve';

const part = (partId: string, distPx = 0, socket: string | null = null, ref?: number): Hit => ({ kind: 'part', partId, socket, distPx, ref });
const socket = (id: string, distPx = 0): Hit => ({ kind: 'socket', socket: id, distPx });
const plaque = (name: string, distPx = 0): Hit => ({ kind: 'plaque', name, distPx });
const key: Hit = { kind: 'key', partId: 'winding_key', socket: 'key_seat', distPx: 0 };

describe('resolvePointer', () => {
  it('a seated part is pulled', () => {
    const action = resolvePointer([part('gear_16', 3, 'drive')], null);
    expect(action).toEqual({ type: 'pull', partId: 'gear_16', socket: 'drive' });
    expect(commandOf(action)).toEqual({ kind: 'pull', partId: 'gear_16', socket: 'drive' });
  });

  it('a tray part is chosen, and tapping the chosen part again lets it go', () => {
    expect(resolvePointer([part('gear_20', 0, null, 7)], null)).toEqual({ type: 'select', partId: 'gear_20', ref: 7 });
    expect(resolvePointer([part('gear_20')], 'gear_20')).toEqual({ type: 'clear' });
    expect(resolvePointer([part('spring')], 'gear_20')).toEqual({ type: 'select', partId: 'spring' }); // another part: the choice moves
    expect(commandOf(resolvePointer([part('gear_20')], null))).toBeNull(); // choosing is not a player action the race counts
  });

  it('a socket takes the chosen part, and is nothing without one', () => {
    const action = resolvePointer([socket('drive', 5)], 'gear_20');
    expect(action).toEqual({ type: 'seat', partId: 'gear_20', socket: 'drive' });
    expect(commandOf(action)).toEqual({ kind: 'seat', partId: 'gear_20', socket: 'drive' });
    expect(resolvePointer([socket('drive')], null)).toEqual({ type: 'clear' });
  });

  it('the key winds one unit', () => {
    const action = resolvePointer([key], null);
    expect(action).toEqual({ type: 'wind', units: 1 });
    expect(commandOf(action)).toEqual({ kind: 'wind', units: 1 });
  });

  it('a plaque wins over anything behind it', () => {
    expect(resolvePointer([part('gear_16', 0, 'drive'), socket('drive'), plaque('UI_Run', 8)], 'gear_20')).toEqual({ type: 'press', name: 'UI_Run' });
  });

  it('the nearest target wins, and an empty socket beats a part that is only a little nearer while a part is chosen', () => {
    expect(resolvePointer([part('spring', 4), part('gear_20', 2)], null)).toEqual({ type: 'select', partId: 'gear_20' });
    expect(resolvePointer([part('spring', 3), socket('drive', 9)], 'gear_20')).toEqual({ type: 'seat', partId: 'gear_20', socket: 'drive' });
    expect(resolvePointer([part('spring', 0), socket('drive', 12)], 'gear_20')).toEqual({ type: 'select', partId: 'spring' });
  });

  it('a socket the chosen part fits wins over one it does not fit, when they overlap', () => {
    const fits = (id: string, distPx: number, f: boolean): Hit => ({ kind: 'socket', socket: id, distPx, fits: f });
    expect(resolvePointer([fits('governor', 0, false), fits('bracket_left', 0, true)], 'bracket_support')).toEqual({ type: 'seat', partId: 'bracket_support', socket: 'bracket_left' });
    expect(resolvePointer([fits('governor', 0, false), fits('bracket_left', 6, true)], 'bracket_support')).toEqual({ type: 'seat', partId: 'bracket_support', socket: 'bracket_left' });
    expect(resolvePointer([fits('governor', 0, false), fits('bracket_left', 12, true)], 'bracket_support')).toEqual({ type: 'seat', partId: 'bracket_support', socket: 'governor' });
    expect(resolvePointer([fits('governor', 3, false)], 'bracket_support')).toEqual({ type: 'seat', partId: 'bracket_support', socket: 'governor' });
  });

  it('nothing under the pointer lets go of the chosen part', () => {
    expect(resolvePointer([], 'gear_20')).toEqual({ type: 'clear' });
  });
});

describe('resolveDown (what a press that becomes a drag takes)', () => {
  it('takes the nearest part or key, never a plaque or a socket', () => {
    expect(resolveDown([socket('drive'), part('gear_20', 6, null, 3), part('spring', 2)])).toEqual({ type: 'part', partId: 'spring', socket: null, ref: undefined });
    expect(resolveDown([key])).toMatchObject({ type: 'key', socket: 'key_seat' });
    expect(resolveDown([socket('drive')])).toBeNull();
    expect(resolveDown([plaque('UI_Run'), part('spring')])).toBeNull();
  });
});

describe('plaqueCommand', () => {
  it('names the three plaques the race counts, and the lens flips its state', () => {
    expect(plaqueCommand('UI_Run', false)).toEqual({ kind: 'run' });
    expect(plaqueCommand('UI_Helper', false)).toEqual({ kind: 'helper' });
    expect(plaqueCommand('UI_Lens', false)).toEqual({ kind: 'xray', on: true });
    expect(plaqueCommand('UI_Lens', true)).toEqual({ kind: 'xray', on: false });
    expect(plaqueCommand('UI_Pause', false)).toBeNull();
  });
});
