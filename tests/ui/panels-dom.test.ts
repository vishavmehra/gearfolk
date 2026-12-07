// @vitest-environment jsdom
// The panels mounted in a DOM with a fake controller and a stubbed API: what a tap does, and what each state shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { COACH_KEY } from '../../src/client/ui/coach';
import { store } from '../../src/client/ui/storage';
import { flairText } from '../../src/shared/flair';
import { BOARD, CARD, fakeController, makeInit, PRACTICE_CARD, type FakeController } from './fixtures';

const reply = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let ui: RaceUiHandle | undefined;
let root: HTMLElement;
let fetchMock: ReturnType<typeof vi.fn>;

const q = <T extends HTMLElement>(sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const medal = (label: string): HTMLButtonElement => q(`button[aria-label="${label}"]`);
const disabled = (el: Element): boolean => el.getAttribute('aria-disabled') === 'true';
const flush = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0));

function mount(ctrl: FakeController, init = makeInit(), dismissLetter = true): void {
  ui = mountRaceUi(root, ctrl, init);
  if (dismissLetter && !q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
}

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has no canvas: the painters find a zero-sized box and return, but silence the stub warning anyway.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
  fetchMock = vi.fn(async () => reply({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('letter card', () => {
  it('opens on the first state, shows the letter and the symptom, and begins the repair', () => {
    const begin = vi.fn();
    const ctrl = Object.assign(fakeController({ phase: 'letter', elapsedMs: 0 }), { begin });
    mount(ctrl, makeInit(), false);
    const card = q('.gf-letter');
    expect(card.closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    expect(card.textContent).toContain('Is it tired?');
    expect(card.textContent).toContain('It runs for only 6 seconds');
    q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    expect(card.closest<HTMLElement>('.gf-overlay')?.hidden).toBe(true);
    expect(begin).toHaveBeenCalledTimes(1);
  });
  it('can be read again from the HUD without beginning twice', () => {
    const begin = vi.fn();
    mount(Object.assign(fakeController(), { begin }));
    expect(begin).toHaveBeenCalledTimes(1);
    [...root.querySelectorAll<HTMLButtonElement>('.gf-top-right button')].find((b) => b.textContent === 'Letter')?.click();
    expect(q('.gf-letter').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    expect(q('.gf-letter .gf-primary').textContent).toBe('Back to the bench');
    q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    expect(begin).toHaveBeenCalledTimes(1);
  });
});

describe('HUD', () => {
  it('shows the clock as m:ss and ticks it while the player works', () => {
    mount(fakeController({ elapsedMs: 41_000 }));
    expect(q('.gf-clock-time').textContent).toBe('0:41');
    vi.advanceTimersByTime(2_000);
    expect(q('.gf-clock-time').textContent).toBe('0:43');
  });
  it('sends the Run, X-ray and Helper taps to the controller', () => {
    const ctrl = fakeController();
    mount(ctrl);
    medal('Ask the Helper for a hint').click();
    medal('X-ray lens').click();
    medal('Run the machine').click();
    expect(ctrl.calls).toEqual(['helper', 'xray', 'run']);
    expect(medal('X-ray lens').getAttribute('aria-pressed')).toBe('true');
  });
  it('keeps Finish off until the build runs true, and says why when it is tapped', () => {
    const ctrl = fakeController();
    mount(ctrl);
    const finish = medal('Finish and send your time');
    expect(disabled(finish)).toBe(true);
    finish.click();
    expect(ctrl.calls).toEqual([]);
    expect(q('.gf-hint').textContent).toMatch(/run true first/);
    ctrl.set({ phase: 'runsTrue', status: 'runs', canFinish: true });
    expect(disabled(finish)).toBe(false);
    expect(q('.gf-hint').textContent).toMatch(/It runs true/);
  });
  it('turns Run and Helper off while a test run is in progress', () => {
    const ctrl = fakeController();
    mount(ctrl);
    medal('Run the machine').click();
    expect(disabled(medal('Run the machine'))).toBe(true);
    expect(disabled(medal('Ask the Helper for a hint'))).toBe(true);
    expect(disabled(medal('X-ray lens'))).toBe(false);
    ctrl.calls.length = 0;
    medal('Run the machine').click();
    expect(ctrl.calls).toEqual([]);
  });
  it('shows Ranked or Practice from the state', () => {
    const ctrl = fakeController({ ranked: true });
    mount(ctrl);
    expect(q('.gf-chip').textContent).toBe('Ranked');
    ctrl.set({ ranked: false });
    expect(q('.gf-chip').textContent).toBe('Practice');
  });
  it('tags a Grand Build preview Preview, not Practice, until it is ranked (it never is)', () => {
    const ctrl = fakeController({ ranked: false });
    mount(ctrl, { ...makeInit(), preview: true });
    expect(q('.gf-chip').textContent).toBe('Preview');
  });
  it('shows the logged-out banner only when logged out', () => {
    mount(fakeController(), makeInit({ loggedIn: false }));
    expect(q<HTMLElement>('.gf-banner').hidden).toBe(false);
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(fakeController(), makeInit());
    expect(q<HTMLElement>('.gf-banner').hidden).toBe(true);
  });
});

describe('finish and the score card', () => {
  it('finishes, opens the score card, and the rows add up to the total shown', async () => {
    const ctrl = fakeController({ phase: 'runsTrue', status: 'runs', canFinish: true });
    mount(ctrl);
    medal('Finish and send your time').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(ctrl.calls).toEqual(['finish']);
    const sheet = q<HTMLElement>('.gf-sheet');
    expect(sheet.closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    const points = [...sheet.querySelectorAll('.gf-rows .gf-row-pts')].map((e) => Number(e.firstChild?.textContent));
    expect(points).toEqual([300, 212, 140, 90]);
    expect(Number(q('.gf-total strong').textContent)).toBe(points.reduce((a, b) => a + b, 0));
    expect(q('.gf-time strong').textContent).toBe('0:41');
    expect(sheet.textContent).toContain('number 4');
  });
  it('says so, and lets the player try again, when the finish request fails', async () => {
    const ctrl = fakeController({ phase: 'runsTrue', status: 'runs', canFinish: true });
    ctrl.finish = () => Promise.reject(new Error('down'));
    mount(ctrl);
    medal('Finish and send your time').click();
    await flush();
    expect(q('.gf-hint').textContent).toMatch(/Could not send/);
    expect(disabled(medal('Finish and send your time'))).toBe(false);
  });
  it('practice again closes the card and hands the bench back', async () => {
    const ctrl = fakeController({ phase: 'finished', card: CARD });
    mount(ctrl);
    expect(q<HTMLElement>('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(false);
    q<HTMLButtonElement>('.gf-ghost').click();
    expect(ctrl.calls).toEqual(['practiceAgain']);
    expect(q<HTMLElement>('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden).toBe(true);
    expect(q('.gf-chip').textContent).toBe('Practice');
  });
});

describe('share button', () => {
  const shareBtn = (): HTMLButtonElement => q('.gf-share-block .gf-primary');

  it('posts once, then reads Shared and stays off', async () => {
    mount(fakeController({ phase: 'finished', card: CARD }));
    expect(shareBtn().textContent).toBe('Reply as u/gearhand');
    expect(disabled(shareBtn())).toBe(false);
    shareBtn().click();
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('/api/share', expect.objectContaining({ method: 'POST' }));
    expect(shareBtn().textContent).toBe('Shared');
    expect(disabled(shareBtn())).toBe(true);
    shareBtn().click();
    await flush();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('/api/share'))).toHaveLength(1);
  });
  it('treats a 409 as already shared', async () => {
    fetchMock.mockImplementation(async () => reply({ error: 'Already shared today.' }, 409));
    mount(fakeController({ phase: 'finished', card: CARD }));
    shareBtn().click();
    await flush();
    expect(shareBtn().textContent).toBe('Shared');
    expect(disabled(shareBtn())).toBe(true);
  });
  it('remembers a share across a reload of the page', async () => {
    mount(fakeController({ phase: 'finished', card: CARD }));
    shareBtn().click();
    await flush();
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(fakeController({ phase: 'finished', card: CARD }));
    expect(disabled(shareBtn())).toBe(true);
  });
  it('reports a failure and lets the player try again', async () => {
    fetchMock.mockImplementation(async () => reply({ error: 'The workshop answered 500.' }, 500));
    mount(fakeController({ phase: 'finished', card: CARD }));
    shareBtn().click();
    await flush();
    expect(q('.gf-share-block .gf-note').textContent).toBe('The workshop answered 500.');
    expect(disabled(shareBtn())).toBe(false);
  });
  it('is disabled when logged out', () => {
    mount(fakeController({ phase: 'finished', card: PRACTICE_CARD, ranked: false }), makeInit({ loggedIn: false }));
    expect(disabled(shareBtn())).toBe(true);
    expect(shareBtn().textContent).toBe('Reply as u/you');
    expect(q('.gf-share-block .gf-note').textContent).toMatch(/Log in/);
  });
  it('is disabled for a practice run by a logged-in player', () => {
    mount(fakeController({ phase: 'finished', card: PRACTICE_CARD, ranked: false }));
    expect(disabled(shareBtn())).toBe(true);
    expect(q('.gf-standing').textContent).toMatch(/Practice run/);
  });
});

describe('board tab and flair', () => {
  it('opens from the HUD, lists the top rows, and refreshes from the API', async () => {
    fetchMock.mockImplementation(async () =>
      reply({ day: '2026-12-07', board: [{ rank: 1, name: 'fresh_name', total: 790, ms: 30_000 }], live: { racers: 38, bestMs: 30_000 } })
    );
    mount(fakeController());
    [...root.querySelectorAll<HTMLButtonElement>('.gf-top-right button')].find((b) => b.textContent === 'Board')?.click();
    expect(q('.gf-board').children).toHaveLength(6);
    await flush();
    expect(q('.gf-board').textContent).toContain('u/fresh_name');
    expect(q('.gf-live').textContent).toBe('38 racers, fastest 0:30');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/board?day=2026-12-07');
  });
  it('highlights the player, and adds their row below the top rows once ranked', async () => {
    const ctrl = fakeController({ phase: 'finished', card: { ...CARD, rank: 9, total: 640, ms: 91_000 } });
    mount(ctrl);
    q<HTMLButtonElement>('.gf-tabs button:last-child').click();
    await flush();
    const rows = [...q('.gf-board').children];
    expect(rows.at(-1)?.classList.contains('is-you')).toBe(true);
    expect(rows.at(-1)?.textContent).toContain('u/gearhand');
    expect(rows.at(-2)?.classList.contains('gf-gap')).toBe(true);
  });
  it("shows the viewer's own row from the server below the rows on screen, with no card of their own", async () => {
    const mine = { rank: 19, name: 'gearhand', total: 610, ms: 120_000 };
    fetchMock.mockImplementation(async () => reply({ day: '2026-12-07', board: BOARD, live: { racers: 40, bestMs: 30_000 }, me: mine }));
    mount(fakeController());
    [...root.querySelectorAll<HTMLButtonElement>('.gf-top-right button')].find((b) => b.textContent === 'Board')?.click();
    expect(q('.gf-board').children).toHaveLength(6); // before the answer: the top rows only
    await flush();
    const rows = [...q('.gf-board').children];
    expect(rows).toHaveLength(8);
    expect(rows.at(-2)?.classList.contains('gf-gap')).toBe(true);
    expect(rows.at(-1)?.classList.contains('is-you')).toBe(true);
    expect(rows.at(-1)?.textContent).toContain('19');
    expect(rows.at(-1)?.textContent).toContain('2:00');
  });
  it('previews the flair in the words the server writes', () => {
    mount(fakeController({ phase: 'finished', card: CARD })); // a streak of 3 and a first ranked run today: 4
    expect(q('.gf-flair-preview').textContent).toBe(`Would show: ${flairText(4)}`);
    expect(q('.gf-flair-preview').textContent).toBe('Would show: Gearfolk 4-day streak');
  });
  it('turns the flair on through the API and shows the server preview', async () => {
    fetchMock.mockImplementation(async () => reply({ on: true, preview: 'Gearfolk 4-day streak' }));
    mount(fakeController({ phase: 'finished', card: CARD }));
    const sw = q<HTMLButtonElement>('.gf-switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    sw.click();
    await flush();
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ on: true });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(q('.gf-flair-preview').textContent).toBe('Showing: Gearfolk 4-day streak');
  });
  it('keeps the flair as it was when the API fails', async () => {
    fetchMock.mockImplementation(async () => reply({ error: 'No permission.' }, 403));
    mount(fakeController({ phase: 'finished', card: CARD }));
    q<HTMLButtonElement>('.gf-switch').click();
    await flush();
    expect(q('.gf-switch').getAttribute('aria-checked')).toBe('false');
    expect(q('.gf-flair .gf-note').textContent).toBe('No permission.');
  });
  it('stays opted out, with a gentle note, when the app cannot write flair (503)', async () => {
    fetchMock.mockImplementation(async () => reply({ error: 'flair scope missing' }, 503));
    mount(fakeController({ phase: 'finished', card: CARD }));
    q<HTMLButtonElement>('.gf-switch').click();
    await flush();
    expect(q('.gf-switch').getAttribute('aria-checked')).toBe('false');
    expect(q('.gf-flair .gf-note').textContent).toMatch(/not available.*stays off/);
    expect(q('.gf-flair .gf-note').textContent).not.toMatch(/scope/);
  });
  it('hides the flair row when logged out', () => {
    mount(fakeController({ phase: 'finished', card: PRACTICE_CARD, ranked: false }), makeInit({ loggedIn: false }));
    expect(q<HTMLElement>('.gf-flair').hidden).toBe(true);
  });
});

describe('winding dial', () => {
  const dial = (): HTMLElement => q('.gf-wind');
  it('stays out of sight until the machine reports a key to turn', () => {
    mount(fakeController());
    expect(dial().hidden).toBe(true);
    ui?.setWind(0, 8, false); // the Windmill: it comes wound
    expect(dial().hidden).toBe(true);
  });
  it('says how far the key has been turned, one lit pip for each unit, and what to do next', () => {
    mount(fakeController());
    ui?.setWind(0, 8, true);
    expect(dial().hidden).toBe(false);
    expect(dial().textContent).toContain('Wound 0 of 8');
    expect(dial().textContent).toContain('Tap the key to wind it');
    expect(dial().querySelectorAll('.gf-wind-pip')).toHaveLength(8);
    ui?.setWind(3, 8, true);
    expect(dial().textContent).toContain('Wound 3 of 8');
    expect(dial().querySelectorAll('.gf-wind-pip.is-lit')).toHaveLength(3);
    expect(dial().textContent).toContain('press Run');
    ui?.setWind(8, 8, true);
    expect(dial().querySelectorAll('.gf-wind-pip.is-lit')).toHaveLength(8);
    expect(dial().textContent).toContain('Fully wound');
    expect(dial().classList.contains('is-full')).toBe(true);
  });
  it('waits out the diagnosis: its advice about the key comes once a part is out, or the key has been turned', () => {
    const ctrl = fakeController({ phase: 'diagnose' });
    mount(ctrl);
    ui?.setWind(0, 8, true);
    expect(dial().classList.contains('is-off')).toBe(true);
    ui?.setWind(1, 8, true);
    expect(dial().classList.contains('is-off')).toBe(false);
    ui?.setWind(0, 8, true);
    ctrl.set({ phase: 'fixing' });
    expect(dial().classList.contains('is-off')).toBe(false);
  });
  it('goes quiet when the race is over', () => {
    const ctrl = fakeController();
    mount(ctrl);
    ui?.setWind(2, 8, true);
    ctrl.set({ phase: 'finished', card: CARD });
    expect(dial().classList.contains('is-off')).toBe(true);
  });
});

describe('coach marks', () => {
  it('step the hint slip aside while they are up (it says the same), and give it back after', () => {
    localStorage.removeItem(COACH_KEY);
    mount(fakeController({ phase: 'diagnose' }));
    const root = q<HTMLElement>('.gf-root');
    expect(root.classList.contains('is-coaching')).toBe(true);
    q<HTMLButtonElement>('.gf-coach-actions .gf-link').click(); // Skip
    expect(root.classList.contains('is-coaching')).toBe(false);
  });
  it('walk three steps once, then never again', () => {
    localStorage.removeItem(COACH_KEY);
    mount(fakeController({ phase: 'diagnose' })); // the marks begin with the diagnosis; a player already fixing has done the first
    const coach = q<HTMLElement>('.gf-coach');
    expect(coach.hidden).toBe(false);
    const next = (): HTMLButtonElement => q('.gf-coach-actions button:last-child');
    expect(coach.textContent).toContain('Step 1 of 3');
    next().click();
    expect(coach.textContent).toContain('Step 2 of 3');
    next().click();
    expect(coach.textContent).toContain('Step 3 of 3');
    expect(next().textContent).toBe('Got it');
    next().click();
    expect(coach.hidden).toBe(true);
    expect(localStorage.getItem(COACH_KEY)).toBe('1');
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(fakeController());
    expect(q<HTMLElement>('.gf-coach').hidden).toBe(true);
  });
  it('can be skipped, and that counts as seen', () => {
    localStorage.removeItem(COACH_KEY);
    mount(fakeController());
    q<HTMLButtonElement>('.gf-coach-actions button:first-child').click();
    expect(q<HTMLElement>('.gf-coach').hidden).toBe(true);
    expect(localStorage.getItem(COACH_KEY)).toBe('1');
  });
  it('go as the player does what each asks: the lens, a Run, the time sent', () => {
    localStorage.removeItem(COACH_KEY);
    const ctrl = fakeController({ phase: 'diagnose' });
    mount(ctrl);
    const coach = q<HTMLElement>('.gf-coach');
    expect(coach.textContent).toContain('Step 1 of 3');
    ctrl.set({ xray: true });
    expect(coach.textContent).toContain('Step 2 of 3');
    ctrl.set({ phase: 'running' });
    expect(coach.textContent).toContain('Step 3 of 3');
    ctrl.set({ phase: 'finished', card: CARD });
    expect(coach.hidden).toBe(true);
    expect(localStorage.getItem(COACH_KEY)).toBe('1');
  });
  it('skip the lens mark for a player who went straight to the parts, and never show the Run mark after a run', () => {
    localStorage.removeItem(COACH_KEY);
    const ctrl = fakeController({ phase: 'diagnose' });
    mount(ctrl);
    const coach = q<HTMLElement>('.gf-coach');
    ctrl.set({ phase: 'fixing' }); // a part was pulled
    expect(coach.textContent).toContain('Step 2 of 3');
    expect(coach.textContent).toContain('Tap a part in the tray');
    ctrl.set({ phase: 'runsTrue', status: 'runs', canFinish: true }); // wound and run in one go
    expect(coach.textContent).toContain('Step 3 of 3');
    expect(coach.textContent).not.toContain('The lens shows');
  });
  it('wait until the letter has been read', () => {
    localStorage.removeItem(COACH_KEY);
    mount(fakeController({ phase: 'letter' }), makeInit(), false);
    expect(q<HTMLElement>('.gf-coach').hidden).toBe(true);
    q<HTMLButtonElement>('.gf-letter .gf-primary').click();
    expect(q<HTMLElement>('.gf-coach').hidden).toBe(false);
  });
});

describe('mount handle', () => {
  it('removes the panels and stops the clock on dispose', () => {
    const before = vi.getTimerCount();
    mount(fakeController());
    expect(vi.getTimerCount()).toBeGreaterThan(before);
    ui?.dispose();
    expect(root.querySelector('.gf-root')).toBeNull();
    expect(vi.getTimerCount()).toBe(before);
    ui = undefined;
  });
});
