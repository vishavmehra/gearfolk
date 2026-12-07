// @vitest-environment jsdom
// The P1 and P2 panes mounted in a DOM with the fake controller and a stubbed API: the score card's new lines, the tiles, guilds, season, ribbons,
// Saboteur desk and the mode bar (ghost run, town, another build, flourishes). Layout is not measured here (jsdom has none): tests/ui/shots.ts
// measures the tap targets in a real browser.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COACH_KEY } from '../../src/client/ui/coach';
import { DECOR_WITH_PROPS, modeOf } from '../../src/client/ui/modebar';
import { partChoices } from '../../src/client/ui/saboteur';
import { store } from '../../src/client/ui/storage';
import { tileIds, type TileFacts } from '../../src/client/ui/tiles';
import { mountRaceUi, type RaceUiHandle } from '../../src/client/ui/race-ui';
import type { Session } from '../../src/client/ui/pane';
import { CARD, fakeController, makeInit, PRACTICE_CARD, state, type FakeController } from './fixtures';
import { CLOSED_CARD, DUEL_STATE, GUILD_STATE, REPLAY, RIBBONS, RICH_CARD, SABOTEUR, STATS, serveApi } from './p1-fixtures';

let ui: RaceUiHandle | undefined;
let root: HTMLElement;
let fetchMock: ReturnType<typeof vi.fn>;

const q = <T extends HTMLElement>(sel: string, within: ParentNode = root): T => {
  const el = within.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const all = <T extends HTMLElement>(sel: string, within: ParentNode = root): T[] => [...within.querySelectorAll<T>(sel)];
const byText = <T extends HTMLElement>(sel: string, text: string | RegExp, within: ParentNode = root): T => {
  const hit = all<T>(sel, within).find((el) => (typeof text === 'string' ? (el.textContent ?? '').includes(text) : text.test(el.textContent ?? '')));
  if (!hit) throw new Error(`missing ${sel} with ${String(text)}`);
  return hit;
};
const sheetOpen = (): boolean => q<HTMLElement>('.gf-sheet').closest<HTMLElement>('.gf-overlay')?.hidden === false;
const barOpen = (): boolean => !q<HTMLElement>('.gf-modebar').hidden;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
};
const callsTo = (path: string): unknown[][] => fetchMock.mock.calls.filter((c) => String(c[0]).split('?')[0] === path);
const bodyOf = (call: unknown[] | undefined): unknown => JSON.parse(String((call?.[1] as RequestInit | undefined)?.body ?? 'null'));

function mount(ctrl: FakeController, init = makeInit(), over: Parameters<typeof serveApi>[0] = {}): void {
  fetchMock = vi.fn(serveApi(over));
  vi.stubGlobal('fetch', fetchMock);
  ui = mountRaceUi(root, ctrl, init);
  const letter = q<HTMLElement>('.gf-letter').closest<HTMLElement>('.gf-overlay');
  if (letter && !letter.hidden) q<HTMLButtonElement>('.gf-letter .gf-primary').click();
}
const finished = (card = RICH_CARD, opts: { p1?: boolean } = {}): FakeController => fakeController({ phase: 'finished', card }, { card, ...opts });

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

// ---- pure helpers that live next to the DOM ------------------------------------------------------------------------------------------------

describe('which tiles show', () => {
  const facts = (over: Partial<TileFacts> = {}): TileFacts => ({ finished: true, loggedIn: true, friday: false, canReplay: true, canTown: true, ...over });
  it('offers the top run, the town and the ribbons after a finish', () => {
    expect(tileIds(facts())).toEqual(['replay', 'town', 'ribbons']);
  });
  it('adds the Saboteur desk on a Friday, even before the viewer has finished', () => {
    expect(tileIds(facts({ friday: true }))).toEqual(['replay', 'town', 'ribbons', 'saboteur']);
    expect(tileIds(facts({ friday: true, finished: false }))).toEqual(['saboteur']);
  });
  it('leaves the answers locked until the viewer has finished', () => {
    expect(tileIds(facts({ finished: false }))).toEqual([]);
  });
  it('leaves out what a logged-out viewer or this controller cannot do', () => {
    expect(tileIds(facts({ loggedIn: false, friday: true }))).toEqual(['replay', 'town']);
    expect(tileIds(facts({ canReplay: false, canTown: false }))).toEqual(['ribbons']);
  });
});

describe('which mode the mode bar is in', () => {
  const session = (over: Partial<Session> = {}): Session => ({ decorOpen: false, ...over });
  it('is quiet by default', () => {
    expect(modeOf(state(), session())).toBeNull();
  });
  it('shows another build over everything, then the ghost run, then the town, then the flourish tray', () => {
    const s = state({ viewing: true, replayState: { playing: true, done: false, t: 0, durationMs: 1 }, townPhase: 'open' });
    expect(modeOf(s, session({ decorOpen: true }))).toBe('view');
    expect(modeOf({ ...s, viewing: false }, session({ decorOpen: true }))).toBe('replay');
    expect(modeOf({ ...s, viewing: false, replayState: undefined }, session({ decorOpen: true }))).toBe('town');
    expect(modeOf({ ...s, viewing: false, replayState: undefined, townPhase: 'closed' }, session({ decorOpen: true }))).toBe('decor');
  });
  it('keeps a finished replay on screen until the player taps back, and honours a mode the player left', () => {
    const done = state({ replayState: { playing: false, done: true, t: 5, durationMs: 5 } });
    expect(modeOf(done, session())).toBe('replay');
    expect(modeOf(done, session(), new Set(['replay']))).toBeNull();
    expect(modeOf(state({ replayState: { playing: false, done: false, t: 0, durationMs: 5 } }), session())).toBeNull();
  });
  it('opens the flourish tray only while a run is on the bench', () => {
    expect(modeOf(state({ phase: 'runsTrue' }), session({ decorOpen: true }))).toBe('decor');
    expect(modeOf(state({ phase: 'finished' }), session({ decorOpen: true }))).toBeNull();
    expect(modeOf(state({ phase: 'loading' }), session({ decorOpen: true }))).toBeNull();
  });
});

describe('Saboteur part choices', () => {
  it('tells apart two parts that read the same by their material', () => {
    const out = partChoices(['gear_spur_20_m1_brass', 'gear_spur_20_m1_walnut', 'gear_spur_28_m1_brass']);
    expect(out.map((c) => c.label)).toEqual(['20-tooth gear (brass)', '20-tooth gear (walnut)', '28-tooth gear']);
    expect(new Set(out.map((c) => c.label)).size).toBe(3);
  });
  it('keeps the ids as they came', () => {
    expect(partChoices(['spring_worn_brass', 'spring_standard_brass']).map((c) => c.id)).toEqual(['spring_worn_brass', 'spring_standard_brass']);
  });
});

describe('the flourish items', () => {
  it('are exactly the ids that have a prop in assets/decor.json', () => {
    const props = JSON.parse(readFileSync('src/client/public/assets/decor.json', 'utf8')) as Record<string, string>;
    expect([...DECOR_WITH_PROPS].sort()).toEqual(Object.keys(props).sort());
  });
});

// ---- the score card --------------------------------------------------------------------------------------------------------------------------

describe('score card with the P1 lines', () => {
  it('shows style, the fix class, the pending originality and the Rare Build stamp, and the table adds up', () => {
    mount(finished(RICH_CARD));
    expect(sheetOpen()).toBe(true);
    const rows = q('.gf-pane .gf-rows');
    expect(rows.textContent).toContain('Style');
    expect(rows.textContent).toContain('30 of 50');
    expect(q('.gf-row-sub').textContent).toMatch(/near fix/i);
    expect(q('.gf-total strong').textContent).toBe('772');
    const box = q<HTMLElement>('.gf-pending');
    expect(box.hidden).toBe(false);
    expect(box.textContent).toContain('Counted when the day closes');
    expect(box.textContent).toContain('Originality');
    expect(box.textContent).toContain('62 of 100');
    expect(q<HTMLElement>('.gf-stamp').hidden).toBe(false);
    expect(q('.gf-stamp').textContent).toBe('Rare Build');
  });
  it('moves originality and ribbons into the table once the day has closed, and keeps only the seal', () => {
    mount(finished(CLOSED_CARD));
    const rows = q('.gf-pane .gf-rows');
    expect(rows.textContent).toContain('Originality');
    expect(rows.textContent).toContain('Ribbons');
    expect(q('.gf-total strong').textContent).toBe('844');
    const box = q<HTMLElement>('.gf-pending');
    expect(box.classList.contains('gf-pending--stamp')).toBe(true);
    expect(box.textContent).not.toContain('Counted when the day closes');
    expect(q<HTMLElement>('.gf-stamp').hidden).toBe(false);
  });
  it('hints at flourishes on a ranked run that scored no style, and has no pending box', () => {
    mount(finished({ ...CARD, flourish: 0 }));
    expect(q('.gf-note--left').textContent).toMatch(/3 flourishes/);
    expect(q<HTMLElement>('.gf-pending').hidden).toBe(true);
  });
  it('gives a practice run no style hint', () => {
    mount(fakeController({ phase: 'finished', card: PRACTICE_CARD, ranked: false }, { card: PRACTICE_CARD }));
    expect(q<HTMLElement>('.gf-pane .gf-note--left').hidden).toBe(true);
  });
});

// ---- tiles and the mode bar ------------------------------------------------------------------------------------------------------------------

describe('workshop tiles', () => {
  const tileTitles = (): string[] => all('strong', all('.gf-sheet .gf-tiles')[0]).map((e) => e.textContent ?? ''); // the score pane's tiles
  it('offers the top run, the town and the ribbons after a finish, and no Saboteur on a Monday', () => {
    mount(finished());
    expect(tileTitles()).toEqual(['Watch the top run', 'See Tockton', 'Ribbons gallery']);
  });
  it('adds Saboteur Saturday on a Friday', () => {
    mount(finished(), makeInit({ day: '2026-12-11' }));
    expect(tileTitles()).toContain('Saboteur Saturday');
  });
  it('hides the tiles the controller cannot honour', () => {
    mount(finished(RICH_CARD, { p1: false }));
    expect(tileTitles()).toEqual(['Ribbons gallery']);
  });
  it('offers nothing to a logged-out viewer but the top run and the town', () => {
    mount(finished(PRACTICE_CARD), makeInit({ loggedIn: false }));
    expect(tileTitles()).toEqual(['Watch the top run', 'See Tockton']);
  });
});

describe('the ghost run', () => {
  async function watch(ctrl = finished()): Promise<FakeController> {
    mount(ctrl);
    byText<HTMLButtonElement>('.gf-tile', 'Watch the top run').click();
    await settle();
    return ctrl;
  }
  it('fetches the top run, plays it on the bench, puts the sheet away and shows the two times', async () => {
    const ctrl = await watch();
    expect(callsTo('/api/replay')).toHaveLength(1);
    expect(String(callsTo('/api/replay')[0]?.[0])).toContain('day=2026-12-07');
    expect(ctrl.calls).toContain(`replay:${REPLAY.actions.length}`);
    expect(sheetOpen()).toBe(false);
    expect(barOpen()).toBe(true);
    const bar = q('.gf-modebar');
    expect(bar.textContent).toContain('Ghost run');
    expect(bar.textContent).toContain('u/cogwright_mira');
    expect(bar.textContent).toContain('Top run 0:31');
    expect(bar.textContent).toContain('You 0:41');
    expect(bar.textContent).toContain('10 s slower');
  });
  it('stops on Stop and returns to the score card', async () => {
    const ctrl = await watch();
    byText<HTMLButtonElement>('.gf-modebar button', 'Stop').click();
    expect(ctrl.calls).toContain('stopReplay');
    expect(barOpen()).toBe(false);
    expect(sheetOpen()).toBe(true);
    expect(q('.gf-sheet').textContent).toContain('Repaired');
  });
  it('says Back to my score once the run is over', async () => {
    const ctrl = await watch();
    ctrl.set({ replayState: { playing: false, done: true, t: 31_400, durationMs: 31_400 } });
    expect(byText('.gf-modebar button', 'Back to my score')).toBeTruthy();
  });
  it('explains a locked or missing top run in words, and leaves the card open', async () => {
    mount(finished(), makeInit(), { 'GET /api/replay': () => ({ status: 403, body: { error: 'Locked.' } }) });
    byText<HTMLButtonElement>('.gf-tile', 'Watch the top run').click();
    await settle();
    expect(sheetOpen()).toBe(true);
    expect(q('.gf-tiles-wrap .gf-note--error').textContent).toMatch(/Finish the repair first/);
    byText<HTMLButtonElement>('.gf-tile', 'Watch the top run').click();
    await settle();
  });
  it('says so when nobody has a run to show', async () => {
    mount(finished(), makeInit(), { 'GET /api/replay': () => ({ body: { ...REPLAY, actions: [] } }) });
    byText<HTMLButtonElement>('.gf-tile', 'Watch the top run').click();
    await settle();
    expect(q('.gf-tiles-wrap .gf-note--error').textContent).toMatch(/no top run/i);
  });
});

describe('the town', () => {
  it('opens the town from the card and comes back to the card', async () => {
    const ctrl = finished();
    mount(ctrl);
    byText<HTMLButtonElement>('.gf-tile', 'See Tockton').click();
    await settle();
    expect(ctrl.calls).toContain('seeTown');
    expect(sheetOpen()).toBe(false);
    expect(q('.gf-modebar').textContent).toContain('Tockton, awake');
    byText<HTMLButtonElement>('.gf-modebar button', 'Back to my score').click();
    expect(ctrl.calls).toContain('leaveTown');
    expect(barOpen()).toBe(false);
    expect(sheetOpen()).toBe(true);
  });
  it('says plainly when the town would not open, with a way back', () => {
    const ctrl = finished();
    mount(ctrl);
    ctrl.set({ townPhase: 'failed' });
    expect(q('.gf-modebar').textContent).toContain('would not open');
    expect(q('.gf-modebar').textContent).toContain('Your score card is safe');
    expect(byText('.gf-modebar button', 'Back to my score')).toBeTruthy();
  });
});

describe('flourishes', () => {
  const plaque = (): HTMLButtonElement | undefined => all<HTMLButtonElement>('.gf-extras button')[0];
  const ready = (): FakeController => fakeController({ phase: 'runsTrue', status: 'runs', canFinish: true });
  it('are offered once the machine runs true, and not before', () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl);
    expect(plaque()?.closest<HTMLElement>('.gf-extras')?.hidden ?? true).toBe(true);
    ctrl.set({ phase: 'runsTrue', status: 'runs', canFinish: true });
    expect(q<HTMLElement>('.gf-extras').hidden).toBe(false);
    expect(plaque()?.textContent).toBe('Add a flourish');
  });
  it('stand in one row with the hint slip, so a phone can set the plaque beside the slip instead of under it', () => {
    mount(ready());
    const row = q('.gf-hintrow');
    expect([...row.children].map((c) => c.className.split(' ')[0])).toEqual(['gf-hint', 'gf-extras']);
  });
  it('are not offered by a controller that cannot place them', () => {
    mount(fakeController({ phase: 'runsTrue', status: 'runs', canFinish: true }, { p1: false }));
    expect(q<HTMLElement>('.gf-extras').hidden).toBe(true);
  });
  it('open a tray of the six props, arm one, show the placed ones and take one back', () => {
    const ctrl = ready();
    mount(ctrl);
    plaque()?.click();
    expect(barOpen()).toBe(true);
    const chips = all<HTMLButtonElement>('.gf-opts--decor .gf-opt');
    expect(chips.map((c) => c.dataset.id).sort()).toEqual([...DECOR_WITH_PROPS].sort());
    byText<HTMLButtonElement>('.gf-opts--decor .gf-opt', 'Little lamp').click();
    expect(ctrl.calls).toContain('armDecor:lamp');
    expect(q('.gf-modebar').textContent).toMatch(/tap a spot on the machine to set the little lamp/i);
    ctrl.set({ armedDecor: null, decor: { a1: 'lamp' } });
    const placed = all<HTMLButtonElement>('.gf-opts--placed .gf-opt');
    expect(placed.map((b) => b.textContent)).toEqual(['Little lamp ×']);
    expect(placed[0]?.getAttribute('aria-label')).toBe('Remove the little lamp');
    placed[0]?.click();
    expect(ctrl.calls).toContain('placeDecor:a1:null');
    expect(plaque()?.textContent).toBe('Add a flourish');
  });
  it('stop offering items once three are set, and close on Done', () => {
    const ctrl = ready();
    mount(ctrl);
    plaque()?.click();
    ctrl.set({ decor: { a1: 'lamp', a2: 'bell', a3: 'bow' } });
    expect(q('.gf-modebar').textContent).toContain('The machine is dressed');
    expect(all<HTMLButtonElement>('.gf-opts--decor .gf-opt').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(plaque()?.textContent).toBe('Flourishes (3)');
    byText<HTMLButtonElement>('.gf-modebar button', 'Done').click();
    expect(ctrl.calls).toContain('armDecor:null');
    expect(barOpen()).toBe(false);
  });
});

// ---- another player's build ------------------------------------------------------------------------------------------------------------------

describe('the ribbons gallery', () => {
  async function open(ctrl = finished(), init = makeInit(), over: Parameters<typeof serveApi>[0] = {}): Promise<FakeController> {
    mount(ctrl, init, over);
    byText<HTMLButtonElement>('.gf-tile', 'Ribbons gallery').click();
    await settle();
    return ctrl;
  }
  const card = (name: string): HTMLElement => byText('.gf-rcard', name);

  it('lists the other builds with their counts, how many ribbons are left, and a Back link to the card', async () => {
    await open();
    expect(callsTo('/api/ribbons')).toHaveLength(1);
    expect(all('.gf-rcard')).toHaveLength(RIBBONS.cards.length);
    expect(q('.gf-ribbons-left').textContent).toContain('2 of 3 ribbons left');
    expect(card('cogwright_mira').textContent).toContain('Spring: Standard mainspring');
    expect(q('.gf-sheet').textContent).toContain('Back');
    byText<HTMLButtonElement>('.gf-sheet button', 'Back').click();
    expect(q('.gf-sheet').textContent).toContain('Repaired');
  });
  it('never lets you give a ribbon to your own build', async () => {
    await open();
    const give = byText<HTMLButtonElement>('button', 'Give a ribbon', card('gearhand'));
    expect(give.getAttribute('aria-disabled')).toBe('true');
    expect(card('gearhand').textContent).toContain('your own build');
    give.click();
    await settle();
    expect(callsTo('/api/ribbon')).toHaveLength(0);
  });
  it('gives a ribbon, counts it, and takes it back', async () => {
    await open();
    byText<HTMLButtonElement>('button', 'Give a ribbon', card('the_long_spring')).click();
    await settle();
    expect(bodyOf(callsTo('/api/ribbon')[0])).toEqual({ day: '2026-12-07', id: 'c2', on: true });
    expect(byText('button', 'Ribbon given', card('the_long_spring'))).toBeTruthy();
    expect(card('the_long_spring').querySelector('.gf-rcard-count b')?.textContent).toBe('3');
    expect(q('.gf-ribbons-left').textContent).toContain('1 of 3 ribbons left');
    byText<HTMLButtonElement>('button', 'Ribbon given', card('the_long_spring')).click();
    await settle();
    expect(bodyOf(callsTo('/api/ribbon')[1])).toMatchObject({ id: 'c2', on: false });
    expect(q('.gf-ribbons-left').textContent).toContain('3 of 3 ribbons left');
  });
  it('stops giving at three, and says how to give another', async () => {
    await open(finished(), makeInit(), { 'GET /api/ribbons': () => ({ body: { ...RIBBONS, left: 0, cards: structuredClone(RIBBONS.cards) } }) });
    const give = byText<HTMLButtonElement>('button', 'Give a ribbon', card('the_long_spring'));
    expect(give.getAttribute('aria-disabled')).toBe('true');
    expect(card('the_long_spring').textContent).toContain('Take one back');
    expect(byText<HTMLButtonElement>('button', 'Ribbon given', card('cogwright_mira')).getAttribute('aria-disabled')).not.toBe('true'); // a given ribbon can always be taken back
  });
  it('freezes once the day has closed', async () => {
    await open(finished(), makeInit(), { 'GET /api/ribbons': () => ({ body: { ...RIBBONS, open: false, cards: structuredClone(RIBBONS.cards) } }) });
    expect(q('.gf-ribbons-left').textContent).toContain('ribbons are final');
    expect(all<HTMLButtonElement>('.gf-rcard-actions button').filter((b) => b.textContent !== 'View').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
  });
  it('is locked for a viewer who has not finished, without asking the server', async () => {
    mount(fakeController({ phase: 'fixing' }));
    ui?.open('ribbons');
    await settle();
    expect(callsTo('/api/ribbons')).toHaveLength(0);
    expect(q('.gf-ribbons-pane .gf-state--empty').textContent).toMatch(/Finish the repair first/);
  });
  it('is locked when the server says 403', async () => {
    await open(finished(), makeInit(), { 'GET /api/ribbons': () => ({ status: 403, body: { error: 'Finish first.' } }) });
    expect(q('.gf-ribbons-pane .gf-state--empty').textContent).toMatch(/Finish the repair first/);
    expect(all('.gf-rcard')).toHaveLength(0);
  });
  it('shows an error with Try again, and loads on the retry', async () => {
    let calls = 0;
    await open(finished(), makeInit(), {
      'GET /api/ribbons': () => (++calls === 1 ? { status: 500, body: { error: 'The gallery is closed for oiling.' } } : { body: structuredClone(RIBBONS) }),
    });
    expect(q('.gf-ribbons-pane .gf-state--error').textContent).toContain('closed for oiling');
    byText<HTMLButtonElement>('.gf-ribbons-pane .gf-state button', 'Try again').click();
    await settle();
    expect(all('.gf-rcard')).toHaveLength(RIBBONS.cards.length);
  });
  it('shows another build on the bench and comes back to the gallery', async () => {
    const ctrl = await open();
    byText<HTMLButtonElement>('button', 'View', card('cogwright_mira')).click();
    await settle();
    expect(ctrl.calls).toContain('viewBuild:SOCKET_spring');
    expect(sheetOpen()).toBe(false);
    expect(barOpen()).toBe(true);
    expect(q('.gf-modebar').textContent).toContain('u/cogwright_mira’s build');
    byText<HTMLButtonElement>('.gf-modebar button', 'Back to my build').click();
    expect(ctrl.calls).toContain('endView');
    expect(barOpen()).toBe(false);
    expect(sheetOpen()).toBe(true);
    expect(q('.gf-ribbons-pane').hidden).toBe(false);
  });
  it('has no View button when the controller cannot show builds', async () => {
    await open(finished(RICH_CARD, { p1: false }));
    expect(all<HTMLElement>('.gf-rcard-actions button').filter((b) => b.textContent === 'View').every((b) => b.hidden)).toBe(true);
  });
});

// ---- guilds ----------------------------------------------------------------------------------------------------------------------------------

describe('guild picker', () => {
  const pane = (): HTMLElement => q('.gf-guild-pane');
  it('offers the four guilds and a Later that is always there', async () => {
    mount(fakeController({ phase: 'fixing' }));
    ui?.open('guild');
    await settle();
    expect(all('.gf-guild-opt', pane())).toHaveLength(4);
    expect(all('.gf-guild-opt strong', pane()).map((e) => e.textContent)).toEqual(['Brass', 'Walnut', 'Teal', 'Lamplight']);
    const later = byText<HTMLButtonElement>('button', 'Later', pane());
    expect(later.getAttribute('aria-disabled')).not.toBe('true');
  });
  it('Later leaves no guild and does not block play, and the choice is remembered', async () => {
    const ctrl = fakeController({ phase: 'fixing' });
    mount(ctrl);
    ui?.open('guild');
    await settle();
    byText<HTMLButtonElement>('button', 'Later', pane()).click();
    expect(all('.gf-guild-opt', pane())).toHaveLength(0);
    expect(pane().textContent).toContain('Joining is optional');
    expect(callsTo('/api/guild').filter((c) => (c[1] as RequestInit).method === 'POST')).toHaveLength(0);
    expect(store.get('gearfolk:guild:later')).toBe('1');
    expect(ctrl.current().phase).toBe('fixing');
    byText<HTMLButtonElement>('button', 'Choose a guild', pane()).click();
    expect(all('.gf-guild-opt', pane())).toHaveLength(4);
  });
  it('joins a guild and shows the member view and the standings with it marked', async () => {
    mount(fakeController({ phase: 'fixing' }));
    ui?.open('guild');
    await settle();
    byText<HTMLButtonElement>('.gf-guild-opt', 'Teal', pane()).click();
    await settle();
    expect(bodyOf(callsTo('/api/guild').find((c) => (c[1] as RequestInit).method === 'POST'))).toEqual({ guild: 'teal' });
    expect(pane().textContent).toContain('You are in the Teal guild');
    expect(byText('li.is-you', 'Teal', pane()).textContent).toContain('yours');
  });
  it('asks twice before leaving, and Stay keeps you in', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit({ guild: 'brass' }));
    ui?.open('guild');
    await settle();
    byText<HTMLButtonElement>('button', 'Leave guild', pane()).click();
    expect(callsTo('/api/guild').filter((c) => (c[1] as RequestInit).method === 'POST')).toHaveLength(0);
    byText<HTMLButtonElement>('button', 'Stay', pane()).click();
    expect(pane().textContent).toContain('You are in the Brass guild');
    byText<HTMLButtonElement>('button', 'Leave guild', pane()).click();
    byText<HTMLButtonElement>('button', 'Leave for good?', pane()).click();
    await settle();
    expect(bodyOf(callsTo('/api/guild').find((c) => (c[1] as RequestInit).method === 'POST'))).toEqual({ guild: null });
    expect(all('.gf-guild-opt', pane()).length + all('button', pane()).filter((b) => b.textContent === 'Choose a guild').length).toBeGreaterThan(0);
  });
  it('lists all four guilds in the day’s table, the weekly Cup with its crown, and the leader', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit({ guild: 'teal', guilds: GUILD_STATE.standings }));
    ui?.open('guild');
    await settle();
    expect(all('.gf-board--guilds li', pane())).toHaveLength(4);
    expect(pane().textContent).toContain('Teal leads today');
    expect(all('.gf-board--cup li', pane())).toHaveLength(3);
    expect(pane().textContent).toContain('Week 50');
    expect(pane().querySelector('.gf-crown')?.getAttribute('aria-label')).toBe('Wears the crown this week');
  });
  it('shows the weekend duel as a labelled bar', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit({ day: '2026-12-12' }), { 'GET /api/guild': () => ({ body: DUEL_STATE }) });
    ui?.open('guild');
    await settle();
    expect(pane().textContent).toContain('Weekend Duel');
    expect(pane().textContent).toContain('Teal leads by 52');
    expect(q('.gf-duel', pane()).getAttribute('aria-label')).toBe('Teal 1640, Brass 1588. Teal leads by 52.');
  });
  it('has no duel on a weekday', async () => {
    mount(fakeController({ phase: 'fixing' }));
    ui?.open('guild');
    await settle();
    expect(pane().querySelector('.gf-duel')).toBeNull();
  });
  it('asks a logged-out viewer to log in but still shows the table', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit({ loggedIn: false }));
    ui?.open('guild');
    await settle();
    expect(pane().textContent).toContain('Log in to Reddit to join a guild');
    expect(all('.gf-guild-opt', pane())).toHaveLength(0);
    expect(all('.gf-board--guilds li', pane())).toHaveLength(4);
  });
  it('reports a failed join and lets the player try again', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit(), {
      'POST /api/guild': () => ({ status: 500, body: { error: 'The guild hall is shut.' } }),
    });
    ui?.open('guild');
    await settle();
    byText<HTMLButtonElement>('.gf-guild-opt', 'Walnut', pane()).click();
    await settle();
    expect(pane().textContent).toContain('The guild hall is shut.');
    expect(all('.gf-guild-opt', pane())).toHaveLength(4);
  });
  it('shows an error with Try again when the table cannot load at all', async () => {
    let calls = 0;
    mount(fakeController({ phase: 'fixing' }), makeInit(), {
      'GET /api/guild': () => (++calls === 1 ? { status: 500, body: { error: 'No guild ledger today.' } } : { body: GUILD_STATE }),
    });
    ui?.open('guild');
    await settle();
    expect(q('.gf-state--error', pane()).textContent).toContain('No guild ledger today.');
    byText<HTMLButtonElement>('.gf-state button', 'Try again', pane()).click();
    await settle();
    expect(pane().querySelector('.gf-state--error')).toBeNull();
  });
  it('puts a "join a guild?" nudge on the score card that Later puts away', async () => {
    mount(finished());
    const nudge = q<HTMLElement>('.gf-nudge');
    expect(nudge.hidden).toBe(false);
    byText<HTMLButtonElement>('button', 'Later', nudge).click();
    expect(nudge.hidden).toBe(true);
    expect(store.get('gearfolk:guild:later')).toBe('1');
  });
  it('has no nudge for a member, and Choose opens the picker', async () => {
    mount(finished(), makeInit({ guild: 'teal' }));
    expect(q<HTMLElement>('.gf-nudge').hidden).toBe(true);
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(finished());
    byText<HTMLButtonElement>('.gf-nudge button', 'Choose').click();
    await settle();
    expect(q('.gf-sheet').textContent).toContain('Choose a guild');
  });
});

// ---- the season ------------------------------------------------------------------------------------------------------------------------------

describe('season panel', () => {
  const pane = (): HTMLElement => q('.gf-stats-pane');
  it('shows a loading state, then four plates, the 14-day calendar and the table', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit(), { 'GET /api/stats': () => ({ body: STATS }) });
    ui?.open('stats');
    expect(q('.gf-state--loading', pane()).hidden).toBe(false);
    await settle();
    expect(q<HTMLElement>('.gf-state', pane()).hidden).toBe(true);
    expect(all('.gf-stat', pane())).toHaveLength(4);
    expect(pane().textContent).toContain('Best streak');
    expect(all('.gf-day', pane())).toHaveLength(14);
    expect(all('.gf-day.is-raced', pane())).toHaveLength(STATS.last14.filter(Boolean).length);
    expect(all('.gf-day.is-today', pane())).toHaveLength(1);
    expect(all('.gf-board--season li', pane())).toHaveLength(STATS.seasonBoard?.length ?? 0);
    expect(byText('li.is-you', 'gearhand', pane())).toBeTruthy();
    expect(q('.gf-seal--season', pane()).getAttribute('aria-label')).toBe('Number 4 on the season table');
  });
  it('asks a logged-out viewer to log in and does not call the server', async () => {
    mount(fakeController({ phase: 'fixing' }), makeInit({ loggedIn: false }));
    ui?.open('stats');
    await settle();
    expect(callsTo('/api/stats')).toHaveLength(0);
    expect(q('.gf-state--empty', pane()).textContent).toContain('Log in to Reddit');
  });
  it('shows an error with Try again, and loads on the retry', async () => {
    let calls = 0;
    mount(fakeController({ phase: 'fixing' }), makeInit(), {
      'GET /api/stats': () => (++calls === 1 ? { status: 500, body: { error: 'The workshop is out of ink.' } } : { body: STATS }),
    });
    ui?.open('stats');
    await settle();
    expect(q('.gf-state--error', pane()).textContent).toContain('out of ink');
    byText<HTMLButtonElement>('.gf-state button', 'Try again', pane()).click();
    await settle();
    expect(all('.gf-stat', pane())).toHaveLength(4);
  });
});

// ---- Saboteur Saturday -----------------------------------------------------------------------------------------------------------------------

describe('Saboteur desk', () => {
  const FRIDAY = (): ReturnType<typeof makeInit> => makeInit({ day: '2026-12-11' });
  const pane = (): HTMLElement => q('.gf-saboteur-pane');
  const chip = (text: string): HTMLButtonElement => byText('.gf-designer .gf-opt', text);
  async function openDesk(over: Parameters<typeof serveApi>[0] = {}): Promise<void> {
    mount(finished(), FRIDAY(), over);
    byText<HTMLButtonElement>('.gf-tile', 'Saboteur Saturday').click();
    await settle();
  }
  const submitBtn = (): HTMLButtonElement => byText('.gf-designer button', 'Submit this design');
  async function pickWindmill(): Promise<void> {
    chip('The Windmill').click();
    chip('Drive gear').click();
    chip('36-tooth').click();
  }

  it('offers only the machines, sockets and parts the server listed, one step at a time', async () => {
    await openDesk();
    expect(all('.gf-designer .gf-opt').map((b) => b.textContent)).toEqual(['The Music Box', 'The Windmill', 'The Carousel']);
    chip('The Windmill').click();
    expect(all('.gf-designer .gf-opt').map((b) => b.textContent)).toEqual(['The Music Box', 'The Windmill', 'The Carousel', 'Drive gear', 'Pinion']);
    chip('Drive gear').click();
    expect(all('.gf-designer .gf-opt').map((b) => b.textContent).slice(5)).toEqual(['14-tooth gear', '36-tooth gear']);
    expect(root.querySelector('.gf-designer button[aria-disabled]')).toBeNull(); // nothing to submit yet
    expect(pane().textContent).not.toContain('Submit this design');
  });
  it('has no free-text control anywhere', async () => {
    await openDesk();
    await pickWindmill();
    expect(root.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0);
  });
  it('resets the later steps when an earlier choice changes', async () => {
    await openDesk();
    await pickWindmill();
    expect(pane().textContent).toContain('Submit this design');
    chip('The Music Box').click();
    expect(pane().textContent).not.toContain('Submit this design');
    expect(all('.gf-designer .gf-opt').map((b) => b.textContent)).toEqual(['The Music Box', 'The Windmill', 'The Carousel', 'Spring']);
  });
  it('submits the three ids and confirms', async () => {
    await openDesk();
    await pickWindmill();
    expect(pane().textContent).toContain('The Windmill: a 36-tooth gear in the drive gear socket.');
    submitBtn().click();
    await settle();
    expect(bodyOf(callsTo('/api/saboteur').find((c) => (c[1] as RequestInit).method === 'POST'))).toEqual({
      design: { machine: 'windmill', socket: 'SOCKET_DriveGear', partId: 'gear_spur_36_m1_brass' },
    });
    expect(pane().textContent).toContain('Design accepted');
    expect(pane().textContent).toContain('Your design');
  });
  it('explains a refusal from the solver in the workshop’s words', async () => {
    await openDesk({ 'POST /api/saboteur': () => ({ status: 422, body: { error: 'Refused.', saboteurReason: 'runs_fine' } }) });
    await pickWindmill();
    submitBtn().click();
    await settle();
    expect(pane().textContent).toContain('That part does not break the machine.');
    expect(pane().querySelector('.gf-note--error')).not.toBeNull();
  });
  it('lists the designs with their votes, marks your own, and cannot vote for it', async () => {
    await openDesk();
    expect(pane().textContent).toContain('2 of 3 votes left');
    expect(all('.gf-entry')).toHaveLength(3);
    const mine = byText<HTMLElement>('.gf-entry', 'gearhand');
    expect(mine.classList.contains('is-mine')).toBe(true);
    expect(byText<HTMLButtonElement>('button', 'Vote', mine).getAttribute('aria-disabled')).toBe('true');
  });
  it('votes, counts the vote, and takes it back', async () => {
    await openDesk();
    const entry = byText<HTMLElement>('.gf-entry', 'tick_and_tock');
    byText<HTMLButtonElement>('button', 'Vote', entry).click();
    await settle();
    expect(bodyOf(callsTo('/api/saboteur/vote')[0])).toEqual({ id: 'e2', on: true });
    expect(byText('.gf-entry', 'tick_and_tock').textContent).toContain('6 votes');
    expect(byText<HTMLButtonElement>('button', 'Voted', byText('.gf-entry', 'tick_and_tock')).getAttribute('aria-pressed')).toBe('true');
    expect(pane().textContent).toContain('1 of 3 votes left');
    byText<HTMLButtonElement>('button', 'Voted', byText('.gf-entry', 'tick_and_tock')).click();
    await settle();
    expect(bodyOf(callsTo('/api/saboteur/vote')[1])).toMatchObject({ id: 'e2', on: false });
  });
  it('cannot vote with none left, but can take a vote back', async () => {
    await openDesk({ 'GET /api/saboteur': () => ({ body: { ...structuredClone(SABOTEUR), votesLeft: 0 } }) });
    expect(byText<HTMLButtonElement>('button', 'Vote', byText('.gf-entry', 'tick_and_tock')).getAttribute('aria-disabled')).toBe('true');
    expect(byText<HTMLButtonElement>('button', 'Voted', byText('.gf-entry', 'cogwright_mira')).getAttribute('aria-disabled')).not.toBe('true');
  });
  it('says so when there are no designs yet', async () => {
    await openDesk({ 'GET /api/saboteur': () => ({ body: { ...structuredClone(SABOTEUR), entries: [] } }) });
    expect(pane().textContent).toContain('No designs yet');
  });
  it('shows the chosen design with its credit once the server has picked', async () => {
    await openDesk({
      'GET /api/saboteur': () => ({
        body: { ...structuredClone(SABOTEUR), phase: 'chosen', chosen: { design: SABOTEUR.entries[0]?.design, credit: 'cogwright_mira', votes: 12 } },
      }),
    });
    expect(pane().textContent).toContain('Saturday’s fault is chosen');
    expect(pane().textContent).toContain('Designed by u/cogwright_mira, picked by 12 votes.');
    expect(pane().textContent).not.toContain('Submit this design');
  });
  it('shows an error with Try again when the desk cannot be reached', async () => {
    let calls = 0;
    await openDesk({ 'GET /api/saboteur': () => (++calls === 1 ? { status: 500, body: { error: 'The desk is shut.' } } : { body: structuredClone(SABOTEUR) }) });
    expect(q('.gf-state--error', pane()).textContent).toContain('The desk is shut.');
    byText<HTMLButtonElement>('.gf-state button', 'Try again', pane()).click();
    await settle();
    expect(all('.gf-designer .gf-opt').length).toBeGreaterThan(0);
  });
  it('is not on offer on a Monday, nor to a logged-out viewer', () => {
    mount(finished());
    expect(all('.gf-tile strong').some((e) => e.textContent === 'Saboteur Saturday')).toBe(false);
    ui?.dispose();
    document.body.replaceChildren();
    root = document.body.appendChild(document.createElement('div'));
    mount(finished(PRACTICE_CARD), makeInit({ loggedIn: false, day: '2026-12-11' }));
    expect(all('.gf-tile strong').some((e) => e.textContent === 'Saboteur Saturday')).toBe(false);
  });
});

describe('Saboteur Saturday credit', () => {
  it('names the designer on the letter and on the results sheet', () => {
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }), makeInit({ day: '2026-12-12', saboteurCredit: 'tick_and_tock' }));
    ui?.open('board');
    const credits = all('.gf-credit').map((e) => e.textContent);
    expect(credits.length).toBeGreaterThan(0);
    expect(credits.every((t) => t === 'Saboteur Saturday: this fault was designed by u/tick_and_tock.')).toBe(true);
  });
  it('shows no credit on an ordinary day', () => {
    mount(fakeController({ phase: 'letter', elapsedMs: 0 }));
    expect(all('.gf-credit').every((e) => e.hidden || e.textContent === '')).toBe(true);
  });
});

// ---- guards ----------------------------------------------------------------------------------------------------------------------------------

describe('rules for the new panes', () => {
  const FILES = ['guild', 'stats', 'ribbons', 'saboteur', 'tiles', 'modebar', 'pane', 'format'].map((n) => `src/client/ui/${n}.ts`);
  const CSS = 'src/client/styles/panes.css';
  it('carry no outbound link, no free-text control and no inline handler or style attribute', () => {
    for (const f of [...FILES, CSS]) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/https?:\/\//);
      expect(src, f).not.toMatch(/<(input|textarea|select)\b/i);
      expect(src, f).not.toMatch(/createElement\(\s*['"](input|textarea|select)['"]/);
      expect(src, f).not.toMatch(/\bon(click|load|error)\s*=/i);
      expect(src, f).not.toMatch(/setAttribute\(\s*['"]style['"]/);
    }
  });
  it('keep every control at the tap size in the stylesheet contract', () => {
    const tokens = readFileSync('src/client/styles/tokens.css', 'utf8');
    expect(tokens).toMatch(/--tap:\s*44px/);
    const panes = readFileSync(CSS, 'utf8');
    for (const sel of ['.gf-opt', '.gf-back', '.gf-ghost--small']) {
      const block = new RegExp(`${sel.replace('.', '\\.')}\\s*\\{[^}]*(min-height|min-width):\\s*var\\(--tap\\)`).test(panes);
      expect(block, sel).toBe(true);
    }
  });
  it('respect reduced motion through the one global rule', () => {
    expect(readFileSync('src/client/styles/tokens.css', 'utf8')).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*animation-duration:\s*0\.01ms/); // one rule for every animation, the new ones included
  });
});
