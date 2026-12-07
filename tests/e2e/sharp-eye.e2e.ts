import { test, expect, type Locator, type Page } from '@playwright/test';
import { checkBuild } from '../../src/shared/race';
import { sharpEyeOptions } from '../../src/shared/race/sharp-eye';
import type { Command, FinishRequest } from '../../src/shared/api';
import { socketLabel } from '../../src/client/ui/format';
import { challengeOf, DEFAULT_DAY, installApiFixture, installDevvitStub } from './fixture-api';

// Sharp Eye on the real built pages, with the /api stubbed by tests/e2e/fixture-api.ts (a small state machine: a guess locks, Start shuts the guess, Finish reveals it).
// The inline card at the two feed heights on a phone (390x320 and 390x512) and at a desktop feed width; then a whole run: guess, Start, repair, Finish, and the reveal on
// the score card and back on the card. Screenshots go to `E2E_SHOTS` (default test-results/shots). Phone and real-Reddit behaviour is not what this proves: it is the layout and the flow.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const options = sharpEyeOptions(challenge) ?? [];
const answerLabel = socketLabel(challenge.faultySocket);
const wrongLabel = socketLabel(options.find((o) => o.id !== challenge.faultySocket)?.id ?? '');
const fixPart = challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId;

/** Elements that scroll: the inline feed view must have none (a scroll trap steals the feed's own scroll). */
const SCROLLERS = `(() => [...document.querySelectorAll('*')].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowX + getComputedStyle(el).overflowY)).map((el) => el.tagName + '.' + el.className))()`;

type Box = { x: number; y: number; width: number; height: number };
const box = async (l: Locator): Promise<Box> => {
  const b = await l.boundingBox();
  expect(b, 'the element has a box').not.toBeNull();
  return b as Box;
};
const inside = (inner: Box, outer: Box, slack = 1): boolean => inner.x >= outer.x - slack && inner.y >= outer.y - slack && inner.x + inner.width <= outer.x + outer.width + slack && inner.y + inner.height <= outer.y + outer.height + slack;
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The inline frames under test: the phone feed card at both heights, the desktop feed card. */
const FRAMES = [
  { project: 'phone', width: 390, height: 320 },
  { project: 'phone', width: 390, height: 512 },
  { project: 'desktop', width: 720, height: 512 },
] as const;

/** A finger or a mouse, by the project: a real pointer event. `force` is for a control that says aria-disabled on purpose (a locked chip) and must still be tapped to prove it does nothing. */
const press = async (page: Page, l: Locator, force = false): Promise<void> => {
  await expect(l).toBeVisible();
  const touch = await page.evaluate(() => 'ontouchstart' in window);
  await (touch ? l.tap({ force }) : l.click({ force }));
};

test.describe('Sharp Eye on the inline card', () => {
  for (const frame of FRAMES) {
    test(`${frame.width}x${frame.height}: guess by taps, see it locked, and the card around it does not move`, async ({ page }, info) => {
      test.skip(info.project.name !== frame.project, `a ${frame.project} frame`);
      test.setTimeout(120_000); // two pages and a dozen taps: a loaded machine runs them several times slower
      const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${frame.width}x${frame.height}-sharp-${name}.png` });
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));

      // The card without Sharp Eye (the server says it is off): where everything sits.
      const plain = await page.context().newPage();
      await plain.setViewportSize({ width: frame.width, height: frame.height });
      await installApiFixture(plain, { loggedIn: true });
      await installDevvitStub(plain);
      await plain.goto('/splash.html');
      await expect(plain.locator('#start')).toBeVisible();
      await plain.waitForTimeout(1_000);
      const rest = { start: await box(plain.locator('#start')), letter: await box(plain.locator('#letter')), live: await box(plain.locator('#live')), stage: await box(plain.locator('#stage')) };
      await expect(plain.locator('.sharp-tab')).toBeHidden();
      await plain.close();

      const api = await installApiFixture(page, { loggedIn: true, sharpEye: 'open' });
      await installDevvitStub(page);
      await page.setViewportSize({ width: frame.width, height: frame.height });
      await page.goto('/splash.html');
      const tab = page.locator('.sharp-tab');
      await expect(tab).toBeVisible();
      await expect(tab).toContainText('Make a guess');
      await page.waitForTimeout(1_000);
      await shot('1-before');

      // The card is where it was: Sharp Eye added a tab inside the window and took no row from the grid.
      for (const [name, el] of [['start', '#start'], ['letter', '#letter'], ['live', '#live'], ['stage', '#stage']] as const) {
        const now = await box(page.locator(el));
        for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(now[k] - rest[name][k]), `${name}.${k} did not move`).toBeLessThanOrEqual(1);
      }
      expect((await box(page.locator('#start'))).y + (await box(page.locator('#start'))).height, 'Start is inside the card').toBeLessThanOrEqual(frame.height);
      const tabBox = await box(tab);
      expect(tabBox.height, 'a thumb-sized tab').toBeGreaterThanOrEqual(44);
      expect(inside(tabBox, await box(page.locator('#stage'))), 'the tab is inside the machine window').toBe(true);
      // Every day carries the workshop plaque (Fair weather on a Monday): it shares the window's corner with the tab and may not cover it.
      const condBox = await box(page.locator('#cond'));
      expect(overlaps(condBox, tabBox), 'the workshop plaque and the tab do not overlap').toBe(false);
      expect(inside(condBox, await box(page.locator('#stage'))), 'the plaque is inside the machine window').toBe(true);
      expect(await page.evaluate(SCROLLERS)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);

      // Tap the tab: the chooser covers the card, four chips, every target 44 px.
      await press(page, tab);
      const chooser = page.locator('.sharp-card');
      await expect(chooser).toBeVisible();
      const cardBox = await box(chooser);
      expect(cardBox.y, 'the chooser starts inside the card').toBeGreaterThanOrEqual(0);
      expect(cardBox.y + cardBox.height, 'and ends inside it').toBeLessThanOrEqual(frame.height);
      await expect(page.locator('.sharp-chip')).toHaveCount(4);
      for (const c of await page.locator('.sharp-chip').all()) {
        const b = await box(c);
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(inside(b, cardBox)).toBe(true);
      }
      for (const control of [page.locator('.sharp-x'), page.locator('.sharp-go')]) expect((await box(control)).height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(SCROLLERS)).toEqual([]);
      await shot('2-chooser');

      // Pick the faulty part (the reveal will show a win) and lock it in.
      await press(page, page.getByRole('button', { name: answerLabel, exact: true }));
      await expect(page.getByRole('button', { name: answerLabel, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await shot('3-picked');
      await press(page, page.locator('.sharp-go'));
      await expect(tab).toContainText('Your call: ' + answerLabel);
      expect(api.bodies<{ pick: string }>('POST /api/sharp-eye')).toEqual([{ pick: challenge.faultySocket }]);
      await expect(page.locator('.sharp-go')).toBeHidden();
      await shot('4-locked-chooser');
      expect(await page.evaluate(() => document.body.innerHTML.includes('is-answer')), 'the page does not say which part is faulty yet').toBe(false);

      // A locked guess cannot be changed by tapping another chip.
      await press(page, page.getByRole('button', { name: wrongLabel, exact: true }), true);
      await expect(page.getByRole('button', { name: answerLabel, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: wrongLabel, exact: true })).toHaveAttribute('aria-pressed', 'false');
      await press(page, page.locator('.sharp-x'));
      await expect(page.locator('.sharp')).toBeHidden();
      await page.waitForTimeout(300);
      await shot('5-locked-card');
      expect(api.bodies('POST /api/sharp-eye')).toHaveLength(1);

      // It is still locked after a reload (the server holds the guess), and Start works as ever.
      await page.reload();
      await expect(page.locator('.sharp-tab')).toContainText('Your call: ' + answerLabel);
      expect(errors).toEqual([]);
    });
  }

  test('a day with a stamp keeps the stamp and the tab apart (Saboteur Saturday on the short card)', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the feed card is a phone shape');
    await installApiFixture(page, { loggedIn: true, sharpEye: 'open', saboteur: 'mirabelle_the_long_named' });
    await installDevvitStub(page);
    await page.setViewportSize({ width: 390, height: 320 });
    await page.goto('/splash.html');
    await expect(page.locator('.sharp-tab')).toBeVisible();
    await expect(page.locator('.stamp')).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-390x320-sharp-stamp.png` });
    expect(overlaps(await box(page.locator('.stamp')), await box(page.locator('.sharp-tab'))), 'the stamp and the tab do not overlap').toBe(false);
    expect(overlaps(await box(page.locator('.stamp')), await box(page.locator('#cond'))), 'the stamp and the workshop plaque do not overlap').toBe(false);
    expect(overlaps(await box(page.locator('#cond')), await box(page.locator('.sharp-tab'))), 'the plaque and the tab do not overlap').toBe(false);
    expect(inside(await box(page.locator('.stamp-credit')), await box(page.locator('.stamp'))), 'the designer name is clipped inside the stamp, not spilled under the tab').toBe(true);
  });

  test('a closed day shows the answer and the crowd to a viewer who never guessed', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the feed card is a phone shape');
    await installApiFixture(page, { loggedIn: true, sharpEye: 'closed' });
    await installDevvitStub(page);
    await page.setViewportSize({ width: 390, height: 512 });
    await page.goto('/splash.html');
    const tab = page.locator('.sharp-tab');
    await expect(tab).toContainText('It was the ' + answerLabel.toLowerCase());
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-390x512-sharp-closed.png` });
    await press(page, tab);
    await expect(page.locator('.sharp-note')).toContainText('41% called it');
    await expect(page.locator('.sharp-chip.is-answer .sharp-name')).toHaveText(answerLabel);
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-390x512-sharp-closed-chooser.png` });
  });
});

// ---- A whole run: guess on the card, Start, repair, Finish, the reveal on the score card and back on the card -----------------

type Px = { x: number; y: number };
type Gf = {
  probe: {
    parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>;
    sockets(): Array<{ id: string; occupant: string | null; at: Px }>;
  };
  touch: { selected(): string | null };
  race: { snapshot(): { phase: string; xray: boolean; canFinish: boolean; ranked: boolean; elapsedMs: number }; actions(): Command[] };
  state(): { windUnits: number };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

test('guess, start, repair, finish: the reveal shows on the score card and back on the card', async ({ page }, info) => {
  test.setTimeout(480_000); // software GL: the bench draws slowly
  const phone = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-sharp-run-${name}.png` });
  const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const hit = async (l: Locator): Promise<void> => {
    await expect(l).toBeVisible();
    await (phone ? l.tap({ force: true }) : l.click({ force: true }));
  };
  const still = async (): Promise<void> => {
    let last = '';
    await expect
      .poll(async () => {
        const now = JSON.stringify(await gf(page, (g) => g.probe.parts().map((p) => p.at)));
        const same = now === last;
        last = now;
        return same;
      }, { timeout: 60_000, intervals: [400] }) // a loaded machine draws the desktop bench slowly
      .toBe(true);
  };
  const partAt = async (find: (p: Awaited<ReturnType<Gf['probe']['parts']>>[number]) => boolean): Promise<Px> => {
    const found = (await gf(page, (g) => g.probe.parts())).find(find);
    expect(found, 'the part is on the bench').toBeDefined();
    return (found as { at: Px }).at;
  };

  const api = await installApiFixture(page, { loggedIn: true, sharpEye: 'open' });
  const host = await installDevvitStub(page);
  expect(fixPart).toBeDefined();

  // ---- on the card: guess the faulty part -------------------------------------------------------------------------------
  await page.setViewportSize(phone ? { width: 390, height: 320 } : { width: 720, height: 512 });
  await page.goto('/splash.html');
  await hit(page.locator('.sharp-tab'));
  await hit(page.getByRole('button', { name: answerLabel, exact: true }));
  await hit(page.locator('.sharp-go'));
  await expect(page.locator('.sharp-tab')).toContainText('Your call: ' + answerLabel);
  await hit(page.locator('.sharp-x'));
  await hit(page.locator('#start'));
  await expect.poll(() => host.expandedTo()).toMatch(/\/game\.html$/);
  const entry = await host.expandedTo();

  // ---- the game: Begin, X-ray, pull, seat, wind, Run, Finish ---------------------------------------------------------------------
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await page.goto(`${entry}?debug`);
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });
  await hit(begin);
  await expect.poll(() => gf(page, (g) => g.race.snapshot().ranked), { message: 'the server stamped the start: a ranked run' }).toBe(true);
  expect(api.bodies('POST /api/race/start')).toHaveLength(1);
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await hit(skip);
  await still();
  await hit(page.getByRole('button', { name: 'X-ray lens' }));
  await expect.poll(() => gf(page, (g) => g.race.snapshot().xray)).toBe(true);
  await tapAt(await partAt((p) => p.socket === challenge.faultySocket && p.partId === challenge.faultyPartId));
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('fixing');
  await still();
  await tapAt(await partAt((p) => p.socket === null && p.partId === fixPart));
  await expect.poll(() => gf(page, (g) => g.touch.selected())).toBe(fixPart);
  const socketAt = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === challenge.faultySocket);
  await tapAt((socketAt as { at: Px }).at);
  await expect.poll(() => gf(page, (g, a) => g.probe.parts().some((p) => p.socket === a.socket && p.partId !== a.faulty), { socket: challenge.faultySocket, faulty: challenge.faultyPartId })).toBe(true);
  await still();
  const key = await partAt((p) => p.partId.startsWith('winding_key') && p.socket !== null);
  for (let i = 0; i < 8; i++) {
    await tapAt(key);
    await expect.poll(() => gf(page, (g) => g.state().windUnits)).toBe(i + 1);
  }
  await hit(page.getByRole('button', { name: 'Run the machine' }));
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().canFinish)).toBe(true);
  await hit(page.getByRole('button', { name: 'Finish and send your time' }));
  await expect(page.locator('#gf-sheet-title')).toHaveText('Repaired', { timeout: 20_000 });
  expect((api.bodies<FinishRequest>('POST /api/race/finish')[0] as FinishRequest).build).toEqual({ [challenge.faultySocket]: fixPart });

  // ---- the reveal on the score card ------------------------------------------------------------------------------------------
  const rows = page.locator('.gf-rows:not(.gf-rows--pending) > li');
  await expect(rows.filter({ hasText: 'Sharp Eye' }).first()).toContainText('40');
  await expect(page.getByText('Sharp Eye: you called it.')).toBeVisible();
  await expect(page.locator('.gf-total strong')).toHaveText('750'); // the fixture's card is 710, and the call adds 40
  await shot('1-score-card');

  // ---- back on the card: the same call, now revealed ---------------------------------------------------------------------------
  await page.setViewportSize(phone ? { width: 390, height: 320 } : { width: 720, height: 512 });
  await page.goto('/splash.html');
  const tab = page.locator('.sharp-tab');
  await expect(tab).toContainText('Sharp Eye: you called it');
  await expect(tab).toContainText('+40 points');
  await page.waitForTimeout(800);
  await shot('2-card-revealed');
  await hit(tab);
  await expect(page.locator('.sharp-chip.is-answer .sharp-name')).toHaveText(answerLabel);
  await shot('3-chooser-revealed');
  expect(errors).toEqual([]);
});
