import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@devvit/web/client', () => ({ requestExpandedMode: vi.fn() }));
const { handleStart, GAME_ENTRY } = await import('../../src/client/splash/start');

const read = (file: string): string => readFileSync(resolve(__dirname, '../../src/client', file), 'utf8');

describe('the Start tap', () => {
  it('asks for expanded mode on the game entry, synchronously, with the click event', () => {
    const expand = vi.fn();
    const event = { type: 'click', isTrusted: true } as unknown as MouseEvent;
    const result = handleStart(event, expand);
    // Called by the time handleStart returns, and nothing was awaited: a promise would mean the gesture could have expired.
    expect(expand).toHaveBeenCalledTimes(1);
    expect(expand).toHaveBeenCalledWith(event, 'game');
    expect(GAME_ENTRY).toBe('game');
    expect(result).toBeUndefined();
  });

  it('is not an async function, and its source has no await or then before the call', () => {
    expect(handleStart.constructor.name).toBe('Function');
    const src = read('splash/start.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''); // code only, not the comments
    expect(src).not.toMatch(/\basync\b|\bawait\b|\.then\(/);
  });

  it('is wired to the button before anything is fetched, and the listener awaits nothing first', () => {
    const main = read('splash/main.ts');
    const listenerAt = main.indexOf("start.addEventListener('click'");
    expect(listenerAt).toBeGreaterThan(-1);
    expect(listenerAt).toBeLessThan(main.indexOf('loadInit()'));
    const listener = main.slice(listenerAt, main.indexOf('});', listenerAt));
    expect(listener).toContain('handleStart(event)');
    expect(listener).not.toMatch(/\basync\b|\bawait\b/);
  });

  it('opens the Gazette in the same way from the Gazette page', () => {
    const main = read('gazette/main.ts');
    const at = main.indexOf("root.addEventListener('click'");
    const listener = main.slice(at, main.indexOf('});', at));
    expect(listener).toContain('requestExpandedMode(event, GAZETTE_ENTRY)');
    expect(listener).not.toMatch(/\basync\b|\bawait\b/);
  });
});
