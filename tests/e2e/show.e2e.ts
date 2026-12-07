import { test, expect, type Page } from '@playwright/test';
import type { Show } from '../../src/shared/show';
import { installApiFixture, installDevvitStub } from './fixture-api';

// Opening night in a real browser: the splash and the game, the clock correction, the realtime path, skipping, reduced motion, and the pictures.
// The server is stubbed: `/api/show` answers a show whose start is measured from the first request, on a server clock that can be skewed from the page's.
// Screenshots go to `E2E_SHOTS` (default test-results/shots); the picture run is slow on purpose (the show lasts 40 s and CSS ignores a fake clock).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const TOP = [
  { name: 'brassfox', snoovatarUrl: 'https://i.example/brassfox.png' },
  { name: 'lampwick', snoovatarUrl: 'https://i.example/lampwick.png' },
  { name: 'tickwalnut' },
  { name: 'cogsworth', snoovatarUrl: 'https://i.example/gone.png' },
  { name: 'springy' },
  { name: 'oilcan_ollie' },
  { name: 'pendulum' },
  { name: 'escapement' },
];
const BUST = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#7fa8a3"/><circle cx="32" cy="25" r="11" fill="#f2e6cf"/><path d="M10 64c2-17 12-23 22-23s20 6 22 23z" fill="#f2e6cf"/></svg>';

/** Answers `/api/show` with a show that begins `startIn` ms after the first request, on a server clock `skew` ms ahead of the page's. */
async function stubShow(page: Page, startIn: number, skew = 0, top = TOP): Promise<{ startedAt: () => number }> {
  let startAt: number | null = null;
  await page.route('**/api/show', async (route) => {
    startAt ??= Date.now() + skew + startIn;
    const show: Show = { season: 1, town: 'Tockton', startAt, top };
    await route.fulfill({ json: { show, now: Date.now() + skew } });
  });
  await page.route('https://i.example/**', async (route) => {
    if (route.request().url().includes('gone')) return route.abort(); // a broken avatar: the monogram must stay
    return route.fulfill({ contentType: 'image/svg+xml', body: BUST });
  });
  return { startedAt: () => (startAt ?? 0) - skew }; // on the page's clock
}

/** What the Devvit host would deliver on the show channel. */
const deliver = (page: Page, show: Show): Promise<void> =>
  page.evaluate(
    (msg) => window.postMessage({ type: 'devvit-message', data: { realtimeEvent: { event: { channel: 'gearfolk_show', data: { msg } } } } }, '*'),
    { type: 'show', show, now: Date.now() }
  );

const SCROLLERS = `(() => [...document.querySelectorAll('*')].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowX + getComputedStyle(el).overflowY)).map((el) => el.tagName + '.' + el.className))()`;
const phaseOf = (page: Page): Promise<string | null> => page.locator('.show').getAttribute('data-phase', { timeout: 1_000 }).catch(() => null);

test.beforeEach(async ({ page }) => {
  await installApiFixture(page, { loggedIn: true });
});

test.describe('on the splash', () => {
  test('starts on the server clock, however slow the page is; a tap skips; Start works again', async ({ page }, info) => {
    const phone = info.project.name === 'phone';
    const host = await installDevvitStub(page);
    await stubShow(page, 2_000, 25_000); // the page's clock is 25 s behind the server's
    await page.goto('/splash.html');
    // A page that trusted its own clock would wait 27 s. This one reads the offset from the answer and starts in about 2.
    await expect(page.locator('.show')).toBeAttached({ timeout: 8_000 });
    await expect.poll(() => phaseOf(page)).toMatch(/^(curtain|house)$/); // the first scene, or the next if the machine is slow
    const skip = await page.locator('.show-skip').boundingBox();
    expect(skip?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(skip?.height ?? 0).toBeGreaterThanOrEqual(44);
    // The button starts focused: its focus ring (3 px, 2 px off) must not be cut by the edge of the show.
    expect(skip?.y ?? 0, 'the ring fits above the button').toBeGreaterThanOrEqual(5);
    expect((skip?.x ?? 0) + (skip?.width ?? 0), 'the ring fits beside the button').toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) - 5);
    expect(await page.evaluate(SCROLLERS), 'no scroll trap while the show is up').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
    // No sound inline: the splash never creates an audio context for the show.
    expect(await page.evaluate(() => document.querySelectorAll('audio').length)).toBe(0);
    // tap anywhere
    if (phone) await page.touchscreen.tap(200, 200);
    else await page.mouse.click(600, 400);
    await expect(page.locator('.show')).toHaveCount(0, { timeout: 3_000 });
    // the Play button works after the show
    const start = page.locator('#start');
    await expect(start).toBeVisible();
    if (phone) await start.tap();
    else await start.click();
    await expect.poll(() => host.expandedTo(), { message: 'Start asks the host to expand to the game' }).toMatch(/\/game\.html$/);
  });

  test('a skipped show does not come back when the page asks again', async ({ page }) => {
    await installDevvitStub(page);
    await stubShow(page, 1_000);
    await page.goto('/splash.html');
    await expect(page.locator('.show')).toBeAttached({ timeout: 6_000 });
    await page.locator('.show-skip').click();
    await expect(page.locator('.show')).toHaveCount(0, { timeout: 3_000 });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // the page wakes and asks again
    await page.waitForTimeout(1_500);
    await expect(page.locator('.show')).toHaveCount(0);
  });

  test('a post opened mid-show joins the scene on stage', async ({ page }) => {
    await installDevvitStub(page);
    await stubShow(page, -26_000); // 26 s in: the bows
    await page.goto('/splash.html');
    await expect(page.locator('.show')).toBeAttached({ timeout: 6_000 });
    await expect.poll(() => phaseOf(page)).toBe('bows');
    const seats = await page.locator('.show-seat').evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
    expect(seats).toEqual(Array(8).fill('1')); // everyone is already in their seat
    await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-splash-joined-bows.png` });
  });

  test('the realtime message on gearfolk_show starts it, with a 15 s lead of silence before', async ({ page }) => {
    const host = await installDevvitStub(page);
    await page.route('**/api/show', (route) => route.fulfill({ json: { show: null, now: Date.now() } }));
    await page.goto('/splash.html');
    await expect.poll(() => host.channels(), { message: 'the splash subscribed to the show channel' }).toContain('gearfolk_show');
    await expect(page.locator('.show')).toHaveCount(0);
    await deliver(page, { season: 4, town: 'Tockton', startAt: Date.now() + 2_000, top: TOP.slice(0, 3) });
    await page.waitForTimeout(1_000);
    await expect(page.locator('.show')).toHaveCount(0); // not before the start
    await expect(page.locator('.show')).toBeAttached({ timeout: 5_000 });
    await expect(page.locator('.show-sub')).toHaveText('Tockton · Season 4');
    await expect(page.locator('.show-seat')).toHaveCount(3);
    await expect(page.locator('.show-card b')).toHaveText('Season 5 begins tomorrow');
  });

  test('reduced motion: parted curtains that never move, the plaque and the audience at once, nothing animating', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installDevvitStub(page);
    await stubShow(page, 1_000);
    await page.goto('/splash.html');
    await expect(page.locator('.show')).toBeAttached({ timeout: 6_000 });
    const state = (): Promise<{ left: string; right: string; seats: string[]; plaque: string; running: number }> =>
      page.evaluate(() => ({
        left: getComputedStyle(document.querySelector('.show-cloth.is-l')!).transform,
        right: getComputedStyle(document.querySelector('.show-cloth.is-r')!).transform,
        seats: [...document.querySelectorAll('.show-seat')].map((el) => getComputedStyle(el).opacity),
        plaque: getComputedStyle(document.querySelector('.show-plaque')!).opacity,
        running: document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target instanceof Element && ((a.effect as KeyframeEffect).target as Element).closest('.show')).length,
      }));
    const first = await state();
    expect(first.seats).toEqual(Array(8).fill('1'));
    expect(first.plaque).toBe('1');
    expect(first.running).toBe(0);
    expect(first.left).not.toBe('none'); // parted: pushed out to the side
    expect(first.left).toMatch(/matrix\(1, 0, 0, 1, -/);
    expect(first.right).toMatch(/matrix\(1, 0, 0, 1, \d/);
    await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-splash-reduced-motion.png` });
    await page.waitForTimeout(500);
    expect(await state()).toEqual(first);
    await page.locator('.show-skip').click();
  });
});

test.describe('in the game', () => {
  test('the expanded game subscribes too, and plays the show over the bench; Skip returns the bench', async ({ page }, info) => {
    test.setTimeout(240_000);
    const host = await installDevvitStub(page);
    await page.route('**/api/show', (route) => route.fulfill({ json: { show: null, now: Date.now() } }));
    await page.goto('/game.html');
    await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 120_000 });
    await expect.poll(() => host.channels()).toContain('gearfolk_show');
    await deliver(page, { season: 1, town: 'Tockton', startAt: Date.now() + 1_500, top: TOP });
    await expect(page.locator('.show')).toBeAttached({ timeout: 6_000 });
    await expect(page.locator('canvas').first()).toBeAttached(); // the 3D view is under the curtain
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-game-curtain.png` });
    await page.locator('.show-skip').click();
    await expect(page.locator('.show')).toHaveCount(0, { timeout: 3_000 });
    await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible();
  });
});

// ---- The pictures ----------------------------------------------------------------------------------------------------

test.describe('pictures', () => {
  const SCENES: [name: string, at: number][] = [
    ['1-curtain-closed', 2.5],
    ['2-audience', 13],
    ['3-curtain-rising', 17.5],
    ['4-curtain-up', 22],
    ['5-bows', 27],
    ['6-closing-card', 38],
  ];

  for (const sized of [{ label: 'inline-320', w: 390, h: 320 }, { label: 'inline-512', w: 390, h: 512 }, { label: 'full', w: 0, h: 0 }]) {
    test(`the splash show, scene by scene (${sized.label})`, async ({ page }, info) => {
      const phone = info.project.name === 'phone';
      test.skip(sized.w !== 0 && !phone, 'the feed card is a phone shape');
      test.setTimeout(120_000);
      if (sized.w) await page.setViewportSize({ width: sized.w, height: sized.h });
      await installDevvitStub(page);
      const show = await stubShow(page, 2_500);
      await page.goto('/splash.html');
      await expect(page.locator('.show')).toBeAttached({ timeout: 10_000 });
      for (const [name, at] of SCENES) {
        const wait = show.startedAt() + at * 1000 - Date.now();
        if (wait > 0) await page.waitForTimeout(wait);
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-splash-${sized.label}-${name}.png` });
      }
      await expect(page.locator('.show')).toHaveCount(0, { timeout: 8_000 });
    });
  }

  test('the game show, scene by scene', async ({ page }, info) => {
    test.setTimeout(300_000);
    await installDevvitStub(page);
    await stubShow(page, 600_000, 0, TOP); // only for the avatar routes: the show itself arrives by realtime below
    await page.route('**/api/show', (route) => route.fulfill({ json: { show: null, now: Date.now() } }));
    await page.goto('/game.html');
    await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 120_000 });
    const startAt = Date.now() + 2_500;
    await deliver(page, { season: 1, town: 'Tockton', startAt, top: TOP });
    await expect(page.locator('.show')).toBeAttached({ timeout: 10_000 });
    for (const [name, at] of SCENES) {
      const wait = startAt + at * 1000 - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-game-${name}.png` });
    }
    await expect(page.locator('.show')).toHaveCount(0, { timeout: 8_000 });
  });
});
