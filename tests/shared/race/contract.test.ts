import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { fingerprint, isToday } from '../../../src/shared/race';
import { RACE_LETTERS } from '../../../src/shared/race/letters';
import { MACHINE_IDS } from '../../../src/shared/game/content';

describe('fingerprint', () => {
  it('does not depend on the order of the keys', () => {
    expect(fingerprint({ b: 'y', a: 'x' })).toBe(fingerprint({ a: 'x', b: 'y' }));
    expect(fingerprint({ b: 'y', a: 'x' })).toBe('a=x;b=y');
  });

  it('adds the decor after a bar, in the same stable order, and only when there is some', () => {
    expect(fingerprint({ a: 'x' }, { z: '1', y: '2' })).toBe('a=x|y=2;z=1');
    expect(fingerprint({ a: 'x' }, { y: '2', z: '1' })).toBe(fingerprint({ a: 'x' }, { z: '1', y: '2' }));
    expect(fingerprint({ a: 'x' }, {})).toBe('a=x');
    expect(fingerprint({})).toBe('');
  });

  it('tells different builds apart', () => {
    expect(fingerprint({ a: 'x' })).not.toBe(fingerprint({ a: 'y' }));
    expect(fingerprint({ a: 'x' }, { d: '1' })).not.toBe(fingerprint({ a: 'x' }));
  });
});

describe('isToday', () => {
  it('is true for any instant on that UTC day and false on either side of it', () => {
    expect(isToday('2026-12-06', Date.UTC(2026, 11, 6, 0, 0, 0))).toBe(true);
    expect(isToday('2026-12-06', Date.UTC(2026, 11, 6, 23, 59, 59, 999))).toBe(true);
    expect(isToday('2026-12-06', Date.UTC(2026, 11, 5, 23, 59, 59, 999))).toBe(false);
    expect(isToday('2026-12-06', Date.UTC(2026, 11, 7, 0, 0, 0))).toBe(false);
  });

  it('is false for a time that is not a time', () => {
    expect(isToday('2026-12-06', Number.NaN)).toBe(false);
    expect(isToday('2026-12-06', Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('the letters', () => {
  it('are about sixteen, authored in the Tockton voice: no links, no digits, no stray names, one per machine and tone', () => {
    expect(RACE_LETTERS.length).toBeGreaterThanOrEqual(16);
    const seen = new Set<string>();
    for (const l of RACE_LETTERS) {
      expect(MACHINE_IDS).toContain(l.machine);
      expect(l.message.length).toBeGreaterThan(40);
      expect(l.message.length).toBeLessThanOrEqual(240);
      expect(`${l.sender} ${l.message}`).not.toMatch(/https?:|www\.|\.com|\d|@|u\//i);
      expect(['Mira', 'Otto', 'Schoolteacher', 'Theatre keeper', 'Gardener', 'Bell-ringer']).toContain(l.sender);
      const key = `${l.machine}/${l.tone}`;
      expect(seen.has(key), `two letters for ${key}`).toBe(false);
      seen.add(key);
    }
  });
});

describe('src/shared/race', () => {
  it('compiles with lib ES2023 and no DOM, and no ambient types (the gift codec it reaches through the content layer is not ours)', () => {
    const entry = ts.sys.resolvePath('src/shared/race/index.ts'); // vitest runs from the repo root
    const program = ts.createProgram([entry], {
      lib: ['lib.es2023.d.ts'],
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      isolatedModules: true,
    });
    const problems = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => (d.file?.fileName ?? '/src/shared/race/').includes('/src/shared/race/'))
      .map((d) => `${d.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
    expect(problems).toEqual([]);
  }, 60_000);
});
