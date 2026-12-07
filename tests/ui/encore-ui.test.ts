// @vitest-environment jsdom
// Encore's panels: the offer on the score card, the Encore board on the Board tab, the "Encore done" card, and the HUD's Leave plaque and plaque of stages,
// mounted with a fake controller that carries a fake Encore.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encoreView } from '../../src/client/game/encore';
import type { EncoreHandle, EncoreResult, EncoreState } from '../../src/client/game/encore';
import { COACH_KEY } from '../../src/client/ui/coach';
import { penaltyRows, standingWords } from '../../src/client/ui/encore-ui';
import { boardRows } from '../../src/client/ui/encore-panes';
import { phaseHint, stagePlaque } from '../../src/client/ui/format';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import type { EncoreBoardResponse } from '../../src/shared/encore-api';
import { ENCORE_HELPER_MS, ENCORE_WRONG_RUN_MS } from '../../src/shared/race/encore';
import { CARD, fakeController, makeInit, state } from './fixtures';

const IDLE: EncoreState = { mode: 'idle', ranked: true, stage: 1, total: 3, phase: 'finished', status: null, xray: false, elapsedMs: 0, wrongRuns: 0, helpers: 0 };

function fakeEncore() {
  let s: EncoreState = IDLE;
  const subs = new Set<(s: EncoreState) => void>();
  const facts = { offer: { ranked: true } as { ranked: boolean } | null, available: true };
  const calls: string[] = [];
  const handle: EncoreHandle & { calls: string[]; facts: typeof facts; set(next: Partial<EncoreState>): void } = {
    calls,
    facts,
    set(next) {
      s = { ...s, ...next };
      subs.forEach((cb) => cb(s));
    },
    onState(cb) {
      subs.add(cb);
      cb(s);
      return () => subs.delete(cb);
    },
    snapshot: () => s,
    available: () => facts.available,
    offer: () => facts.offer,
    start: () => void calls.push('start'),
    close() {
      calls.push('close');
      handle.set({ ...IDLE });
    },
    dispose: () => undefined,
  };
  return handle;
}

const RESULT: EncoreResult = { ms: 150_000 + 2 * ENCORE_WRONG_RUN_MS + ENCORE_HELPER_MS, ranked: true, wrongRuns: 2, helpers: 1, best: 140_000, rank: 3, improved: false };
const BOARD: EncoreBoardResponse = {
  day: '2026-12-07',
  racers: 14,
  rows: [
    { rank: 1, name: 'cogwright_mira', ms: 95_000 },
    { rank: 2, name: 'tick_and_tock', ms: 101_000 },
  ],
  me: { rank: 9, name: 'gearhand', ms: 188_000 },
};

describe('words', () => {
  it('say where a ranked Encore stands, and that a practice one is not on the board', () => {
    expect(standingWords(RESULT)).toBe("Number 3 on today's Encore board. Your best today is 2:20; this one did not beat it.");
    expect(standingWords({ ...RESULT, improved: true })).toBe("Number 3 on today's Encore board. A new best.");
    expect(standingWords({ ...RESULT, ranked: false })).toBe('A practice Encore: not on the board.');
  });

  it('list the clock and only the penalties that happened', () => {
    const text = penaltyRows(RESULT).map((li) => li.textContent);
    expect(text).toEqual(['Three repairs, one clock2:30', 'Wrong Runs (2)+0:20', 'Helper calls (1)+0:30']);
    expect(penaltyRows({ ...RESULT, ms: 90_000, wrongRuns: 0, helpers: 0 }).map((li) => li.textContent)).toEqual(['Three repairs, one clock1:30', 'No wrong Runs, no Helper calls+0:00']);
  });

  it('call the stage plaque "Encore 2 of 3" and the hint line the symptom, then the next-fault line', () => {
    const symptom = { kind: 'short_runtime', seconds: 6 } as const;
    expect(stagePlaque(encoreView(2, 3, false, symptom))).toBe('Encore 2 of 3');
    expect(phaseHint(state({ phase: 'diagnose', stage: encoreView(2, 3, false, symptom) })).text).toMatch(/\S/);
    expect(phaseHint(state({ phase: 'runsTrue', stage: encoreView(2, 3, false, symptom, true) })).text).toBe('Mended. The next fault is going in.');
    expect(phaseHint(state({ phase: 'runsTrue', stage: encoreView(3, 3, false, symptom, true) })).text).toBe('Mended. Sending your Encore time.');
    expect(phaseHint(state({ phase: 'finished', stage: encoreView(3, 3, true) })).text).toBe('Encore done. Well played.');
  });

  it('draw the board with the viewer\'s own row after a gap when they are below the rows on screen', () => {
    const lis = boardRows(BOARD, 'gearhand');
    expect(lis.map((li) => li.className)).toEqual(['', '', 'gf-gap', 'is-you']);
    expect(lis[3].textContent).toContain('u/gearhand');
    expect(boardRows({ ...BOARD, me: undefined }, 'gearhand')).toHaveLength(2);
    expect(boardRows({ ...BOARD, rows: [], me: undefined }, null)[0].textContent).toMatch(/No Encore times/);
    const inTop = boardRows({ ...BOARD, me: { rank: 2, name: 'tick_and_tock', ms: 101_000 } }, 'tick_and_tock');
    expect(inTop.map((li) => li.className)).toEqual(['', 'is-you']); // already on screen: not shown twice
  });
});

describe('the panels with an Encore', () => {
  let ui: RaceUiHandle | undefined;
  let root: HTMLElement;
  let encore: ReturnType<typeof fakeEncore>;
  let boardAnswer: () => Response;
  const q = <T extends HTMLElement>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const mount = (initial: Parameters<typeof fakeController>[0], over: Partial<ReturnType<typeof makeInit>> = {}) => {
    const ctrl = fakeController(initial, { card: CARD });
    ui = mountRaceUi(root, Object.assign(ctrl, { encore }), { ...makeInit(), ...over });
    return ctrl;
  };
  const flush = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    localStorage.clear();
    store.clear();
    localStorage.setItem(COACH_KEY, '1');
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    encore = fakeEncore();
    boardAnswer = () => new Response(JSON.stringify(BOARD), { status: 200, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (String(url).startsWith('/api/encore/board') ? boardAnswer() : new Response(JSON.stringify({ board: [], live: { racers: 0, bestMs: null } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))),
    );
  });
  afterEach(() => {
    ui?.dispose();
    ui = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('offers the Encore on the score card, and a tap closes the sheet and starts it', () => {
    mount({ phase: 'finished', card: CARD });
    const offer = q('.gf-encore-offer');
    expect(offer.hidden).toBe(false);
    const go = q<HTMLButtonElement>('.gf-encore-go');
    expect(go.textContent).toBe('Encore: three more faults, one clock');
    expect(offer.textContent).toMatch(/wrong Run adds 10 s/);
    go.click();
    expect(encore.calls).toEqual(['start']);
    expect(q('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(true);
  });

  it('says that a practice Encore will not go on the board, and hides the offer when there is none', () => {
    encore.facts.offer = { ranked: false };
    mount({ phase: 'finished', card: CARD });
    expect(q('.gf-encore-best').textContent).toMatch(/practice Encore/);
    encore.facts.offer = null;
    ui?.open('score');
    expect(q('.gf-encore-offer').hidden).toBe(true);
  });

  it('shows the Encore board under the day\'s board, with the viewer\'s row, and nothing on a day with no Encore', async () => {
    mount({ phase: 'finished', card: CARD });
    ui?.open('board');
    await flush();
    const rows = [...root.querySelectorAll('.gf-board--encore li')].map((li) => li.textContent);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('u/cogwright_mira');
    expect(rows[0]).toContain('1:35');
    expect(rows[3]).toContain('u/gearhand');
    expect(q('.gf-encore-board').textContent).toContain("14 on today's Encore board");
    ui?.dispose();
    root.replaceChildren();
    encore.facts.available = false;
    mount({ phase: 'finished', card: CARD });
    expect(q('.gf-encore-board').hidden).toBe(true);
  });

  it('shows a way to try again when the Encore board cannot be read', async () => {
    boardAnswer = () => new Response(JSON.stringify({ error: 'down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    mount({ phase: 'finished', card: CARD });
    ui?.open('board');
    await flush();
    expect(q('.gf-encore-board .gf-state--error').textContent).toMatch(/down/);
    boardAnswer = () => new Response(JSON.stringify(BOARD), { status: 200, headers: { 'Content-Type': 'application/json' } });
    q<HTMLButtonElement>('.gf-encore-board .gf-ghost').click();
    await flush();
    expect(root.querySelectorAll('.gf-board--encore li')).toHaveLength(4);
  });

  it('puts up the "Encore done" card with no medal, and leaves the day\'s score sheet shut until the player goes back to it', () => {
    const ctrl = mount({ phase: 'finished', card: CARD });
    q<HTMLButtonElement>('.gf-sheet .gf-close').click(); // the day's own sheet opened with the card: the player has read it
    encore.set({ mode: 'done', phase: 'finished', ranked: true, stage: 3, elapsedMs: RESULT.ms, result: RESULT });
    ctrl.set({ stage: encoreView(3, 3, true) }); // what `withEncore` hands the panels
    const card = q('.gf-encore-card');
    expect(card.closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    expect(card.textContent).toContain('Encore done');
    expect(card.textContent).toContain('3:20'); // 150 s + two wrong Runs + a Helper call
    expect(card.textContent).toContain("Number 3 on today's Encore board");
    expect(card.querySelector('.gf-seal, [role="img"]')).toBeNull();
    expect(q('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(true); // the day's score sheet does not pop up again
    const [board, again, back] = [...card.querySelectorAll<HTMLButtonElement>('button')];
    expect([board.textContent, again.textContent, back.textContent]).toEqual(['Encore board', 'Encore again', 'Back to results']);
    again.click();
    expect(encore.calls).toEqual(['start']);
    board.click();
    expect(q('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    back.click();
    expect(encore.calls).toEqual(['start', 'close']);
    expect(card.closest<HTMLElement>('.gf-overlay')?.hidden).toBe(true);
  });

  it('shows the new Encore badge on the done card when the server named one, and nothing when it did not', () => {
    mount({ phase: 'finished', card: CARD });
    encore.set({ mode: 'done', phase: 'finished', ranked: true, result: RESULT });
    const card = q('.gf-encore-card');
    expect(card.querySelector<HTMLElement>('.gf-newbadge')?.hidden).toBe(true);
    encore.set({ mode: 'done', phase: 'finished', ranked: true, result: { ...RESULT, newBadges: ['encore'] } });
    const badge = card.querySelector<HTMLElement>('.gf-newbadge')!;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toContain('New badge');
    expect(badge.textContent).toContain('Encore');
  });

  it('calls a practice Encore practice, and shows the note that took it off the board', () => {
    mount({ phase: 'finished', card: CARD });
    encore.set({ mode: 'done', phase: 'finished', ranked: false, notice: 'The workshop would not take this stage, so this Encore is for practice.', result: { ...RESULT, ranked: false } });
    const card = q('.gf-encore-card');
    expect(card.textContent).toContain('A practice Encore: not on the board.');
    expect(card.textContent).toContain('would not take this stage');
  });

  it('turns the Letter plaque into a two-tap Leave while an Encore is on, and hides Finish and the flourish tray', () => {
    const letterBtn = (): HTMLButtonElement => q('.gf-top-right button');
    const ctrl = mount({ phase: 'diagnose', stage: encoreView(1, 3, false), card: CARD });
    if (!q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    encore.set({ mode: 'on', phase: 'diagnose' });
    expect(letterBtn().textContent).toBe('Leave');
    expect(q('.gf-ctl--finish').hidden).toBe(true);
    expect(q('.gf-stage-name').textContent).toBe('Encore 1 of 3');
    letterBtn().click();
    expect(encore.calls).toEqual([]);
    expect(q('.gf-hint').textContent).toContain('Tap Leave again');
    letterBtn().click();
    expect(encore.calls).toEqual(['close']);
    ctrl.set({ stage: undefined, phase: 'finished' }); // the race's own state is back
    expect(letterBtn().textContent).toBe('Letter');
    expect(q('.gf-ctl--finish').hidden).toBe(false);
  });
});
