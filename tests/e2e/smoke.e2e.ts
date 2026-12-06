import { test, expect, type Page } from '@playwright/test';
import { checkBuild } from '../../src/shared/race';
import { challengeOf, DEFAULT_DAY, installApiFixture } from './fixture-api';

// Smoke tests against `vite build` + `vite preview` with the /api stub. They run in both the phone (390x844, touch) and the
// desktop (1280x800) projects from playwright.config.ts.

/** Collects console errors and uncaught page errors while the test runs. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** Selector of elements whose computed overflow is auto or scroll (a scroll trap in the inline feed view). */
const SCROLL_CONTAINERS = `(() => {
  const hits = [];
  for (const el of document.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowX + ' ' + s.overflowY)) hits.push(el.tagName + '.' + el.className);
  }
  return hits;
})()`;

test.beforeEach(async ({ page }) => {
  await installApiFixture(page, { loggedIn: true });
});

test('game page boots with a canvas and no console errors', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/game.html');
  await expect(page.locator('canvas').first()).toBeAttached({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('splash page renders and has no scroll container', async ({ page }) => {
  await page.goto('/splash.html');
  await expect(page.locator('h1').first()).toBeVisible();
  const scrollers = await page.evaluate(SCROLL_CONTAINERS);
  expect(scrollers).toEqual([]);
});

test('gazette page renders', async ({ page }) => {
  await page.goto('/gazette.html');
  await expect(page.locator('body')).not.toHaveText(/^\s*$/);
  await expect(page.locator('h1, h2').first()).toBeVisible();
});

// The tap-seat acceptance (PLAN §5, lane L3): tap the faulty part (it comes out), a tray part that fixes it, then its socket (it goes in). Where things are comes
// from the `?debug` probe; the taps are real pointer events (race.e2e.ts runs the whole race the same way).
test('tap the faulty part, a tray part, then its socket: the repair part is seated again', async ({ page }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name === 'phone';
  const errors = watchErrors(page);
  const challenge = challengeOf(DEFAULT_DAY);
  const fix = challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId;
  expect(fix, 'the tray holds a part that fixes the machine').toBeDefined();
  await page.goto('/game.html?debug');
  await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 90_000 });

  type Px = { x: number; y: number };
  type Gf = {
    probe: { parts(): Array<{ partId: string; socket: string | null; at: Px }>; sockets(): Array<{ id: string; at: Px }> };
    state: () => { build: { seated: number } | null };
  };
  const gf = <T>(read: (g: Gf) => T): Promise<T> => page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());
  const tapAt = (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const seated = (): Promise<number> => gf((g) => g.state().build?.seated ?? -1);

  await page.getByRole('button', { name: 'Begin the repair' }).click({ timeout: 90_000 });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  await expect.poll(() => gf((g) => g.probe.parts().some((p) => p.socket !== null))).toBe(true);
  await page.waitForTimeout(1_000); // the bench settles

  const whole = await seated();
  const faulty = (await gf((g) => g.probe.parts())).find((p) => p.socket === challenge.faultySocket && p.partId === challenge.faultyPartId);
  expect(faulty, 'the faulty part is on the bench').toBeDefined();
  await tapAt((faulty as { at: Px }).at);
  await expect.poll(seated, { message: 'tapping it pulls it out' }).toBeLessThan(whole);
  await page.waitForTimeout(2_500); // it goes home to its tray place

  const tray = (await gf((g) => g.probe.parts())).find((p) => p.socket === null && p.partId === fix);
  expect(tray, 'the right part is in the tray').toBeDefined();
  await tapAt((tray as { at: Px }).at);
  const socket = (await gf((g) => g.probe.sockets())).find((s) => s.id === challenge.faultySocket);
  expect(socket, 'its socket is on the bench').toBeDefined();
  await tapAt((socket as { at: Px }).at);
  await expect.poll(seated, { message: 'tapping the socket seats it' }).toBe(whole);
  expect(errors).toEqual([]);
});
