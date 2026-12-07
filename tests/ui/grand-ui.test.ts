// @vitest-environment jsdom
// The Sunday Grand Build's words and panels: the stage plaque, the hint line, the Sunday letter and the finished sheet, mounted with a fake controller.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stageViewOf } from '../../src/client/game/grand-plan';
import { COACH_KEY } from '../../src/client/ui/coach';
import { grandHint, phaseHint, stagePlaque } from '../../src/client/ui/format';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { tileIds, type TileFacts } from '../../src/client/ui/tiles';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { GRAND_MACHINE } from '../../src/shared/race/grand';
import { grandChallenge, grandSockets, grandStages, grandStart, GRAND_LETTER } from '../../src/shared/race';
import { CARD, fakeController, makeInit, state } from './fixtures';

const bp = getBlueprint(GRAND_MACHINE)!;
const stages = grandStages();
const ORDER = grandSockets();
const at = (n: number) => stageViewOf(bp, stages, { ...grandStart(), ...Object.fromEntries(ORDER.slice(0, n).map((id) => [id, bp.intended[id]])) });
const challenge = grandChallenge('2026-12-13', '2026-12-06');

describe('the stage plaque and the hint line', () => {
  it('names the stage and its place: "Stage 3 of 7: the melody cylinder"', () => {
    expect(stagePlaque(at(0))).toBe('Stage 1 of 7: the frame');
    expect(stagePlaque(at(4))).toBe('Stage 3 of 7: the melody cylinder');
    expect(stagePlaque(at(ORDER.length))).toBe('All 7 stages built');
  });

  it('says what to do: tap a part and then its glowing socket, and once it is whole, wind the key and run', () => {
    expect(grandHint(at(0)).text).toBe('Tap a part, then its glowing socket.');
    expect(grandHint(at(ORDER.length)).text).toMatch(/Wind the key, then press Run/);
  });

  it('is the line of a Grand Build before a Run has said anything, and the solver\'s once it has', () => {
    expect(phaseHint(state({ phase: 'diagnose', stage: at(1) })).text).toBe('Tap a part, then its glowing socket.');
    expect(phaseHint(state({ phase: 'fixing', stage: at(1) })).text).toBe('Tap a part, then its glowing socket.');
    expect(phaseHint(state({ phase: 'fixing', stage: at(ORDER.length), status: 'jams' })).text).toMatch(/jams/);
    expect(phaseHint(state({ phase: 'finished', stage: at(ORDER.length) })).text).toBe('Built. Well done.');
  });

  it('leaves a repair day\'s lines alone', () => {
    expect(phaseHint(state({ phase: 'fixing' })).text).toBe('Tap a tray part, then its socket.');
    expect(phaseHint(state({ phase: 'finished' })).text).toBe('Repaired. Well done.');
  });
});

describe('the panels on a Grand Build', () => {
  let ui: RaceUiHandle | undefined;
  let root: HTMLElement;
  const q = <T extends HTMLElement>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const init = () => ({ ...makeInit({ day: '2026-12-13' }), challenge, isGrandBuildDay: true as const });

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

  it('opens with the Sunday letter: Grand Build Sunday, the town\'s voice, the task, and "Begin the build"', () => {
    const begin = vi.fn();
    ui = mountRaceUi(root, Object.assign(fakeController({ phase: 'letter', elapsedMs: 0 }), { begin }), init());
    const card = q('.gf-letter');
    expect(card.textContent).toContain('Grand Build Sunday, The Music Box');
    expect(card.textContent).toContain(GRAND_LETTER.message);
    expect(card.textContent).toContain('Build it in seven stages');
    expect(card.textContent).not.toContain('What you will notice');
    const go = q<HTMLButtonElement>('.gf-letter .gf-primary');
    expect(go.textContent).toBe('Begin the build');
    go.click();
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it('shows the plaque with one pip per stage, and moves it as the stage changes', () => {
    const ctrl = fakeController({ phase: 'diagnose', stage: at(0) });
    ui = mountRaceUi(root, ctrl, init());
    if (!q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    const row = q('.gf-stage');
    expect(row.hidden).toBe(false);
    expect(q('.gf-stage-name').textContent).toBe('Stage 1 of 7: the frame');
    const pips = (): string[] => [...root.querySelectorAll('.gf-pips .gf-pip')].map((p) => p.className.replace('gf-pip is-', ''));
    expect(pips()).toEqual(['open', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
    ctrl.set({ stage: at(2) });
    expect(q('.gf-stage-name').textContent).toBe('Stage 2 of 7: the governor end');
    expect(pips()).toEqual(['done', 'open', 'todo', 'todo', 'todo', 'todo', 'todo']);
    ctrl.set({ stage: at(ORDER.length) });
    expect(q('.gf-stage-name').textContent).toBe('All 7 stages built');
    expect(pips()).toEqual(Array(7).fill('done'));
  });

  it('keeps the plaque off a repair day', () => {
    ui = mountRaceUi(root, fakeController({ phase: 'diagnose' }), makeInit());
    expect(q('.gf-stage').hidden).toBe(true);
  });

  it('keeps the winding dial quiet until the machine is whole: the key is the last part to go in', () => {
    const ctrl = fakeController({ phase: 'fixing', stage: at(3) });
    ui = mountRaceUi(root, ctrl, init());
    if (!q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    ui.setWind(0, 8, true);
    const dial = (): HTMLElement => q('.gf-wind');
    expect(dial().classList.contains('is-off')).toBe(true);
    ctrl.set({ stage: at(ORDER.length) });
    expect(dial().classList.contains('is-off')).toBe(false);
  });

  it('calls the finished sheet "Built" on a Grand Build', () => {
    const ctrl = fakeController({ phase: 'finished', stage: at(ORDER.length), card: CARD });
    ui = mountRaceUi(root, ctrl, init());
    const titles = [...root.querySelectorAll('.gf-sheet h2, .gf-sheet h1, .gf-sheet .gf-title')].map((n) => n.textContent);
    expect(titles).toContain('Built');
  });
});

describe('the workshop tiles on a Grand Build', () => {
  const facts = (over: Partial<TileFacts> = {}): TileFacts => ({ finished: true, loggedIn: true, friday: false, canReplay: false, canTown: true, ...over });
  it('leave out the ribbons gallery: everyone built the same machine, so there is no different build to look at', () => {
    expect(tileIds(facts({ grand: true }))).toEqual(['town']);
    expect(tileIds(facts())).toEqual(['town', 'ribbons']);
  });
});
