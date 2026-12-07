// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Show } from '../../src/shared/show';
import { SHOW_MS } from '../../src/shared/show';
import { playShow } from '../../src/client/show/stage';
import type { PlayOptions, ShowHandle } from '../../src/client/show/stage';

// The overlay's DOM and its timeline, in jsdom with a fake clock. What it looks like is checked in a real browser (tests/e2e/show.e2e.ts).

const START = 1_800_000_015_000;
const TOP = ['brassfox', 'lampwick', 'tickwalnut', 'cogsworth', 'springy', 'oilcan', 'pendulum', 'escapement'].map((name, i) => ({
  name,
  ...(i === 0 ? { snoovatarUrl: 'https://i.example/brassfox.png' } : {}),
}));
const SHOW: Show = { season: 2, town: 'Tockton', startAt: START, top: TOP };

let serverNow = START;
let closes: ('skip' | 'end')[] = [];
let handle: ShowHandle | null = null;
const play = (over: Partial<PlayOptions> = {}, show: Show = SHOW): ShowHandle => {
  handle = playShow(show, { host: document.body, clock: () => serverNow, onClose: (why) => closes.push(why), ...over });
  return handle;
};
const root = (): HTMLElement => document.querySelector<HTMLElement>('.show')!;
const phase = (): string | undefined => root().dataset.phase;
/** Moves the server clock and the timers together. */
const advance = (ms: number): void => {
  serverNow += ms;
  vi.advanceTimersByTime(ms);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  serverNow = START;
  closes = [];
  document.body.innerHTML = '';
});
afterEach(() => {
  handle?.close();
  vi.runAllTimers();
  handle = null;
  vi.useRealTimers();
});

describe('the overlay', () => {
  it('is a theatre: curtains, pelmet and rail, a plaque, footlights, eight seats and a skip button', () => {
    play();
    const el = root();
    expect(el.getAttribute('role')).toBe('dialog');
    expect(el.getAttribute('aria-label')).toContain('Opening night, Tockton, season 2');
    expect(el.querySelectorAll('.show-cloth')).toHaveLength(2);
    expect(el.querySelectorAll('.show-cloth > i').length).toBeGreaterThanOrEqual(16);
    expect(el.querySelector('.show-pelmet')).not.toBeNull();
    expect(el.querySelector('.show-rail')).not.toBeNull();
    expect(el.querySelectorAll('.show-foot i')).toHaveLength(9);
    expect(el.querySelectorAll('.show-seat')).toHaveLength(8);
    expect(el.querySelector('.show-skip')?.textContent).toBe('Skip');
  });

  it('hangs the plaque "Opening Night - Tockton - Season 2" and keeps the closing card "Season 3 begins tomorrow"', () => {
    play();
    expect(root().querySelector('.show-kicker')?.textContent).toBe('Opening Night');
    expect(root().querySelector('.show-sub')?.textContent).toBe('Tockton · Season 2');
    expect(root().querySelector('.show-plaque')?.getAttribute('aria-label')).toBe('Opening night, Tockton, season 2');
    expect(root().querySelector('.show-card b')?.textContent).toBe('Season 3 begins tomorrow');
  });

  it('seats the top players in rank order, a snoovatar image over each monogram where there is one', () => {
    play();
    const seats = [...root().querySelectorAll('.show-seat')];
    expect(seats.map((s) => s.querySelector('.show-name')?.textContent)).toEqual(TOP.map((g) => g.name));
    expect(seats.map((s) => s.querySelector('.show-rank')?.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(seats.map((s) => s.querySelector('.gz-mono')?.textContent)).toEqual(['B', 'L', 'T', 'C', 'S', 'O', 'P', 'E']);
    expect(seats[0]!.querySelector('img.gz-snoo')?.getAttribute('src')).toBe('https://i.example/brassfox.png');
    expect(seats[1]!.querySelector('img')).toBeNull();
    expect(seats[0]!.classList.contains('is-first')).toBe(true);
    expect(seats.map((s) => (s as HTMLElement).style.getPropertyValue('--i'))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
  });

  it('falls back to the painted monogram when an avatar fails to load', () => {
    play();
    const img = root().querySelector<HTMLImageElement>('img.gz-snoo')!;
    img.dispatchEvent(new Event('error')); // a broken or blocked image: the capture-phase handler of the Gazette medallion code
    expect(root().querySelector('img.gz-snoo')).toBeNull();
    expect(root().querySelector('.show-seat .gz-mono')?.textContent).toBe('B');
  });

  it('treats names and addresses as untrusted: markup is text, a non-https address never becomes an image', () => {
    const hostile: Show = {
      ...SHOW,
      town: '<b>Tock</b>ton',
      top: [
        { name: '<img src=x onerror=alert(1)>', snoovatarUrl: 'javascript:alert(1)' },
        { name: '"><script>alert(2)</script>', snoovatarUrl: 'http://insecure.example/a.png' },
        { name: 'ok', snoovatarUrl: 'https://i.example/a.png" onerror="alert(3)' },
      ],
    };
    play({}, hostile);
    expect(root().querySelector('script')).toBeNull();
    expect(root().querySelectorAll('img')).toHaveLength(1); // the third address is a valid https URL once normalised (its quote is escaped, not parsed)
    expect(root().querySelector('img')?.hasAttribute('onerror')).toBe(false);
    expect(root().querySelector('.show-name')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(root().querySelector('.show-sub')?.textContent).toBe('<b>Tock</b>ton · Season 2');
    expect(root().querySelector('b')?.parentElement?.className).toBe('show-card'); // the only <b> is the card's own
  });

  it('copes with an empty stalls: a line instead of seats', () => {
    play({}, { ...SHOW, top: [] });
    expect(root().querySelectorAll('.show-seat')).toHaveLength(0);
    expect(root().querySelector('.show-empty')?.textContent).toContain('stalls are open');
  });

  it('has no external links, no form field and no scroll container', () => {
    play();
    expect(root().querySelector('a, input, textarea, select')).toBeNull();
    expect(root().innerHTML).not.toMatch(/https?:\/\/(?!i\.example)/); // the only address is the avatar's
  });

  it('lights the spot where the host names a window, else leaves the page lit', () => {
    const rect = { left: 12, top: 40, width: 300, height: 140 } as DOMRect;
    play({ spot: () => rect });
    expect(root().querySelector<HTMLElement>('.show-spot')!.hidden).toBe(false);
    expect(root().querySelector<HTMLElement>('.show-spot')!.style.width).toBe('300px');
    handle!.close();
    vi.runAllTimers();
    document.body.innerHTML = '';
    play();
    expect(root().querySelector<HTMLElement>('.show-spot')!.hidden).toBe(true);
  });
});

describe('the timeline', () => {
  it('goes through the scenes on the server clock and takes itself away at the end', () => {
    play();
    const seen = [phase()];
    for (const step of [3_999, 1, 10_999, 1, 8_999, 1, 7_999, 1, 2_999, 1, 4_999]) {
      advance(step);
      if (seen.at(-1) !== phase()) seen.push(phase());
    }
    expect(seen).toEqual(['curtain', 'house', 'rise', 'bows', 'fall', 'card']);
    expect(phase()).toBe('card');
    expect(closes).toEqual([]);
    advance(1);
    expect(closes).toEqual(['end']);
    advance(400);
    expect(document.querySelector('.show')).toBeNull();
  });

  it('keeps time by the server clock, not by how long the timers ran: a page whose timers were throttled catches up', () => {
    play();
    serverNow += 20_000; // the tab slept
    vi.advanceTimersByTime(4_000); // the pending step fires once
    expect(phase()).toBe('rise');
  });

  it('joins mid-show in the scene on stage, with nothing sliding in from the start', () => {
    serverNow = START + 26_000; // into the bows
    play();
    expect(phase()).toBe('bows');
    expect(root().classList.contains('is-snap')).toBe(true);
    advance(100);
    expect(root().classList.contains('is-snap')).toBe(false);
  });

  it('does not play a show that is already over', () => {
    serverNow = START + SHOW_MS + 5;
    play();
    expect(closes).toEqual(['end']);
  });

  it('sounds the fanfare once, as the curtain rises, and only if the page gave one', () => {
    const fanfare = vi.fn();
    play({ fanfare });
    advance(14_900);
    expect(fanfare).not.toHaveBeenCalled();
    advance(120); // the scene change is read within a frame of the clock
    expect(fanfare).toHaveBeenCalledTimes(1);
    advance(SHOW_MS);
    expect(fanfare).toHaveBeenCalledTimes(1);
  });

  it('makes no sound for a page with no fanfare (the inline splash), and none for a player who joins after the curtain is up', () => {
    play();
    advance(SHOW_MS);
    handle = null;
    const late = vi.fn();
    serverNow = START + 20_000;
    document.body.innerHTML = '';
    play({ fanfare: late });
    advance(1_000);
    expect(late).not.toHaveBeenCalled();
  });
});

describe('skipping', () => {
  it('a tap anywhere ends it at once, and the overlay stops catching taps while it fades', () => {
    play();
    advance(5_000);
    root().querySelector<HTMLElement>('.show-stage')!.click();
    expect(closes).toEqual(['skip']);
    expect(root().classList.contains('is-closing')).toBe(true);
    advance(400);
    expect(document.querySelector('.show')).toBeNull();
    advance(SHOW_MS);
    expect(closes).toEqual(['skip']); // the timeline is dead: no second close
  });

  it('the Skip button, Escape and the handle each end it; twice is the same as once', () => {
    play();
    root().querySelector<HTMLButtonElement>('.show-skip')!.click();
    expect(closes).toEqual(['skip']);
    document.body.innerHTML = '';
    play();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closes).toEqual(['skip', 'skip']);
    document.body.innerHTML = '';
    const h = play();
    h.close();
    h.close();
    expect(closes).toEqual(['skip', 'skip', 'skip']);
  });

  it('does not leave the tap for the page underneath: it stops the click from bubbling', () => {
    const under = vi.fn();
    document.body.addEventListener('click', under);
    play();
    root().click();
    expect(under).not.toHaveBeenCalled();
    document.body.removeEventListener('click', under);
  });

  it('is a button the thumb can hit: reachable by keyboard and labelled', () => {
    play();
    const skip = root().querySelector<HTMLButtonElement>('.show-skip')!;
    expect(skip.tagName).toBe('BUTTON');
    expect(skip.getAttribute('aria-label')).toBe('Skip opening night');
    expect(document.activeElement).toBe(skip);
  });
});
