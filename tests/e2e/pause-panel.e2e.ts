import { test, expect, type Page } from '@playwright/test';
import { installApiFixture } from './fixture-api';

// The pause panel's rows. A race has no Pause button (the page's own controls carry everything), so the panel is opened through the `?debug` hook: the session's pause,
// the way the full game opens it. The new rows (Vibration, Town lights) are on it, answer a press, and are saved. Screenshots go to `E2E_SHOTS` as `pause-<project>.png`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';

interface Press {
  name: string;
  active: boolean;
  object: { dispatchEvent(e: { type: string; object: unknown }): void };
}
type Gf = {
  session: { pause(): boolean; save: { settings: { vibration: boolean; townLights: string } } };
  ui: { pressables(): Press[]; onModeChange(mode?: string): void };
};
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> => page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

test('the pause panel has a Vibration row and a Town lights row that answer a press', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await installApiFixture(page, { loggedIn: true });
  await page.goto('/game.html?debug');
  await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 90_000 });
  await page.getByRole('button', { name: 'Begin the repair' }).click({ timeout: 90_000, force: true });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  await expect.poll(() => gf(page, (g) => g.ui.pressables().length > 0), { timeout: 60_000 }).toBe(true);

  expect(await gf(page, (g) => g.session.pause() && (g.ui.onModeChange('pause'), true))).toBe(true);
  await expect.poll(() => gf(page, (g) => g.ui.pressables().filter((p) => p.active).map((p) => p.name).sort())).toEqual(expect.arrayContaining(['UI_Toggle_vibration', 'UI_Toggle_townLights']));
  await page.waitForTimeout(2_000); // the panel's paint
  await page.screenshot({ path: `${SHOTS}/pause-${info.project.name}.png` });

  const click = (name: string): Promise<boolean> =>
    page.evaluate((n) => {
      const g = (window as unknown as { __gf: Gf }).__gf;
      const target = g.ui.pressables().find((p) => p.name === n);
      target?.object.dispatchEvent({ type: 'click', object: target.object });
      return target?.active === true;
    }, name);

  expect(await gf(page, (g) => g.session.save.settings.vibration)).toBe(true);
  expect(await click('UI_Toggle_vibration')).toBe(true);
  expect(await gf(page, (g) => g.session.save.settings.vibration)).toBe(false);
  expect(await gf(page, (g) => g.session.save.settings.townLights)).toBe('auto');
  expect(await click('UI_Toggle_townLights')).toBe(true);
  expect(await gf(page, (g) => g.session.save.settings.townLights)).toBe('day');
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `${SHOTS}/pause-${info.project.name}-changed.png` });
  expect(errors).toEqual([]);
});
