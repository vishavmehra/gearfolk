// @vitest-environment jsdom
// The townsfolk's tip (P1.9) in the DOM: the folded note, its two triggers, unfold and fold, "Hide tips", the quiet line on the score card, and the rule that
// nothing of it reaches the inline splash. The panels are mounted whole, over the fake controller and a stubbed fetch. Layout is not measured here (jsdom has
// none): the Playwright spec measures the tap targets and takes the pictures.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COACH_KEY } from '../../src/client/ui/coach';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { TIP_AFTER_MS, TIP_COPY, tipsHiddenKey } from '../../src/client/ui/townsfolk';
import { CARD, fakeController, makeInit, PRACTICE_CARD, type FakeController } from './fixtures';

const TIP = { text: 'Look at the spring before the gears.', author: 'cogwright_mira' };

let ui: RaceUiHandle | undefined;
let root: HTMLElement;
let fetchMock: ReturnType<typeof vi.fn>;

const q = <T extends HTMLElement>(sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const note = (): HTMLElement => q('.gf-folk');
const shown = (): boolean => !note().hidden;
const open = (): boolean => note().classList.contains('is-open');
const tipCalls = (): unknown[][] => fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('/api/tip'));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
};

/** Mounts the panels over `ctrl`; `answer` is what `/api/tip` returns (a function may throw). */
function mount(ctrl: FakeController, answer: () => unknown = () => ({ tip: TIP }), init = makeInit()): void {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (!String(input).startsWith('/api/tip')) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(answer()), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  ui = mountRaceUi(root, ctrl, init);
  const begin = root.querySelector<HTMLButtonElement>('.gf-letter .gf-primary');
  if (begin && !begin.closest<HTMLElement>('.gf-overlay')?.hidden) begin.click();
}
const benchCtrl = (): FakeController => fakeController({ phase: 'diagnose' });

beforeEach(() => {
  vi.useFakeTimers();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  localStorage.clear();
  store.clear();
  localStorage.setItem(COACH_KEY, '1');
  document.body.replaceChildren();
  root = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the words', () => {
  it('are the ones the design gives', () => {
    expect(TIP_COPY.title).toBe('A tip from the townsfolk');
    expect(TIP_COPY.hide).toBe('Hide tips');
    expect(TIP_COPY.neighbour).toBe('Help a neighbour: comment on this post with Tip: >!your hint!<  The top-voted tip from a finisher appears on the bench.');
    expect(TIP_AFTER_MS).toBe(60_000);
  });
});

describe('when the note comes', () => {
  it('slides in after a minute on the bench, folded, and not before', async () => {
    mount(benchCtrl());
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS - 1);
    expect(shown()).toBe(false);
    expect(tipCalls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(tipCalls()).toHaveLength(1);
    expect(String(tipCalls()[0]![0])).toBe('/api/tip?day=2026-12-07');
    expect(shown()).toBe(true);
    expect(open()).toBe(false);
    expect(q('.gf-folk-paper').getAttribute('aria-expanded')).toBe('false');
    expect(q('.gf-folk-title').textContent).toBe('A tip from the townsfolk');
    expect(q('.gf-folk-hide').textContent).toBe('Hide tips');
  });

  it('does not count the minute before the player is working on the bench', async () => {
    const ctrl = fakeController({ phase: 'letter' });
    mount(ctrl);
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS * 2);
    expect(tipCalls()).toHaveLength(0);
    ctrl.set({ phase: 'diagnose' });
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS - 1);
    expect(tipCalls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(shown()).toBe(true);
  });

  it('comes right after a wrong Run, with no wait', async () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl);
    ctrl.set({ phase: 'running' });
    ctrl.set({ phase: 'fixing', status: 'runs_wrong', canFinish: false });
    await settle();
    expect(tipCalls()).toHaveLength(1);
    expect(shown()).toBe(true);
  });

  it('also after a Run that jams', async () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl);
    ctrl.set({ phase: 'running' });
    ctrl.set({ phase: 'fixing', status: 'jams' });
    await settle();
    expect(shown()).toBe(true);
  });

  it('does not come for a Run that comes out true', async () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl);
    ctrl.set({ phase: 'running' });
    ctrl.set({ phase: 'runsTrue', status: 'runs', canFinish: true });
    await settle();
    expect(tipCalls()).toHaveLength(0);
    expect(shown()).toBe(false);
  });

  it('asks the server again for a second wrong Run only after a short gap, and never once it has a tip', async () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl, () => ({ tip: null }));
    const wrong = (): void => {
      ctrl.set({ phase: 'running' });
      ctrl.set({ phase: 'fixing', status: 'runs_wrong' });
    };
    wrong();
    await settle();
    wrong();
    await settle();
    expect(tipCalls()).toHaveLength(1); // too soon
    await vi.advanceTimersByTimeAsync(15_000);
    wrong();
    await settle();
    expect(tipCalls()).toHaveLength(2);
    expect(shown()).toBe(false);
  });
});

describe('no tip, no note', () => {
  it.each([
    ['an empty answer', () => ({ tip: null })],
    ['an answer of the wrong shape', () => ({ tip: { text: 7 } })],
    ['a failing server', () => {
      throw new Error('down');
    }],
  ])('shows nothing for %s', async (_name, answer) => {
    mount(benchCtrl(), answer);
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
    expect(tipCalls()).toHaveLength(1);
    expect(shown()).toBe(false);
  });

  it('shows nothing for a server error status', async () => {
    fetchMock = vi.fn(async () => new Response('{"error":"nope"}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    ui = mountRaceUi(root, benchCtrl(), makeInit());
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
    expect(shown()).toBe(false);
  });
});

describe('the note itself', () => {
  beforeEach(async () => {
    mount(benchCtrl());
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
  });

  it('unfolds on a tap to the hint and its author, and folds on the next tap', () => {
    q('.gf-folk-paper').click();
    expect(open()).toBe(true);
    expect(q('.gf-folk-paper').getAttribute('aria-expanded')).toBe('true');
    expect(q('.gf-folk-text').textContent).toBe(TIP.text);
    expect(q('.gf-folk-by').textContent).toBe('- u/cogwright_mira');
    q('.gf-folk-paper').click();
    expect(open()).toBe(false);
    expect(q('.gf-folk-paper').getAttribute('aria-expanded')).toBe('false');
  });

  it('has no link and no input, and Hide tips is the only other control', () => {
    q('.gf-folk-paper').click();
    expect(note().querySelectorAll('a, input, textarea, select, [contenteditable]')).toHaveLength(0);
    expect([...note().querySelectorAll('button')].map((b) => b.className)).toEqual(['gf-folk-paper', 'gf-folk-hide']);
  });

  it('puts away for the rest of the day on Hide tips, and stays away on a reload and on the next visit to the day', async () => {
    q('.gf-folk-hide').click();
    expect(shown()).toBe(false);
    expect(localStorage.getItem(tipsHiddenKey('2026-12-07'))).toBe('1');
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(benchCtrl());
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS * 2);
    await settle();
    expect(tipCalls()).toHaveLength(0); // it does not even ask
    expect(shown()).toBe(false);
  });

  it('comes back on another day', async () => {
    q('.gf-folk-hide').click();
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(benchCtrl(), () => ({ tip: TIP }), makeInit({ day: '2026-12-08' }));
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
    expect(String(tipCalls()[0]![0])).toBe('/api/tip?day=2026-12-08');
    expect(shown()).toBe(true);
  });
});

describe('what a tip may carry', () => {
  it('is text only: markup in a hint stays words, and the author is never a link', async () => {
    const evil = { text: '<img src=x onerror=alert(1)> <a href="https://example.org">go</a>', author: 'cog<script>' };
    mount(benchCtrl(), () => ({ tip: evil }));
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
    q('.gf-folk-paper').click();
    expect(q('.gf-folk-text').textContent).toBe(evil.text);
    expect(q('.gf-folk-by').textContent).toBe('- u/cog<script>');
    expect(note().querySelectorAll('img, a, script')).toHaveLength(0);
  });
});

describe('where it shows', () => {
  it('goes when the run is finished, and when another player\'s build is on the bench', async () => {
    const ctrl = benchCtrl();
    mount(ctrl);
    await vi.advanceTimersByTimeAsync(TIP_AFTER_MS);
    await settle();
    expect(shown()).toBe(true);
    ctrl.set({ phase: 'finished', card: CARD });
    expect(shown()).toBe(false);
    ctrl.set({ phase: 'fixing', viewing: true });
    expect(shown()).toBe(false);
    ctrl.set({ viewing: false });
    expect(shown()).toBe(true);
  });

  it('never reaches the inline splash or the Gazette: none of their files imports the note, the panels or the endpoint', () => {
    for (const dir of ['src/client/splash', 'src/client/gazette']) {
      for (const file of readdirSync(dir)) {
        const text = readFileSync(`${dir}/${file}`, 'utf8');
        expect(text, `${dir}/${file}`).not.toMatch(/ui\/(townsfolk|race-ui|sheet)|\/api\/tip|gf-folk/);
      }
    }
    expect(readFileSync('src/client/splash.html', 'utf8')).not.toMatch(/townsfolk|gf-folk/);
  });
});

describe('the quiet line on the score card', () => {
  const line = (): HTMLElement => q('.gf-neighbour');

  it('says how to leave a tip, after a ranked finish', () => {
    mount(fakeController({ phase: 'finished', card: CARD }, { card: CARD }));
    expect(line().hidden).toBe(false);
    expect(line().textContent).toBe(TIP_COPY.neighbour);
    expect(line().querySelectorAll('a, button, input, textarea, select')).toHaveLength(0); // words only: no button, no input, no link
    expect(line().querySelector('strong')?.textContent).toBe('Tip: >!your hint!<');
  });

  it('is left out of a practice card, which is not a finisher', () => {
    mount(fakeController({ phase: 'finished', card: PRACTICE_CARD }, { card: PRACTICE_CARD }));
    expect(line().hidden).toBe(true);
  });
});
