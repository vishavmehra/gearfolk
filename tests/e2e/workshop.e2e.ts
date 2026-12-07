import { test, expect, type Locator, type Page } from '@playwright/test';
import { CONDITIONS, FAIR_WEATHER, FOG_LINE } from '../../src/shared/race/conditions';
import type { ConditionId } from '../../src/shared/race/conditions';
import { installApiFixture, installDevvitStub } from './fixture-api';

// Workshop conditions, end to end: the day's condition is on the splash plaque, the letter and the HUD chip (which explains itself when it is tapped), and the race
// enforces it (the lens refuses a second look under Low lamp; the Helper is off when it is out; Fog hides the symptom). Each day's condition is forced through the
// fixture (`condition`), the machine is the default day's Music Box. Phone (390x844, touch) and desktop (1280x800). Screenshots go to `E2E_SHOTS` as `workshop-<project>-<name>.png`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';

type Gf = { race: { snapshot(): { phase: string; xray: boolean; lampSpent?: boolean; condition?: string; ran?: boolean } } };
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> =>
  page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

const tap = async (page: Page, l: Locator, phone: boolean): Promise<void> => {
  await expect(l).toBeVisible();
  await (phone ? l.tap({ force: true }) : l.click({ force: true })); // the HUD medallions pulse when they are next to press, so they are never "stable"
};

/** Opens the race page, taps through to the first free move, and says whether the coach marks were skipped. */
async function intoRace(page: Page, phone: boolean, shot: (name: string) => Promise<unknown>, letterShot?: string): Promise<void> {
  await page.goto('/game.html?debug');
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });
  if (letterShot) await shot(letterShot);
  await tap(page, begin, phone);
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await tap(page, skip, phone);
}

type Seen = { hints: string[]; notes: Array<{ text: string; x: number; right: number }> };
/**
 * Records every line the hint slip and the chip's note show. The bench is drawn in software here, so a frame can take seconds and the slip's own timer may run out before
 * the test looks; a recorder in the page misses nothing.
 */
const record = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __seen: Seen };
    w.__seen = { hints: [], notes: [] };
    const hint = document.querySelector('.gf-hint');
    const note = document.querySelector<HTMLElement>('.cond-note');
    if (hint) new MutationObserver(() => w.__seen.hints.push(hint.textContent ?? '')).observe(hint, { childList: true, subtree: true, characterData: true });
    if (note)
      new MutationObserver(() => {
        if (note.hidden) return;
        const r = note.getBoundingClientRect();
        w.__seen.notes.push({ text: note.textContent ?? '', x: r.x, right: r.right });
      }).observe(note, { attributes: true, attributeFilter: ['hidden'] });
  });
const seen = (page: Page): Promise<Seen> => page.evaluate(() => (window as unknown as { __seen: Seen }).__seen);

const noHorizontalScroll = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe('workshop conditions: the splash', () => {
  for (const id of ['low_lamp', 'fog'] as ConditionId[]) {
    test(`${id}: the plaque names it, a tap reads what it does, a second tap puts it away`, async ({ page }, info) => {
      const phone = info.project.name === 'phone';
      const def = CONDITIONS[id];
      const errors = watchErrors(page);
      await installApiFixture(page, { loggedIn: true, condition: id });
      await installDevvitStub(page);
      await page.goto('/splash.html');
      const tag = page.locator('#cond');
      await expect(tag).toBeVisible();
      await expect(tag).toContainText(def.name);
      await expect(page.locator('#cond-slip')).toBeHidden();
      if (id === 'fog') await expect(page.locator('#symptom')).toContainText(FOG_LINE);
      expect(await noHorizontalScroll(page), 'the splash does not scroll sideways').toBe(true);
      await page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-splash-${id}.png` });
      await tap(page, tag, phone);
      const slip = page.locator('#cond-slip');
      await expect(slip).toBeVisible();
      await expect(slip).toContainText(def.rule);
      await expect(slip).toContainText(`+${def.bonus} points`);
      await expect(tag).toHaveAttribute('aria-expanded', 'true');
      const box = await slip.boundingBox();
      const view = page.viewportSize();
      expect(box && view && box.x >= 0 && box.x + box.width <= view.width && box.y >= 0 && box.y + box.height <= view.height, 'the slip fits the screen').toBe(true);
      await page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-splash-${id}-slip.png` });
      await tap(page, slip, phone);
      await expect(slip).toBeHidden();
      expect(errors).toEqual([]);
    });
  }

  test('a Monday with no condition shows Fair weather', async ({ page }, info) => {
    await installApiFixture(page, { loggedIn: true, condition: null });
    await installDevvitStub(page);
    await page.goto('/splash.html');
    await expect(page.locator('#cond')).toContainText(FAIR_WEATHER.name);
    await page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-splash-fair.png` });
  });
});

test.describe('workshop conditions: the race', () => {
  test('Low lamp: the letter and the chip name it, the chip explains itself, the lens goes on once and the second look is refused', async ({ page }, info) => {
    test.setTimeout(300_000);
    const phone = info.project.name === 'phone';
    const def = CONDITIONS.low_lamp;
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-${name}.png` });
    await installApiFixture(page, { loggedIn: true, condition: 'low_lamp' });
    await installDevvitStub(page);
    await page.goto('/game.html?debug');
    const plaque = page.locator('.gf-letter .cond-plaque');
    await expect(plaque).toBeVisible({ timeout: 90_000 });
    await expect(plaque).toContainText(def.name);
    await expect(plaque).toContainText(def.rule);
    await expect(plaque).toContainText(`+${def.bonus} points`);
    await shot('letter-low_lamp');
    await tap(page, page.getByRole('button', { name: 'Begin the repair' }), phone);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) await tap(page, skip, phone);

    // the chip in the HUD
    const chip = page.locator('.cond-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toContainText(def.name);
    await expect(page.locator('.cond-note')).toBeHidden();
    await shot('hud-chip-low_lamp');
    await record(page);
    await tap(page, chip, phone);
    await shot('hud-chip-low_lamp-explained'); // as soon as it is up: the note puts itself away after a while
    await expect.poll(async () => (await seen(page)).notes.length, { message: 'the explanation opened' }).toBeGreaterThan(0);
    const [opened] = (await seen(page)).notes;
    expect(opened.text).toContain(def.rule);
    expect(opened.text).toContain(`+${def.bonus} points`);
    const width = page.viewportSize()?.width ?? 0;
    expect(opened.x >= 0 && opened.right <= width, `the explanation fits across the screen (${opened.x}..${opened.right} of ${width})`).toBe(true);
    // a tap on the note, or on the chip, puts it away (the chip's own timer may already have)
    const note = page.locator('.cond-note');
    await tap(page, note, phone).catch(() => undefined); // it may have put itself away already, as it does after a while
    await expect(note).toBeHidden();
    await expect(chip).toHaveAttribute('aria-expanded', 'false');

    // enforced: one look through the lens
    const lens = page.getByRole('button', { name: 'X-ray lens' });
    await expect.poll(() => gf(page, (g) => g.race.snapshot().condition)).toBe('low_lamp');
    await tap(page, lens, phone);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().xray)).toBe(true);
    await tap(page, lens, phone); // put it away
    await expect.poll(() => gf(page, (g) => g.race.snapshot().xray)).toBe(false);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().lampSpent)).toBe(true);
    await expect(lens).toHaveAttribute('aria-disabled', 'true');
    await record(page);
    await tap(page, lens, phone); // a second look: refused, and it says why
    await shot('lamp-spent'); // while the slip is up
    await expect.poll(async () => (await seen(page)).hints.some((t) => t.includes('The lamp is spent')), { message: 'the slip says the lamp is spent' }).toBe(true);
    expect(await gf(page, (g) => g.race.snapshot().xray), 'the lens stayed off').toBe(false);
    expect(errors).toEqual([]);
  });

  test('The helper is out: the Helper is off, and a tap says so', async ({ page }, info) => {
    test.setTimeout(300_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-${name}.png` });
    await installApiFixture(page, { loggedIn: true, condition: 'no_helper' });
    await installDevvitStub(page);
    await intoRace(page, phone, shot, 'letter-no_helper');
    const helper = page.getByRole('button', { name: 'Ask the Helper for a hint' });
    await expect(helper).toHaveAttribute('aria-disabled', 'true');
    await record(page);
    await tap(page, helper, phone);
    await shot('helper-out'); // while the slip is up
    await expect.poll(async () => (await seen(page)).hints.some((t) => t.includes('The Helper is out today')), { message: 'the slip says the Helper is out' }).toBe(true);
    expect(await gf(page, (g) => g.race.snapshot().phase), 'the tap was not a move').toBe('diagnose');
    expect(errors).toEqual([]);
  });

  test('Fog on the glass: the letter keeps the symptom under the fog', async ({ page }, info) => {
    test.setTimeout(300_000);
    const phone = info.project.name === 'phone';
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/workshop-${info.project.name}-${name}.png` });
    await installApiFixture(page, { loggedIn: true, condition: 'fog' });
    await installDevvitStub(page);
    await page.goto('/game.html?debug');
    const noticed = page.locator('.gf-letter .gf-symptom');
    await expect(noticed).toBeVisible({ timeout: 90_000 });
    await expect(noticed).toContainText(FOG_LINE);
    await expect(page.locator('.gf-letter .cond-plaque')).toContainText(CONDITIONS.fog.name);
    await shot('letter-fog');
    await tap(page, page.getByRole('button', { name: 'Begin the repair' }), phone);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
    expect(await gf(page, (g) => g.race.snapshot().ran), 'no Run yet: the fog stays').toBeFalsy();
  });
});
