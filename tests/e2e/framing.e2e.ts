import { test, expect, type Page } from '@playwright/test';
import { appendFileSync } from 'node:fs';
import type { DayKey } from '../../src/shared/api';
import { WOUND_BY_HAND } from '../../src/client/world/stage-framing';
import { challengeOf, installApiFixture, SEASON_START } from './fixture-api';

// How big each of the six machines stands on the screen, and what lies over it. On a phone held upright a machine fills at least 40% of the window's height or 55% of its
// width, the whole tray is on the screen under the thumb zone, and the page's own cards (timer, hint slip, medallions) do not cover the machine. Desktop must show the whole
// machine too, with no card over it at all. Screenshots go to `E2E_SHOTS` as `bench-<machine>-<project>-<E2E_TAG>.png`; the measured boxes are printed as `FRAMING {...}`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const TAG = process.env.E2E_TAG ?? 'after';

const addDays = (day: DayKey, n: number): DayKey => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10) as DayKey;
const dayOf = new Map<string, DayKey>();
for (let n = 0; n < 40; n++) {
  const day = addDays(SEASON_START, n);
  const machine = challengeOf(day).machine;
  if (!dayOf.has(machine)) dayOf.set(machine, day);
}

type Box = { x0: number; y0: number; x1: number; y1: number };
type Px = { x: number; y: number };
type Gf = { probe: { parts(): Array<{ partId: string; socket: string | null; at: Px }>; machineBox(): Box | null }; state: () => { build: { seated: number } | null } };
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> => page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

/** The page's own cards over the 3D bench: what must not cover the machine. */
const COVERS = ['.gf-top', '.gf-hint', '.gf-ctl', '.gf-wind', '.gf-banner', '.gf-modebar'];
const rectsOf = (page: Page): Promise<Array<{ sel: string; x0: number; y0: number; x1: number; y1: number }>> =>
  page.evaluate((sels) => {
    const out: Array<{ sel: string; x0: number; y0: number; x1: number; y1: number }> = [];
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0) out.push({ sel, x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
      }
    }
    return out;
  }, COVERS);

const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

test.describe('machine size and clearance on the bench', () => {
  for (const [machine, day] of dayOf) {
    test(`${machine} (${day})`, async ({ page }, info) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      const phone = info.project.name === 'phone';
      await installApiFixture(page, { loggedIn: true, day });
      await page.goto('/game.html?debug');
      await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 90_000 });
      await page.getByRole('button', { name: 'Begin the repair' }).click({ timeout: 90_000, force: true });
      const skip = page.getByRole('button', { name: 'Skip' });
      if (await skip.isVisible()) await skip.click();
      await expect.poll(() => gf(page, (g) => g.probe.parts().some((p) => p.socket !== null))).toBe(true);
      await page.waitForTimeout(3_000);

      const view = page.viewportSize() as { width: number; height: number };
      const box = await gf(page, (g) => g.probe.machineBox());
      expect(box, 'the machine is on the screen').not.toBeNull();
      const m = box as Box;
      const w = m.x1 - m.x0;
      const h = m.y1 - m.y0;
      const covers = await rectsOf(page);
      const covered = covers.filter((c) => overlap(m, c) > (phone ? 200 : 0)).map((c) => c.sel); // phone: a card's edge may touch a weathervane's tip (more than 200 px2 is a cover); desktop: not by a pixel
      const tray = (await gf(page, (g) => g.probe.parts())).filter((p) => p.socket === null);
      const lost: string[] = tray.filter((p) => p.at.x < 0 || p.at.x > view.width || p.at.y < 0 || p.at.y > view.height || covers.some((c) => p.at.x >= c.x0 && p.at.x <= c.x1 && p.at.y >= c.y0 && p.at.y <= c.y1)).map((p) => p.partId);
      // The winding dial is hidden until the player winds, but it takes its place over the dock then: the machine and the tray must stay clear of it (and of the dock).
      const reserved = await page.evaluate(() => {
        const rect = (sel: string) => {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          return r && r.width > 0 && r.height > 0 ? { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } : null;
        };
        return { wind: rect('.gf-wind'), dock: rect('.gf-dock') };
      });
      const wind = reserved.wind ? Math.round(reserved.wind.y0) : null;
      const reservedBoxes = [reserved.wind, reserved.dock].filter((b): b is Box => b !== null);
      const hidden = reservedBoxes.filter((b) => overlap(m, b) > 0).length;
      lost.push(...tray.filter((p) => reservedBoxes.some((c) => p.at.x >= c.x0 && p.at.x <= c.x1 && p.at.y >= c.y0 && p.at.y <= c.y1)).map((p) => `${p.partId} under the dock or the wind dial`));
      const trayAt = tray.map((p) => p.at);
      const trayY = trayAt.length ? { top: Math.round(Math.min(...trayAt.map((p) => p.y))), bottom: Math.round(Math.max(...trayAt.map((p) => p.y))), left: Math.round(Math.min(...trayAt.map((p) => p.x))), right: Math.round(Math.max(...trayAt.map((p) => p.x))) } : null;
      const numbers = { machine, project: info.project.name, view, windTop: wind, dockTop: reserved.dock ? Math.round(reserved.dock.y0) : null, underControls: hidden, trayParts: trayY, box: { x0: Math.round(m.x0), y0: Math.round(m.y0), x1: Math.round(m.x1), y1: Math.round(m.y1) }, widthPct: Math.round((100 * w) / view.width), heightPct: Math.round((100 * h) / view.height), covered, lost };
      console.log(`FRAMING ${JSON.stringify(numbers)}`);
      appendFileSync(`${SHOTS}/framing.jsonl`, `${JSON.stringify({ tag: TAG, ...numbers })}\n`);
      await page.screenshot({ path: `${SHOTS}/bench-${machine}-${info.project.name}-${TAG}.png` });

      expect(m.x0, 'inside the window, left').toBeGreaterThanOrEqual(0);
      expect(m.x1, 'inside the window, right').toBeLessThanOrEqual(view.width);
      expect(m.y0, 'inside the window, top').toBeGreaterThanOrEqual(0);
      expect(m.y1, 'inside the window, bottom').toBeLessThanOrEqual(view.height);
      expect(covered, 'nothing of the page lies over the machine').toEqual([]); // the desktop too: the hint slip stands in the top band, clear of the belfry vane and the music-box lid
      expect(hidden, 'the machine stays clear of the dock and of the wind dial').toBe(0);
      if (phone) expect(wind !== null, 'the wind dial is there for the machines wound by hand only').toBe(WOUND_BY_HAND.has(machine));
      expect(lost, 'every tray part is on the screen and clear of the page controls').toEqual([]);
      if (phone) expect(h / view.height >= 0.4 || w / view.width >= 0.55, `the machine is ${Math.round((100 * h) / view.height)}% of the height and ${Math.round((100 * w) / view.width)}% of the width`).toBe(true);
      expect(errors).toEqual([]);
    });
  }
});
