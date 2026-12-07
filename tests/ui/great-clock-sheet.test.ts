// @vitest-environment jsdom
// The score card's Great Clock line (lane GC): "You wound the Great Clock: 62 of 75" after a ranked finish, nothing for a practice run or an old server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScoreCard } from '../../src/shared/api';
import { COACH_KEY } from '../../src/client/ui/coach';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { CARD, fakeController, makeInit, PRACTICE_CARD } from './fixtures';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
});

const lineFor = (card: ScoreCard): HTMLElement => {
  ui = mountRaceUi(root, fakeController({ phase: 'finished', card, ranked: card.ranked }), makeInit());
  return root.querySelector<HTMLElement>('.gf-greatclock')!;
};

describe('the score card: You wound the Great Clock', () => {
  it('says how far the clock has been wound, towards the next goal, after a ranked finish', () => {
    const line = lineFor({ ...CARD, greatClock: { week: '2026-W50', turns: 62, goals: [25, 75, 150], milestone: 1 } });
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe('You wound the Great Clock: 62 of 75');
  });

  it('says the festival is on once all three goals are reached', () => {
    const line = lineFor({ ...CARD, greatClock: { week: '2026-W50', turns: 151, goals: [25, 75, 150], milestone: 3 } });
    expect(line.textContent).toBe('You wound the Great Clock: turn 151. The festival is on.');
  });

  it('is hidden for a practice run and for a server that sends no clock', () => {
    expect(lineFor(PRACTICE_CARD).hidden).toBe(true);
    ui?.dispose();
    root.replaceChildren();
    expect(lineFor(CARD).hidden).toBe(true);
    expect(lineFor(CARD).textContent).toBe('');
  });

  it('sits right under the standing and holds no link', () => {
    const line = lineFor({ ...CARD, greatClock: { week: '2026-W50', turns: 3, goals: [25, 75, 150], milestone: 0 } });
    // in the head of the card: after the standing (and the medal strip and any new-badge plate), before the time and the rows
    const kids = [...(line.parentElement?.children ?? [])];
    const at = kids.indexOf(line);
    expect(kids.findIndex((k) => k.classList.contains('gf-standing'))).toBeLessThan(at);
    expect(kids.findIndex((k) => k.classList.contains('gf-time'))).toBeGreaterThan(at);
    expect(line.innerHTML).not.toMatch(/https?:|<a /);
  });
});
