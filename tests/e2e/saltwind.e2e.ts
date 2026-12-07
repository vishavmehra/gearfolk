import { test, expect, type Page } from '@playwright/test';
import { SALTWIND_LETTERS } from '../../src/shared/content/saltwind-letters';
import { challengeOf, DEFAULT_DAY, fixPartOf, installApiFixture, installDevvitStub } from './fixture-api';

// Saltwind (P2 "more towns"): a subreddit that hosts the harbour town sees its name on the splash, in the letter and over the town view, and the town view is
// the harbour. The fixture serves `settings.town = 'saltwind'`; Saltwind has no machine of its own in this build, so the day's machine is Tockton's and only the
// copy and the town are Saltwind's. Phone (390x844, touch) and desktop (1280x800). Pictures go to `E2E_SHOTS` (default test-results/shots).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const winchSlow = SALTWIND_LETTERS.find((l) => l.machine === 'winch' && l.tone === 'slow');
const challenge = challengeOf(DEFAULT_DAY);
const fix = fixPartOf(challenge);
const socket = challenge.faultySocket;

type Gf = {
  probe: { sockets(): Array<{ id: string; occupant: string | null }> };
  touch: { perform(body: Record<string, unknown>): boolean };
  race: { snapshot(): { phase: string; townPhase?: string }; leaveTown(): void };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test('the splash names Saltwind and keeps the brand', async ({ page }, info) => {
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, town: 'saltwind' });
  await installDevvitStub(page);
  await page.goto('/splash.html');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('body')).toContainText('Saltwind');
  await expect(page.locator('body')).not.toContainText('Tockton');
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-saltwind-splash.png` });
  expect(errors).toEqual([]);
});

test('the letter is a Saltwind one, and the finished card opens the harbour town', async ({ page }, info) => {
  test.setTimeout(480_000);
  const phone = info.project.name === 'phone';
  const press = (name: string | RegExp) => (phone ? page.getByRole('button', { name }).tap({ force: true }) : page.getByRole('button', { name }).click({ force: true }));
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, town: 'saltwind' });
  await installDevvitStub(page);
  await page.goto('/game.html?debug');
  await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
  expect(winchSlow).toBeDefined();
  await expect(page.getByText(winchSlow?.message ?? '')).toBeVisible();
  await expect(page.locator('.gf-letter .gf-eyebrow')).toContainText('of Saltwind');
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-saltwind-letter.png` });

  // Repair through the executor, run, finish: the card's town tile names the town.
  await press('Begin the repair');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click({ force: true });
  await page.waitForTimeout(2_000);
  const occupant = (): Promise<string | null | undefined> => gf(page, (g, s) => g.probe.sockets().find((x) => x.id === s)?.occupant, socket);
  expect(await gf(page, (g, a) => g.touch.perform({ kind: 'pull', partId: a.bad, socket: a.socket }), { bad: challenge.faultyPartId, socket })).toBe(true);
  await expect.poll(occupant).toBeNull();
  await page.waitForTimeout(800);
  expect(await gf(page, (g, a) => g.touch.perform({ kind: 'seat', partId: a.fix, socket: a.socket }), { fix, socket })).toBe(true);
  await expect.poll(occupant).toBe(fix);
  for (let i = 0; i < 8; i++) await gf(page, (g) => g.touch.perform({ kind: 'wind', units: 1 }));
  await press('Run the machine');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000 }).toBe('runsTrue');
  await press('Finish and send your time');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 30_000 }).toBe('finished');
  await expect(page.getByRole('button', { name: /^See Saltwind/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^See Tockton/ })).toHaveCount(0);

  await press(/^See Saltwind/);
  await expect.poll(() => gf(page, (g) => g.race.snapshot().townPhase), { timeout: 60_000 }).toBe('open');
  await expect(page.getByText('Saltwind, awake')).toBeVisible();
  await page.waitForTimeout(500 + 3_000); // the Lantern Pier's ripple starts, then runs
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-saltwind-town.png` });
  const hide = await page.addStyleTag({ content: 'body > *:not(#scene-container) { visibility: hidden !important; }' });
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-saltwind-town-scene.png` });
  await hide.evaluate((el) => (el as unknown as { remove(): void }).remove());
  await gf(page, (g) => g.race.leaveTown());
  expect((await gf(page, (g) => g.race.snapshot())).townPhase).toBe('closed');
  expect(errors).toEqual([]);
});
