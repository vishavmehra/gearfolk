import { test, expect, type Page } from '@playwright/test';
import { installApiFixture } from './fixture-api';

// The Settings group on the results sheet. A race has no 3D Pause button (the page's own controls carry everything), so Vibration and Town lights are changed here: open the
// Board, open Settings, tap. The choice is stored under `gearfolk:prefs:v1`, the race session (the one the 3D Pause panel reads) follows it, and it is still there after a reload.
// Screenshots go to `E2E_SHOTS` as `settings-<project>-<state>.png`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const KEY = 'gearfolk:prefs:v1';

type Gf = {
  session: { save: { settings: { vibration: boolean; townLights: string } } };
  ui: { pressables(): Array<{ name: string; active: boolean }> };
};
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> =>
  page.evaluate(
    (src) =>
      new Function('g', `return (${src})(g)`)(
        (window as unknown as { __gf: Gf }).__gf
      ) as T,
    read.toString()
  );

async function openRace(page: Page): Promise<void> {
  await installApiFixture(page, { loggedIn: true });
  await page.goto('/game.html?debug');
  await page.waitForFunction(
    () => Boolean((window as unknown as { __gf?: unknown }).__gf),
    undefined,
    { timeout: 90_000 }
  );
  await page
    .getByRole('button', { name: 'Begin the repair' })
    .click({ timeout: 90_000, force: true });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  await expect
    .poll(() => gf(page, (g) => g.ui.pressables().length > 0), {
      timeout: 60_000,
    })
    .toBe(true);
}

/** Opens the Board sheet and the Settings group in it, and scrolls the group into view. */
async function openSettings(page: Page) {
  await page
    .locator('.gf-top-right')
    .getByRole('button', { name: 'Board' })
    .click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const group = sheet.locator('details.gf-settings');
  await group.locator('summary').click();
  await expect(group).toHaveJSProperty('open', true);
  await group.scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    document.querySelector('.gf-sheet .gf-content')?.scrollTo({ top: 99_999 })
  );
  return { sheet, group };
}

test('Settings on the sheet change Vibration and Town lights, remember them, and a race has no Pause button', async ({
  page,
}, info) => {
  test.setTimeout(480_000); // two boots of the 3D bench (a reload in the middle), in software on a busy machine
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await openRace(page);

  // The 3D Pause panel cannot be opened in a race: no Pause medallion is live.
  expect(
    await gf(page, (g) =>
      g.ui.pressables().some((p) => p.name === 'UI_Pause' && p.active)
    )
  ).toBe(false);

  let { group } = await openSettings(page);
  const vibration = group.getByRole('switch', { name: 'Vibration' });
  const lights = group.getByRole('group', { name: 'Town lights' });
  await expect(vibration).toHaveAttribute('aria-checked', 'true');
  await expect(lights.getByRole('button', { name: 'Auto' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await page.waitForTimeout(400);
  await page.screenshot({
    path: `${SHOTS}/settings-${info.project.name}-open.png`,
  });

  // Every control is a tap target of at least 44 px.
  for (const box of await Promise.all(
    [
      vibration,
      ...['Auto', 'Day', 'Night'].map((n) =>
        lights.getByRole('button', { name: n })
      ),
      group.locator('summary'),
    ].map((l) => l.boundingBox())
  )) {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);
  }

  await vibration.click();
  await lights.getByRole('button', { name: 'Night' }).click();
  await expect(vibration).toHaveAttribute('aria-checked', 'false');
  await expect(lights.getByRole('button', { name: 'Night' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(
    JSON.parse(
      (await page.evaluate((k) => localStorage.getItem(k), KEY)) ?? 'null'
    )
  ).toEqual({ vibration: false, townLights: 'night' });
  // The race session, which the Pause panel and the buzz read, holds the same two values.
  expect(
    await gf(page, (g) => ({
      v: g.session.save.settings.vibration,
      t: g.session.save.settings.townLights,
    }))
  ).toEqual({ v: false, t: 'night' });
  await page.screenshot({
    path: `${SHOTS}/settings-${info.project.name}-changed.png`,
  });

  // Keyboard: Tab reaches the choices and Space presses one.
  await lights.getByRole('button', { name: 'Day' }).focus();
  await page.keyboard.press('Space');
  await expect(lights.getByRole('button', { name: 'Day' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await page.screenshot({
    path: `${SHOTS}/settings-${info.project.name}-focus.png`,
  });

  // Still there after a reload, and the session starts from it.
  await page.reload();
  await page.waitForFunction(
    () => Boolean((window as unknown as { __gf?: unknown }).__gf),
    undefined,
    { timeout: 90_000 }
  );
  await page
    .getByRole('button', { name: 'Begin the repair' })
    .click({ timeout: 90_000, force: true });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  expect(
    await gf(page, (g) => ({
      v: g.session.save.settings.vibration,
      t: g.session.save.settings.townLights,
    }))
  ).toEqual({ v: false, t: 'day' });
  ({ group } = await openSettings(page));
  await expect(
    group.getByRole('switch', { name: 'Vibration' })
  ).toHaveAttribute('aria-checked', 'false');
  await expect(
    group
      .getByRole('group', { name: 'Town lights' })
      .getByRole('button', { name: 'Day' })
  ).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
