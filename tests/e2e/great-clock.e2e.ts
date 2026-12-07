import { test, expect, type Page } from '@playwright/test';
import type { GreatClock } from '../../src/shared/great-clock';
import { challengeOf, DEFAULT_DAY, fixPartOf, installApiFixture, installDevvitStub } from './fixture-api';

// The Great Clock (lane GC): the splash gauge ("Great Clock: 61 of 75 turns this week"), the score card's "You wound the Great Clock" line, and the town view
// dressed for the week's milestone: bunting, then lanterns, then fireworks. The fixture serves the clock (`greatClock`), so what is checked is the page.
// Phone (390x844, touch) and desktop (1280x800). Pictures go to `E2E_SHOTS` (default test-results/shots): the town at milestones 1 to 3, day and night.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const fix = fixPartOf(challenge);
const socket = challenge.faultySocket;
const clock = (turns: number, milestone: GreatClock['milestone']): GreatClock => ({ week: '2026-W51', turns, goals: [25, 75, 150], milestone });

type Dressing = { milestone: number; meshes: Array<{ geometry: { drawRange: { count: number } } }> };
type Gf = {
  probe: { sockets(): Array<{ id: string; occupant: string | null }> };
  touch: { perform(body: Record<string, unknown>): boolean };
  race: { snapshot(): { phase: string; townPhase?: string }; leaveTown(): void };
  town: { open(view: { awake: string[]; ripple: string | null; night: boolean; greatClock?: number }): Promise<void>; runtime(): { setNight(on: boolean, instant?: boolean): void; setGreatClock(m: number, reduced?: boolean): void; town: { greatClock: Dressing | null } } | null };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test('the splash gauge reads "Great Clock: 61 of 75 turns this week" and fits the short inline frame', async ({ page }, info) => {
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, greatClock: clock(61, 1) });
  await installDevvitStub(page);
  await page.goto('/splash.html');
  const gauge = page.locator('#clock');
  await expect(gauge).toBeVisible();
  await expect(gauge).toContainText('Great Clock: 61 of 75 turns this week');
  await expect(gauge).toHaveAttribute('data-milestone', '1');
  expect(await page.locator('.clock-pip.is-lit').count()).toBe(1);
  await page.waitForTimeout(1_200);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-gauge.png` });

  // The inline card at its regular 320 px height: the gauge and everything else stay on the card, none of it cut off, and Start keeps a big target.
  await page.setViewportSize({ width: 390, height: 320 });
  await page.waitForTimeout(500);
  const fit = await page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLElement>('.splash > *')].filter((e) => !e.hidden);
    return {
      ends: Math.max(...shown.map((e) => e.getBoundingClientRect().bottom)),
      frame: innerHeight,
      clipped: shown.filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.className.split(' ')[0]),
      stage: document.getElementById('stage')!.getBoundingClientRect().height,
      start: document.getElementById('start')!.getBoundingClientRect().width,
      gauge: document.getElementById('clock')!.getBoundingClientRect().height,
    };
  });
  expect(fit.ends).toBeLessThanOrEqual(fit.frame);
  expect(fit.clipped).toEqual([]);
  expect(fit.stage).toBeGreaterThanOrEqual(88);
  expect(fit.start).toBeGreaterThanOrEqual(44);
  expect(fit.gauge).toBeLessThan(30);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-gauge-390x320.png` });
  expect(errors).toEqual([]);
});

test('no clock from the server, no gauge: the card is as it was', async ({ page }) => {
  await installApiFixture(page, { loggedIn: true });
  await installDevvitStub(page);
  await page.goto('/splash.html');
  await expect(page.locator('#live-text')).not.toContainText('Waking');
  await expect(page.locator('#clock')).toBeHidden();
});

test('the finished card says "You wound the Great Clock", and the town wears bunting, lanterns and fireworks at milestone 3', async ({ page }, info) => {
  test.setTimeout(540_000);
  const phone = info.project.name === 'phone';
  const press = (name: string | RegExp) => (phone ? page.getByRole('button', { name }).tap({ force: true }) : page.getByRole('button', { name }).click({ force: true }));
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, greatClock: clock(151, 3) });
  await installDevvitStub(page);
  await page.goto('/game.html?debug');
  await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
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

  // The score card: the line, in the festival words once all three goals are reached.
  await expect(page.locator('.gf-greatclock')).toHaveText('You wound the Great Clock: turn 151. The festival is on.');
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-score-card.png` });

  // The town: opened by the player, dressed by the fixture's milestone 3.
  await press(/^See Tockton/);
  await expect.poll(() => gf(page, (g) => g.race.snapshot().townPhase), { timeout: 60_000 }).toBe('open');
  const dressing = (): Promise<{ milestone: number; draws: number[] } | null> =>
    gf(page, (g) => {
      const d = g.town.runtime()?.town.greatClock;
      return d ? { milestone: d.milestone, draws: d.meshes.map((m) => m.geometry.drawRange.count) } : null;
    });
  const m3 = await dressing();
  expect(m3?.milestone).toBe(3);
  expect(m3?.draws.every((n) => n > 0), 'bunting, lanterns and fireworks all have something to draw').toBe(true);

  const hide = await page.addStyleTag({ content: 'body > *:not(#scene-container) { visibility: hidden !important; }' });
  const sweep: Record<string, Buffer> = {};
  for (const night of [false, true]) {
    await gf(page, (g, n) => g.town.runtime()?.setNight(n, true), night);
    for (const m of [0, 1, 2, 3]) {
      await gf(page, (g, a) => g.town.runtime()?.setGreatClock(a, false), m);
      await page.waitForTimeout(m === 3 ? 1_600 : 900); // a burst is open by then
      const draws = (await dressing())?.draws ?? [];
      expect(draws.map((n) => n > 0), `milestone ${m}`).toEqual([m >= 1, m >= 2, m >= 2]); // fireworks and halos share one mesh: halos from 2
      const label = `${night ? 'night' : 'day'}-m${m}`;
      sweep[label] = await page.screenshot({ path: `${SHOTS}/${info.project.name}-town-${label}.png` });
    }
  }
  // Each step of the dressing changes what is on screen, by day and by night.
  for (const time of ['day', 'night']) {
    for (const m of [1, 2, 3]) expect(sweep[`${time}-m${m}`]!.equals(sweep[`${time}-m${m - 1}`]!), `${time}: milestone ${m} looks different from ${m - 1}`).toBe(false);
  }
  await hide.evaluate((el) => (el as unknown as { remove(): void }).remove());
  await gf(page, (g) => g.town.runtime()?.setNight(false, true));
  await gf(page, (g) => g.town.runtime()?.setGreatClock(3, false));
  await page.waitForTimeout(1_200);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-town-with-hud-m3.png` });
  await gf(page, (g) => g.race.leaveTown());
  expect(errors).toEqual([]);
});

test('Saltwind wears the same dressing along its harbour street, by day and by night', async ({ page }, info) => {
  test.setTimeout(540_000); // eight pictures, drawn in software on the desktop frame
  const errors = watchErrors(page);
  await installApiFixture(page, { loggedIn: true, town: 'saltwind', greatClock: clock(151, 3) });
  await installDevvitStub(page);
  await page.goto('/game.html?debug');
  await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
  // The town is opened through the debug hook (the race is not what is under test; the Tockton test above goes through the finished card).
  await gf(page, (g) => g.town.open({ awake: [], ripple: null, night: false, greatClock: 3 }));
  const hide = await page.addStyleTag({ content: 'body > *:not(#scene-container) { visibility: hidden !important; }' });
  const shots: Record<string, Buffer> = {};
  for (const night of [false, true]) {
    await gf(page, (g, n) => g.town.runtime()?.setNight(n, true), night);
    for (const m of [0, 1, 2, 3]) {
      await gf(page, (g, a) => g.town.runtime()?.setGreatClock(a, false), m);
      await page.waitForTimeout(m === 3 ? 1_600 : 900);
      const draws = await gf(page, (g) => g.town.runtime()?.town.greatClock?.meshes.map((x) => x.geometry.drawRange.count > 0));
      expect(draws, `Saltwind milestone ${m}`).toEqual([m >= 1, m >= 2, m >= 2]);
      shots[`${night ? 'night' : 'day'}-m${m}`] = await page.screenshot({ path: `${SHOTS}/${info.project.name}-saltwind-${night ? 'night' : 'day'}-m${m}.png` });
    }
  }
  for (const time of ['day', 'night']) for (const m of [1, 2, 3]) expect(shots[`${time}-m${m}`]!.equals(shots[`${time}-m${m - 1}`]!), `Saltwind ${time}: milestone ${m} looks different from ${m - 1}`).toBe(false);
  await hide.evaluate((el) => (el as unknown as { remove(): void }).remove());
  expect(errors).toEqual([]);
});
