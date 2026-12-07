// @vitest-environment jsdom
// The results sheet's Sharp Eye lines: the bonus as its own row with the call under it, or the missed part named; nothing for a player who did not guess.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { COACH_KEY } from '../../src/client/ui/coach';
import { store } from '../../src/client/ui/storage';
import type { ScoreCard } from '../../src/shared/api';
import { CARD, fakeController, makeInit } from './fixtures';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const rows = (): string[] => [...root.querySelectorAll('.gf-rows:not(.gf-rows--pending) > li')].map((li) => li.textContent ?? '');

function finishWith(card: ScoreCard): void {
  const ctrl = fakeController({ phase: 'finished', card });
  ui = mountRaceUi(root, ctrl, makeInit());
}

describe('the score card', () => {
  it('shows the bonus as its own row, with "you called it" under it, and the rows still add up to the total', () => {
    finishWith({ ...CARD, total: CARD.total + 40, sharpEye: { called: true, bonus: 40, answer: 'main_spring' } });
    const lines = rows();
    const at = lines.findIndex((l) => l.startsWith('Sharp Eye'));
    expect(at).toBeGreaterThan(-1);
    expect(lines[at]).toContain('40');
    expect(lines[at]).toContain('of 50');
    expect(lines[at + 1]).toBe('Sharp Eye: you called it.');
    expect(lines.some((l) => l.startsWith('Other'))).toBe(false);
    expect(root.querySelector('.gf-total strong')?.textContent).toBe(String(CARD.total + 40));
  });

  it('names the part on a miss, with no row and no points', () => {
    finishWith({ ...CARD, sharpEye: { called: false, bonus: 0, answer: 'cylinder_wheel' } });
    const lines = rows();
    expect(lines.some((l) => l.startsWith('Sharp Eye'))).toBe(false);
    expect(lines.at(-1)).toBe('Not this time: it was the cylinder wheel.');
    expect(root.querySelector('.gf-total strong')?.textContent).toBe(String(CARD.total));
  });

  it('says nothing about Sharp Eye to a player who did not guess', () => {
    finishWith(CARD);
    expect(rows().join(' ')).not.toMatch(/Sharp Eye|Not this time/); // the score rows only: the cabinet in the Season pane names a Sharp Eye badge
  });
});
