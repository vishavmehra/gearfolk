import { test, expect, type Page } from '@playwright/test';
import { installApiFixture } from './fixture-api';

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

// L3 acceptance (PLAN §5, lane L3): not runnable until touch input lands on the bench. The part and socket locators below are
// placeholders; the L3 owner confirms them when the lane merges. Until then the test is a fixme, not a pass.
test.fixme('L3: tap faulty part, a tray part, then its socket increases the snapped count', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/game.html?debug');
  await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 30_000 });

  type Gf = { debug: { state: () => { build: { seated: number } | null } } };
  const seated = () => page.evaluate(() => (window as unknown as { __gf: Gf }).__gf.debug.state().build?.seated ?? -1);

  const before = await seated();
  await page.getByTestId('faulty-part').tap(); // placeholder selector
  await page.getByTestId('tray-part').first().tap(); // placeholder selector
  await page.getByTestId('socket').first().tap(); // placeholder selector
  await expect.poll(seated).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});
