import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApiFixture } from './fixture-api';

// The repair checklist, in a real browser: the full-screen sheet opens from the HUD's Checklist plaque and from a tap on the 3D scroll on the bench, a tap on a step crosses it
// off (a second tap takes the line back), what is crossed is kept in one small localStorage key and is still crossed after a reload, and none of it touches the race
// (the phase does not move). Phone (390x844, touch) and desktop (1280x800, mouse). Screenshots go to `E2E_SHOTS` (default test-results/shots).
//
// The 3D scroll is not drawn on a phone held upright: the machine must fill that screen (the HUD plaque is the way in there), so the scroll tap is tried on desktop and on a phone
// on its side (844x390).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const KEY = 'gearfolk:checklist:v1';
const SCROLL = 'UI_Checklist';
const MIN_PX = 44;

type Px = { x: number; y: number };
type Gf = { probe: { plaques(): Array<{ name: string; active: boolean; at: Px }> }; race: { snapshot(): { phase: string } } };
/** Reads the page's `?debug` handle: `read` runs in the page (it is sent as source, so it may use `g` only, no variables of the test). */
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> => page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** The letter's Begin button, then past the coach marks: the bench with the race running. */
async function toTheBench(page: Page, begin: string): Promise<void> {
  await page.goto('/game.html?debug');
  await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 90_000 });
  await page.getByRole('button', { name: begin }).click({ timeout: 90_000, force: true });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).not.toBe('loading');
  await page.waitForTimeout(1_500); // the bench settles
}

const sheet = (page: Page): Locator => page.getByRole('dialog', { name: /checklist/i });
const steps = (page: Page): Locator => sheet(page).getByRole('checkbox');
const count = (page: Page): Locator => sheet(page).locator('.gf-ck-count-text');

test.describe('the repair checklist', () => {
  test('the Checklist plaque opens a full-screen sheet; crossed steps survive a reload', async ({ page }, info) => {
    test.setTimeout(720_000); // software GL: every action waits for a slow frame, and the page is loaded twice
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const press = async (l: Locator): Promise<void> => {
      await expect(l).toBeVisible();
      await (phone ? l.tap() : l.click());
    };
    await installApiFixture(page, { loggedIn: true });
    await toTheBench(page, 'Begin the repair');
    const phase = await gf(page, (g) => g.race.snapshot().phase);

    // ---- the plaque beside Letter and Board; a 44 px target
    const plaque = page.getByRole('button', { name: 'Checklist', exact: true });
    await expect(plaque).toBeVisible();
    const small = await plaque.boundingBox();
    expect(small?.width ?? 0).toBeGreaterThanOrEqual(MIN_PX);
    expect(small?.height ?? 0).toBeGreaterThanOrEqual(MIN_PX);
    await shot('1-bench');

    // ---- open: the sheet covers the screen
    await press(plaque);
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page)).toBeFocused();
    const view = page.viewportSize() as { width: number; height: number };
    const sheetBox = (await sheet(page).boundingBox()) as { x: number; y: number; width: number; height: number };
    expect(sheetBox.height, 'the sheet fills the screen from top to bottom').toBeGreaterThanOrEqual(view.height * 0.85);
    expect(sheetBox.width, 'and takes the width (a phone: edge to edge; a desk: a broad sheet)').toBeGreaterThanOrEqual(Math.min(view.width * 0.9, 900));
    await expect(steps(page)).toHaveCount(7);
    await expect(count(page)).toHaveText('0 of 7 done');
    await expect(sheet(page)).toContainText('Wind the key and press Run');
    const close = await sheet(page).getByRole('button', { name: 'Close the checklist' }).boundingBox();
    expect(close?.width ?? 0).toBeGreaterThanOrEqual(MIN_PX);
    expect(close?.height ?? 0).toBeGreaterThanOrEqual(MIN_PX);
    for (const i of [0, 1, 2, 3, 4, 5, 6]) {
      const row = await steps(page).nth(i).boundingBox();
      expect(row?.height ?? 0, `step ${i + 1} is a tall target`).toBeGreaterThanOrEqual(MIN_PX);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), 'the page itself does not scroll').toBe(true);

    // ---- cross two steps, take one back, cross it again
    await press(steps(page).nth(0));
    await press(steps(page).nth(2));
    await expect(steps(page).nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(steps(page).nth(1)).toHaveAttribute('aria-checked', 'false');
    await expect(steps(page).nth(2)).toHaveAttribute('aria-checked', 'true');
    await expect(count(page)).toHaveText('2 of 7 done');
    await press(steps(page).nth(2));
    await expect(count(page)).toHaveText('1 of 7 done');
    await press(steps(page).nth(2));
    await expect(count(page)).toHaveText('2 of 7 done');
    await page.waitForTimeout(900); // the strike line finishes drawing
    await shot('2-sheet-crossed');
    const kept = await page.evaluate((k) => localStorage.getItem(k), KEY);
    expect(JSON.parse(kept as string)).toMatchObject({ v: 1 });
    expect(Object.values(JSON.parse(kept as string).days as Record<string, string[]>)[0]).toEqual(['read', 'xray']);

    // ---- Escape closes it and gives the focus back; the race did not move
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(plaque).toBeFocused();
    expect(await gf(page, (g) => g.race.snapshot().phase), 'opening and closing the checklist leaves the race as it was').toBe(phase);

    // ---- reload: the two crossed steps are still crossed
    await toTheBench(page, 'Begin the repair');
    await press(page.getByRole('button', { name: 'Checklist', exact: true }));
    await expect(steps(page)).toHaveCount(7);
    await expect(steps(page).nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(steps(page).nth(1)).toHaveAttribute('aria-checked', 'false');
    await expect(steps(page).nth(2)).toHaveAttribute('aria-checked', 'true');
    await expect(count(page)).toHaveText('2 of 7 done');
    await press(sheet(page).getByRole('button', { name: 'Back to the bench' }));
    await expect(sheet(page)).toBeHidden();

    if (phone) {
      const scroll = (await gf(page, (g) => g.probe.plaques())).find((p) => p.name === SCROLL);
      expect(scroll?.active ?? false, 'the 3D scroll is not drawn on a phone held upright: the plaque is the way in').toBe(false);
    }
    expect(errors).toEqual([]);
  });

  test('a tap on the 3D scroll on the bench opens the same sheet', async ({ page }, info) => {
    test.setTimeout(240_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    if (phone) await page.setViewportSize({ width: 844, height: 390 }); // on its side: the scroll is drawn
    await installApiFixture(page, { loggedIn: true });
    await toTheBench(page, 'Begin the repair');
    const phase = await gf(page, (g) => g.race.snapshot().phase);

    await expect.poll(async () => (await gf(page, (g) => g.probe.plaques())).find((p) => p.name === SCROLL)?.active ?? false, { timeout: 30_000 }).toBe(true);
    await page.waitForTimeout(500);
    await shot('3-bench-scroll');
    const scroll = (await gf(page, (g) => g.probe.plaques())).find((p) => p.name === SCROLL) as { at: Px };
    expect(scroll.at.x).toBeGreaterThan(0);
    expect(scroll.at.y).toBeGreaterThan(0);

    // a real pointer event on the canvas where the scroll is
    if (phone) await page.touchscreen.tap(scroll.at.x, scroll.at.y);
    else await page.mouse.click(scroll.at.x, scroll.at.y);
    await expect(sheet(page)).toBeVisible();
    await expect(steps(page)).toHaveCount(7);
    await expect(count(page)).toHaveText('0 of 7 done');
    await (phone ? steps(page).nth(0).tap() : steps(page).nth(0).click());
    await expect(count(page)).toHaveText('1 of 7 done');
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();

    // what the sheet crossed shows on the scroll: its footer counts it
    await page.waitForTimeout(600);
    await shot('4-bench-scroll-crossed');
    expect(await gf(page, (g) => g.race.snapshot().phase), 'a tap on the scroll starts and stops nothing').toBe(phase);
    expect(errors).toEqual([]);
  });

  test('a Grand Build Sunday lists the seven stages', async ({ page }, info) => {
    test.setTimeout(240_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    await installApiFixture(page, { loggedIn: true, grand: true });
    await toTheBench(page, 'Begin the build');
    const plaque = page.getByRole('button', { name: 'Checklist', exact: true });
    await (phone ? plaque.tap() : plaque.click());
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText('Build checklist');
    await expect(steps(page)).toHaveCount(7);
    await expect(steps(page).nth(0)).toContainText('Stage 1: the frame');
    await expect(steps(page).nth(6)).toContainText('Stage 7: the power unit');
    await expect(count(page)).toHaveText('0 of 7 done');
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-5-grand-sheet.png` });
    expect(errors).toEqual([]);
  });
});
