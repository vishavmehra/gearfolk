import { test, expect, type Page } from '@playwright/test';
import { installApiFixture, installDevvitStub } from './fixture-api';

// P1.9 on the real bench: after a minute of play a folded note slides in at the left edge, clear of the machine, the tray, the 3D plaques and the medallions;
// a tap unfolds it to the hint and its author (a card the player chose to open, so it may lie over the bench), a tap folds it, "Hide tips" puts it away. The tip is the fixture's (`/api/tip` is stubbed), so what is checked is the page: the
// words, the tap targets, the overlap with everything else on the screen, and the way it looks (screenshots go to `E2E_SHOTS`).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const TIP = { text: 'Look at the spring before you touch the gears. A tired spring makes everything else look wrong.', author: 'cogwright_mira' };

type Px = { x: number; y: number };
type Gf = { probe: { parts(): Array<{ partId: string; at: Px }>; sockets(): Array<{ id: string; at: Px }>; plaques(): Array<{ name: string; at: Px }> } };
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> =>
  page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

/** The boxes of the page's own controls and panels that the note must leave free. */
const OTHERS = `(() => ['.gf-top button', '.gf-clock', '.gf-chip', '.gf-hint', '.gf-wind', '.gf-medal', '.gf-cap', '.gf-extras'].flatMap((sel) =>
  [...document.querySelectorAll(sel)].map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { sel, x: r.x, y: r.y, w: r.width, h: r.height, shown: cs.visibility !== 'hidden' && cs.display !== 'none' }; }).filter((o) => o.shown && o.w > 0 && o.h > 0)))()`;

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('the townsfolk note: folded, unfolded, clear of the bench, put away', async ({ page }, info) => {
  test.setTimeout(300_000); // a minute of play, drawn in software
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const phone = info.project.name === 'phone';
  const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-tip-${name}.png` });
  const tap = async (sel: string): Promise<void> => (phone ? page.locator(sel).tap() : page.locator(sel).click());

  const api = await installApiFixture(page, { loggedIn: true, tip: TIP });
  await installDevvitStub(page);
  await page.goto('/game.html?debug');
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });
  await begin.click({ force: true });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click({ force: true });

  const note = page.locator('.gf-folk');
  await expect(note, 'nothing at the start').toBeHidden();
  expect(api.bodies('POST /api/race/start')).toHaveLength(1);
  expect(api.calls.filter((c) => c.key === 'GET /api/tip'), 'no ask before the minute').toHaveLength(0);

  // ---- a minute on the bench: the note slides in, folded ----------------------------------------------------------------
  await expect(note).toBeVisible({ timeout: 100_000 });
  await page.waitForTimeout(900); // the slide is over
  expect(api.calls.filter((c) => c.key === 'GET /api/tip')).toHaveLength(1);
  await expect(note.locator('.gf-folk-title')).toHaveText('A tip from the townsfolk');
  await expect(note.locator('.gf-folk-text')).toBeHidden();
  await shot('1-folded');

  // ---- clear of everything: the controls, the machine, the tray ---------------------------------------------------------
  const check = async (label: string, bench: boolean): Promise<void> => {
    const boxes = await page.evaluate(`(() => [...document.querySelectorAll('.gf-folk-paper, .gf-folk-hide')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }))()`) as Array<{ x: number; y: number; w: number; h: number }>;
    expect(boxes, `${label}: paper and Hide tips are on the page`).toHaveLength(2);
    const view = page.viewportSize() as { width: number; height: number };
    for (const b of boxes) {
      expect(b.w, `${label}: a 44px target`).toBeGreaterThanOrEqual(44);
      expect(b.h, `${label}: a 44px target`).toBeGreaterThanOrEqual(44);
      expect(b.x + b.w, `${label}: inside the screen`).toBeLessThanOrEqual(view.width + 1);
      expect(b.y + b.h, `${label}: inside the screen`).toBeLessThanOrEqual(view.height);
    }
    const whole = { x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)), w: 0, h: 0 };
    whole.w = Math.max(...boxes.map((b) => b.x + b.w)) - whole.x;
    whole.h = Math.max(...boxes.map((b) => b.y + b.h)) - whole.y;
    const others = (await page.evaluate(OTHERS)) as Array<{ sel: string; x: number; y: number; w: number; h: number }>;
    for (const o of others) expect(overlaps(whole, o), `${label}: clear of ${o.sel}`).toBe(false);
    const things = bench
      ? [
          ...(await gf(page, (g) => g.probe.parts())).map((p) => ({ what: p.partId, at: p.at })),
          ...(await gf(page, (g) => g.probe.sockets())).map((s) => ({ what: s.id, at: s.at })),
          ...(await gf(page, (g) => g.probe.plaques())).map((p) => ({ what: p.name, at: p.at })),
        ]
      : [];
    expect(bench ? things.length : 1, `${label}: the bench has things to avoid`).toBeGreaterThan(0);
    for (const t of things) {
      const pad = 18; // a part is about this wide on the screen
      expect(overlaps(whole, { x: t.at.x - pad, y: t.at.y - pad, w: 2 * pad, h: 2 * pad }), `${label}: clear of ${t.what}`).toBe(false);
    }
  };
  await check('folded', true);

  // ---- a tap unfolds it ----------------------------------------------------------------------------------------------------
  await tap('.gf-folk-paper');
  await expect(note.locator('.gf-folk-text')).toHaveText(TIP.text);
  await expect(note.locator('.gf-folk-by')).toHaveText('- u/cogwright_mira');
  await page.waitForTimeout(500);
  await shot('2-unfolded');
  await check('unfolded', false);
  expect(await note.locator('a, input, textarea').count(), 'no link and no input').toBe(0);

  // ---- a tap folds it; Hide tips puts it away for the day ------------------------------------------------------------------
  await tap('.gf-folk-paper');
  await expect(note.locator('.gf-folk-text')).toBeHidden();
  await tap('.gf-folk-hide');
  await expect(note).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('gearfolk:tipsHidden:2026-12-14'))).toBe('1');
  expect(errors).toEqual([]);
});
