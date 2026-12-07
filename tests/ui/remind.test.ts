// @vitest-environment jsdom
// The reminder toggle on the score card: its words, its one request, and the ways it hides.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemindResponse, UserState } from '../../src/shared/api';
import { COACH_KEY } from '../../src/client/ui/coach';
import { createRemind } from '../../src/client/ui/remind';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import { store } from '../../src/client/ui/storage';
import { fakeController, makeInit } from './fixtures';
import { RICH_CARD } from './p1-fixtures';

const ME: UserState = { name: 'gearhand', rankedDone: true, streak: 3, best: 702, flairOn: false };
let fetchMock: ReturnType<typeof vi.fn>;

const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const serve = (answer: () => Response | Promise<Response>): void => {
  fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal('fetch', fetchMock);
};
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const toggle = (el: HTMLElement): HTMLButtonElement => el.querySelector<HTMLButtonElement>('button')!;

beforeEach(() => serve(() => reply({ available: true, on: true } satisfies RemindResponse)));
afterEach(() => vi.unstubAllGlobals());

describe('on the score card', () => {
  let ui: RaceUiHandle | undefined;
  afterEach(() => ui?.dispose());

  const mount = (init = makeInit()): HTMLElement => {
    vi.useFakeTimers();
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    localStorage.clear();
    store.clear();
    localStorage.setItem(COACH_KEY, '1');
    document.body.replaceChildren();
    const root = document.body.appendChild(document.createElement('div'));
    ui = mountRaceUi(root, fakeController({ phase: 'finished', card: RICH_CARD }, { card: RICH_CARD }), init);
    return root;
  };

  it('sits in the score pane after a finish, between the guild nudge and Practice again', () => {
    const pane = mount().querySelector('.gf-sheet .gf-pane')!;
    const kids = [...pane.children];
    const at = kids.findIndex((c) => c.classList.contains('gf-remind-block'));
    expect(at).toBeGreaterThan(0);
    expect(kids[at + 1]?.textContent).toBe('Practice again');
    vi.useRealTimers();
  });

  it('is not offered to a logged-out viewer, or when Reddit has refused', () => {
    expect(mount(makeInit({ loggedIn: false })).querySelector<HTMLElement>('.gf-remind-block')?.hidden).toBe(true);
    ui?.dispose();
    const init = makeInit();
    expect(mount({ ...init, user: { ...init.user!, remindUnavailable: true } }).querySelector<HTMLElement>('.gf-remind-block')?.hidden).toBe(true);
    vi.useRealTimers();
  });
});

describe('the reminder toggle', () => {
  it('offers "Remind me when tomorrow\'s race is up", unpressed, as a walnut-outlined button', () => {
    const el = createRemind(ME);
    expect(el.hidden).toBe(false);
    expect(toggle(el).textContent).toBe("Remind me when tomorrow's race is up");
    expect(toggle(el).getAttribute('aria-pressed')).toBe('false');
    expect(toggle(el).className).toBe('gf-remind'); // not `.gf-ghost`: Practice again stays the first ghost button
    expect(el.querySelector('input, textarea, [contenteditable], a[href]')).toBeNull(); // no text to type, no link
  });

  it('asks the server once and then reads "Reminders on (tap to stop)"; a second tap turns it off', async () => {
    const el = createRemind(ME);
    toggle(el).click();
    toggle(el).click(); // a tap while the first is in flight does nothing
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/remind');
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ on: true });
    expect(toggle(el).textContent).toBe('Reminders on (tap to stop)');
    expect(toggle(el).getAttribute('aria-pressed')).toBe('true');
    serve(() => reply({ available: true, on: false }));
    toggle(el).click();
    await settle();
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ on: false });
    expect(toggle(el).textContent).toBe("Remind me when tomorrow's race is up");
  });

  it('starts on for a player who already opted in', () => {
    const el = createRemind({ ...ME, remind: true });
    expect(toggle(el).textContent).toBe('Reminders on (tap to stop)');
  });

  it('is hidden when logged out, and when the server already says Reddit refused', () => {
    expect(createRemind(null).hidden).toBe(true);
    expect(createRemind({ ...ME, remindUnavailable: true }).hidden).toBe(true);
  });

  it('disappears when the answer to a tap is { available: false }', async () => {
    serve(() => reply({ available: false } satisfies RemindResponse));
    const el = createRemind(ME);
    toggle(el).click();
    await settle();
    expect(el.hidden).toBe(true);
  });

  it('says so gently when the request fails, and stays as it was', async () => {
    serve(() => reply({ error: 'server error' }, 500));
    const el = createRemind(ME);
    toggle(el).click();
    await settle();
    expect(el.hidden).toBe(false);
    expect(toggle(el).getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('.gf-note')?.textContent).toBe('Could not change the reminder. Try again.');
    expect(toggle(el).getAttribute('aria-disabled')).toBeNull(); // free to try again
    serve(() => Promise.reject(new TypeError('offline')));
    toggle(el).click();
    await settle();
    expect(el.querySelector('.gf-note')?.textContent).toMatch(/No connection/);
  });
});
