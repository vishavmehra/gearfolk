import { test, expect, type Page } from '@playwright/test';
import { PREVIEW_NOTE } from '../../src/client/splash/format';
import { installApiFixture, installDevvitStub } from './fixture-api';

// A moderator's Grand Build preview post, on the inline card: it says Preview and practice-only, plainly, wherever the player looks; it offers no Sharp Eye (there is
// no one faulty part), shows no day number or old date, and the Start medallion is still a 44 px tap target. Phone (390x844, touch) and desktop (1280x800).
// Screenshots go to `E2E_SHOTS` as `preview-<project>-splash.png`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test('the splash of a Grand Build preview says Preview and practice only, and keeps the Start tap', async ({ page }, info) => {
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, preview: true });
  await installDevvitStub(page);
  await page.goto('/splash.html');

  await expect(page.locator('#stamp-label')).toHaveText('Grand Build · Preview');
  await expect(page.locator('#day')).toHaveText('Grand Build · Preview');
  await expect(page.locator('#note')).toHaveText(PREVIEW_NOTE);
  await expect(page.locator('#live-text')).toHaveText('A preview: nobody races this one.');
  await expect(page.locator('#start')).toHaveAttribute('aria-label', 'Try the Grand Build (preview, not ranked)');
  await expect(page.locator('#symptom')).not.toContainText(/Jan/); // no old date for a post that has no real day
  await expect(page.locator('.sharp-tab')).toBeHidden(); // no Sharp Eye on a Grand Build
  const box = await page.locator('#start').boundingBox();
  expect(box && box.width >= 44 && box.height >= 44, 'the Start medallion is a 44 px target').toBe(true);
  await page.screenshot({ path: `${SHOTS}/preview-${info.project.name}-splash.png` });
  expect(errors).toEqual([]);
});

test('an ordinary Grand Build Sunday does not say Preview', async ({ page }) => {
  await installApiFixture(page, { loggedIn: true, grand: true });
  await installDevvitStub(page);
  await page.goto('/splash.html');
  await expect(page.locator('#stamp-label')).toHaveText('Grand Build Sunday');
  await expect(page.locator('#note')).not.toContainText('Preview');
});
