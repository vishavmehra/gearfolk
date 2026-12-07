// @vitest-environment jsdom
// The Great Clock on the inline card and in the Gazette (lane GC): the gauge's text, fill, pips and aria label from a clock; the realtime nudge that
// redraws it; the layout rules that keep it on the 320 px card; and the Gazette's section. The pixel fit is checked by tests/splash/clock-shots.ts.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GreatClock } from '../../src/shared/great-clock';
import { renderGazette } from '../../src/client/gazette/render';
import { GAZETTE, RICH_GAZETTE } from './fixtures';

const connect = vi.fn();
vi.mock('@devvit/web/client', () => ({ connectRealtime: connect, disconnectRealtime: vi.fn() }));
const { drawClock } = await import('../../src/client/splash/clock');
const { watchLive } = await import('../../src/client/splash/live');

const CLIENT = resolve(__dirname, '../../src/client');
const read = (file: string): string => readFileSync(join(CLIENT, file), 'utf8');
const clock = (turns: number, milestone: GreatClock['milestone'], goals: GreatClock['goals'] = [25, 75, 150]): GreatClock => ({ week: '2026-W50', turns, goals, milestone });

beforeEach(() => {
  document.body.innerHTML = /<main[\s\S]*<\/main>/.exec(read('splash.html'))![0];
});
afterEach(() => vi.unstubAllGlobals());

const el = (id: string): HTMLElement => document.getElementById(id)!;

describe('the gauge on the inline card', () => {
  it('starts hidden, so a card with no clock (an older server, a failed init) is exactly as it was', () => {
    expect(el('clock').hidden).toBe(true);
    drawClock(undefined);
    expect(el('clock').hidden).toBe(true);
  });

  it('says "Great Clock: 61 of 75 turns this week", fills 81 percent and lights one pip at the first milestone', () => {
    drawClock(clock(61, 1));
    expect(el('clock').hidden).toBe(false);
    expect(el('clock-text').textContent).toBe('Great Clock: 61 of 75 turns this week');
    expect(el('clock-fill').style.width).toBe('81%');
    expect([...document.querySelectorAll('.clock-pip')].map((p) => p.classList.contains('is-lit'))).toEqual([true, false, false]);
    expect(el('clock').getAttribute('aria-label')).toBe('Great Clock: 61 of 75 turns this week. 1 of 3 festival goals reached.');
    expect(el('clock').getAttribute('role')).toBe('img');
  });

  it('shows the festival line, a full bar and three pips when all three goals are reached', () => {
    drawClock(clock(162, 3));
    expect(el('clock-text').textContent).toBe('Great Clock: 162 turns. The festival is lit.');
    expect(el('clock-fill').style.width).toBe('100%');
    expect(document.querySelectorAll('.clock-pip.is-lit')).toHaveLength(3);
    expect(el('clock').dataset.milestone).toBe('3');
  });

  it('is redrawn, pips and all, and can be hidden again', () => {
    drawClock(clock(74, 1));
    drawClock(clock(75, 2));
    expect(document.querySelectorAll('.clock-pip.is-lit')).toHaveLength(2);
    expect(el('clock-text').textContent).toBe('Great Clock: 75 of 150 turns this week');
    drawClock(undefined);
    expect(el('clock').hidden).toBe(true);
  });

  it('holds only text: no link, no input, no button, nothing to tap or scroll', () => {
    drawClock(clock(61, 1));
    expect(el('clock').querySelector('a, input, textarea, button, select')).toBeNull();
    expect(el('clock').outerHTML).not.toMatch(/https?:/);
  });
});

describe('the realtime nudge', () => {
  beforeEach(() => connect.mockReset());

  it('hands a clock message to onClock, and never an invalid one or a finish message', () => {
    const seen: GreatClock[] = [];
    const stop = watchLive({ day: '2026-12-08', realtime: true, poll: () => Promise.resolve(null), onLive: () => undefined, onClock: (c) => seen.push(c) });
    const { onMessage } = connect.mock.calls[0]![0] as { onMessage: (m: unknown) => void };
    onMessage({ type: 'clock', clock: { week: '2026-W50', turns: 25, goals: [25, 75, 150], milestone: 0 } });
    onMessage({ type: 'clock', clock: { turns: 25 } });
    onMessage({ type: 'finish', live: { racers: 3, bestMs: null } });
    expect(seen).toEqual([{ week: '2026-W50', turns: 25, goals: [25, 75, 150], milestone: 1 }]);
    stop();
  });

  it('still works with no onClock', () => {
    const live = vi.fn();
    const stop = watchLive({ day: '2026-12-08', realtime: true, poll: () => Promise.resolve(null), onLive: live });
    const { onMessage } = connect.mock.calls[0]![0] as { onMessage: (m: unknown) => void };
    onMessage({ type: 'clock', clock: { week: '2026-W50', turns: 25, goals: [25, 75, 150], milestone: 1 } });
    onMessage({ type: 'finish', live: { racers: 3, bestMs: null } });
    expect(live).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the gauge keeps to the 320 px card', () => {
  const css = read('splash/clock.css');
  const splash = read('splash/splash.css');

  it('is one slim row, under 30 px, and fits the short frame by giving room, not by growing the page', () => {
    expect(Number(/\.clock\s*\{[^}]*height:\s*(\d+)px/.exec(css)?.[1])).toBeLessThan(30);
    expect(css).toMatch(/@media \(max-height: 400px\)/);
    expect(css).toMatch(/\.start\s*\{[^}]*width:\s*72px[^}]*height:\s*72px/); // still far above the 44 px tap target
    expect(splash).toMatch(/grid-template-rows:[^;]*minmax\(88px, 1fr\)(?: auto){5};/); // one auto row more than before for the gauge
  });

  it('draws its fill without a gradient, and stops the fill moving for people who ask for no motion', () => {
    expect(css).not.toMatch(/gradient\(/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*transition: none/);
  });

  it('sits between the live line and the guild strip in the page', () => {
    const html = read('splash.html');
    expect(html.indexOf('id="live"')).toBeLessThan(html.indexOf('id="clock"'));
    expect(html.indexOf('id="clock"')).toBeLessThan(html.indexOf('id="guilds"'));
  });
});

describe('the Gazette line', () => {
  const withClock: typeof GAZETTE = { ...RICH_GAZETTE, greatClock: clock(61, 1) };

  it('has a Great Clock section in the full edition, with the day-of-week standing and a bar', () => {
    const html = renderGazette(withClock, 'expanded');
    expect(html).toContain('<h2 class="gz-h2">The Great Clock</h2>');
    expect(html).toContain('The Great Clock stood at 61 of 75 turns this week. Bunting hangs across the square.');
    expect(html).toMatch(/gz-greatclock[\s\S]*gz-bar gz-bar-near/);
  });

  it('draws the bar as done once the festival is lit', () => {
    const html = renderGazette({ ...withClock, greatClock: clock(150, 3) }, 'expanded');
    expect(html).toContain('The Great Clock reached 150 turns this week. Bunting, lanterns and fireworks dress the town.');
    expect(html).toMatch(/gz-greatclock[\s\S]*gz-bar gz-bar-exact/);
  });

  it('is left out when nobody wound the clock that week, and stays out of the short inline summary', () => {
    expect(renderGazette(GAZETTE, 'expanded')).not.toContain('Great Clock');
    expect(renderGazette(withClock, 'inline')).not.toContain('Great Clock');
  });

  it('carries no link, form field or inline style', () => {
    const html = renderGazette(withClock, 'expanded');
    expect(html).not.toMatch(/https?:\/\/(?!i\.redd\.it)|<form|<input|style=/);
  });
});
