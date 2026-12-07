import { test, expect } from '@playwright/test';
import { installApiFixture, installDevvitStub } from './fixture-api';

// The screens a feed visitor and a logged-out player see, for the eye and for the layout rules: the inline splash at both feed heights, and the signed-out game.
// Screenshots go to `E2E_SHOTS` (default test-results/shots). The full race, phase by phase, is race.e2e.ts.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';

/** Elements that scroll: the inline feed view must have none (a scroll trap steals the feed's own scroll). */
const SCROLLERS = `(() => [...document.querySelectorAll('*')].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowX + getComputedStyle(el).overflowY)).map((el) => el.tagName + '.' + el.className))()`;

test.describe('the splash in the feed', () => {
  for (const height of [320, 512]) {
    test(`inline at 390x${height}: everything fits, Start is a full-size tap target, nothing scrolls`, async ({ page }, info) => {
      test.skip(info.project.name !== 'phone', 'the feed card is a phone shape');
      await installApiFixture(page, { loggedIn: true });
      await installDevvitStub(page);
      await page.setViewportSize({ width: 390, height });
      await page.goto('/splash.html');
      const start = page.locator('#start');
      await expect(start).toBeVisible();
      await page.waitForTimeout(1_500); // the day's video and the live line settle
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-splash-390x${height}.png` });
      const box = await start.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.y ?? 0) + (box?.height ?? 0), 'Start is inside the card').toBeLessThanOrEqual(height);
      expect(await page.evaluate(SCROLLERS)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), 'the page is no taller than the card').toBe(true);
    });
  }
});

test('signed out: the splash asks for no login to look, and the game says it is practice', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await installApiFixture(page, { loggedIn: false });
  await installDevvitStub(page);
  await page.goto('/splash.html');
  await expect(page.locator('h1').first()).toBeVisible();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-signedout-splash.png` });
  await page.goto('/game.html');
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });
  await begin.click({ force: true });
  await expect(page.getByText(/Signed out/)).toBeVisible();
  await expect(page.locator('.gf-chip:not(.gf-chip--par)')).toHaveText('Practice');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-signedout-game.png` });
  expect(errors).toEqual([]);
});

/** Every control a thumb must hit: the visible buttons, tabs and links, with their size. */
const TARGETS = `(() => [...document.querySelectorAll('button, [role=tab], a[href]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }).map((el) => { const r = el.getBoundingClientRect(); return { name: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }))()`;

test('on a phone every control is a 44px target, at the letter and on the bench', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'thumbs');
  test.setTimeout(180_000);
  await installApiFixture(page, { loggedIn: false });
  await installDevvitStub(page);
  await page.goto('/game.html');
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });
  const small = async (): Promise<string[]> => ((await page.evaluate(TARGETS)) as Array<{ name: string; w: number; h: number }>).filter((t) => t.w < 44 || t.h < 44).map((t) => `${t.name} ${t.w}x${t.h}`);
  expect(await small(), 'at the letter').toEqual([]);
  await begin.click({ force: true });
  await expect(page.getByText(/Signed out/)).toBeVisible();
  expect(await small(), 'on the bench').toEqual([]);
});
