import { test, expect, type Locator, type Page } from '@playwright/test';
import { checkBuild, cleanStatsFrom, parFor, withMedal } from '../../src/shared/race';
import type { Command, FinishRequest } from '../../src/shared/api';
import { challengeOf, DEFAULT_DAY, installApiFixture } from './fixture-api';

// Medals, par and the Clean Repair seal on the real bench (round 4, lane MD). One whole repair is played with real pointer events, and the score card the fixture
// serves is made by the same shared core the server uses (`withMedal` over the request the game really sent), so what the card shows depends on what the client
// reported. Clean run (no X-ray lens, one Run, no Helper): Gold, the seal and the bonus row. Run with the lens switched on: the medal, no seal, no bonus.
// Phone (390x844, touch) and desktop (1280x800, mouse). Screenshots go to `E2E_SHOTS` (default test-results/shots).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const fixPart = challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId;
const par = parFor(challenge);
const parText = `${Math.floor(par / 60_000)}:${String(Math.floor((par % 60_000) / 1000)).padStart(2, '0')}`;

type Px = { x: number; y: number };
type Gf = {
  probe: { parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>; sockets(): Array<{ id: string; occupant: string | null; at: Px }> };
  touch: { selected(): string | null };
  race: { snapshot(): { phase: string; xray: boolean; canFinish: boolean; ranked: boolean; elapsedMs: number }; actions(): Command[] };
  state(): { windUnits: number };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

/** A finger (a tap) or a mouse (a click) on a control; the HUD medallions pulse when they are the next thing to press, so they are never "stable". */
async function press(page: Page, l: Locator): Promise<void> {
  await expect(l).toBeVisible();
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  await (touch ? l.tap({ force: true }) : l.click({ force: true }));
}

/** Plays one repair on the bench. `lens` switches the X-ray lens on first (a spoiled Clean Repair). Returns what the game sent. */
async function repair(page: Page, projectName: string, lens: boolean): Promise<{ finish: FinishRequest; errors: string[] }> {
  const phone = projectName === 'phone';
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  const tag = lens ? 'lens' : 'clean';
  const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/e2e-${projectName}-${tag}-${name}.png` });
  const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const still = async (): Promise<void> => {
    let last = '';
    await expect
      .poll(async () => {
        const now = JSON.stringify(await gf(page, (g) => g.probe.parts().map((p) => p.at)));
        const same = now === last;
        last = now;
        return same;
      }, { timeout: 60_000, intervals: [250] })
      .toBe(true);
  };
  const partAt = async (find: (p: Awaited<ReturnType<Gf['probe']['parts']>>[number]) => boolean): Promise<Px> => {
    const hit = (await gf(page, (g) => g.probe.parts())).find(find);
    expect(hit, 'the part is on the bench').toBeDefined();
    return (hit as { at: Px }).at;
  };

  const api = await installApiFixture(page, {
    loggedIn: true,
    // The server's word, made by the shared core from what the game sent: the medal against the day's par, the bonus only for a Clean Repair.
    finishCard: (req, base) => withMedal(base, challenge, cleanStatsFrom(req, req.actions)),
  });
  expect(fixPart, 'the tray holds a part that fixes today\'s machine').toBeDefined();

  await page.goto('/game.html?debug');
  const begin = page.getByRole('button', { name: 'Begin the repair' });
  await expect(begin).toBeVisible({ timeout: 90_000 });

  // The letter shows the par and what each medal asks.
  const ledger = page.getByLabel('Par time and medals');
  await expect(ledger).toBeVisible();
  await expect(ledger).toContainText(`Par ${parText}`);
  for (const name of ['Gold', 'Silver', 'Bronze']) await expect(ledger.getByText(name, { exact: true })).toBeVisible();
  await expect(ledger).toContainText('Clean Repair');
  await shot('1-letter-par');
  await press(page, begin);
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await press(page, skip);
  await still();

  // The HUD: the par chip, and the medallion beside the clock.
  await expect(page.locator('.gf-chip--par')).toHaveText(new RegExp(`par ${parText}`, 'i'));
  const pill = page.locator('.gf-medalpill');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute('data-medal', /^(gold|silver|bronze)$/);
  await shot('2-hud-medal');

  if (lens) {
    await press(page, page.getByRole('button', { name: 'X-ray lens' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().xray)).toBe(true);
  }

  await tapAt(await partAt((p) => p.socket === challenge.faultySocket && p.partId === challenge.faultyPartId));
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('fixing');
  await still();
  await tapAt(await partAt((p) => p.socket === null && p.partId === fixPart));
  await expect.poll(() => gf(page, (g) => g.touch.selected())).toBe(fixPart);
  const socketAt = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === challenge.faultySocket);
  expect(socketAt, 'the faulty socket is on the bench').toBeDefined();
  await tapAt((socketAt as { at: Px }).at);
  await expect.poll(() => gf(page, (g, a) => g.probe.parts().some((p) => p.socket === a.socket && p.partId !== a.faulty), { socket: challenge.faultySocket, faulty: challenge.faultyPartId })).toBe(true);
  await still();
  const key = await partAt((p) => p.partId.startsWith('winding_key') && p.socket !== null);
  for (let i = 0; i < 8; i++) {
    await tapAt(key);
    await expect.poll(() => gf(page, (g) => g.state().windUnits)).toBe(i + 1);
  }
  await press(page, page.getByRole('button', { name: 'Run the machine' }));
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().canFinish)).toBe(true);
  await press(page, page.getByRole('button', { name: 'Finish and send your time' }));
  await expect(page.locator('#gf-sheet-title')).toHaveText('Repaired', { timeout: 20_000 });

  const [finish] = api.bodies<FinishRequest>('POST /api/race/finish');
  expect(finish, 'the finish request was sent').toBeDefined();
  return { finish, errors };
}

test.describe('medals, par and the Clean Repair seal', () => {
  test('a clean repair: the par on the letter and the HUD, then a Gold medal, the seal and the bonus on the score card', async ({ page }, info) => {
    test.setTimeout(480_000);
    const { finish, errors } = await repair(page, info.project.name, false);
    // What the game reported: no lens, one Run, no Helper.
    expect(finish.xrays).toBe(0);
    expect(finish.runs).toBe(1);
    expect(finish.helper).toBe(false);

    const strip = page.locator('.gf-medalstrip');
    await expect(strip).toBeVisible();
    await expect(strip).toHaveClass(/is-gold/);
    await expect(strip.locator('.gf-medalname')).toHaveText('Gold medal');
    await expect(strip.getByRole('img', { name: 'Gold medal' })).toBeVisible();
    await expect(strip).toContainText(`against a par of ${parText}`);
    await expect(strip.getByRole('img', { name: 'Clean Repair seal' })).toBeVisible();
    await expect(strip.locator('.gf-cleanname')).toHaveText('Clean Repair');
    const bonus = page.locator('.gf-row--clean');
    await expect(bonus).toBeVisible();
    await expect(bonus.locator('.gf-row-label')).toHaveText('Clean Repair');
    await expect(bonus.locator('.gf-row-pts')).toContainText('50');
    await expect(page.locator('.gf-total strong')).toHaveText('760'); // the fixture's 710 and the 50 of the seal
    await page.screenshot({ path: `${SHOTS}/e2e-${info.project.name}-clean-3-score.png` });

    // The board's own medal glyphs: the fixture board (0:41, 0:59, 1:36) is Gold, Gold, Bronze against a 0:50 par.
    await press(page, page.getByRole('tab', { name: 'Board' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('The honour roll');
    const glyphs = page.locator('.gf-board .gf-ms .gf-medalglyph');
    await expect(glyphs.first()).toBeVisible();
    expect(await glyphs.count()).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: `${SHOTS}/e2e-${info.project.name}-clean-4-board.png` });
    expect(errors).toEqual([]);
  });

  test('a run with the X-ray lens on keeps its medal and loses the seal and the bonus', async ({ page }, info) => {
    test.setTimeout(480_000);
    const { finish, errors } = await repair(page, info.project.name, true);
    expect(finish.xrays).toBe(1);
    const strip = page.locator('.gf-medalstrip');
    await expect(strip).toBeVisible();
    await expect(strip.locator('.gf-medalname')).toHaveText('Gold medal');
    await expect(page.locator('.gf-cleanbox')).toHaveCount(0);
    await expect(page.locator('.gf-row--clean')).toHaveCount(0);
    await expect(page.locator('.gf-total strong')).toHaveText('710');
    await page.screenshot({ path: `${SHOTS}/e2e-${info.project.name}-lens-3-score.png` });
    expect(errors).toEqual([]);
  });
});
