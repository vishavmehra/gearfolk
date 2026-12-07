import { test, expect, type Page } from '@playwright/test';
import { CABINET_BADGES, cabinetBadge } from '../../src/shared/badges';
import { challengeOf, DEFAULT_DAY, fixPartOf, installApiFixture, installDevvitStub } from './fixture-api';

// The Tinkerer's cabinet on the real bench: finish a run, see the "New badge" moment on the score card, open the cabinet from it, read a hint by a tap, and check
// the tap targets and the motion rule. Phone (390x844, touch) and desktop (1280x800, mouse). The server is the fixture (tests/e2e/fixture-api.ts): it answers the
// finish with two new badges and the season with three held ones, so this proves the client, not the awarding (tests/server/cabinet.test.ts does that).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const fix = fixPartOf(challenge);
const bad = challenge.faultyPartId;
const socket = challenge.faultySocket;

type Gf = {
  probe: { sockets(): Array<{ id: string; occupant: string | null }> };
  touch: { perform(body: Record<string, unknown>): boolean };
  race: { snapshot(): { phase: string; newBadges?: string[] } };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });
const occupant = (page: Page): Promise<string | null | undefined> => gf(page, (g, s) => g.probe.sockets().find((x) => x.id === s)?.occupant, socket);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test.describe('the Tinkerer\'s cabinet', () => {
  test('a finish earns a new badge on the card, and the cabinet opens from it', async ({ page }, info) => {
    test.setTimeout(720_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const press = async (target: ReturnType<Page['getByRole']>): Promise<void> => (phone ? target.tap({ force: true }) : target.click({ force: true }));
    const held = { 'first-repair': DEFAULT_DAY, 'swift-hands': DEFAULT_DAY, 'week-streak': '2026-12-10' } as const;
    const api = await installApiFixture(page, { loggedIn: true, badges: { onFinish: ['first-repair', 'swift-hands'], held } });
    await installDevvitStub(page);

    // ---- a repair, through the executor, and the finish ---------------------------------------------------------------------------
    await page.goto('/game.html?debug');
    await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
    await press(page.getByRole('button', { name: 'Begin the repair' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) await skip.click({ force: true });
    await page.waitForTimeout(2_000);
    expect(await gf(page, (g, a) => g.touch.perform({ kind: 'pull', partId: a.bad, socket: a.socket }), { bad, socket })).toBe(true);
    await expect.poll(() => occupant(page)).toBeNull();
    await page.waitForTimeout(800);
    expect(await gf(page, (g, a) => g.touch.perform({ kind: 'seat', partId: a.fix, socket: a.socket }), { fix, socket })).toBe(true);
    await expect.poll(() => occupant(page)).toBe(fix);
    for (let i = 0; i < 8; i++) await gf(page, (g) => g.touch.perform({ kind: 'wind', units: 1 }));
    await press(page.getByRole('button', { name: 'Run the machine' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
    await press(page.getByRole('button', { name: 'Finish and send your time' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 30_000 }).toBe('finished');
    expect((await gf(page, (g) => g.race.snapshot())).newBadges, 'the controller carries what the server said').toEqual(['first-repair', 'swift-hands']);

    // ---- the New badge moment ------------------------------------------------------------------------------------------------------
    const moment = page.getByRole('dialog', { name: 'Repaired' }).locator('.gf-newbadge'); // the score card's own: the Encore card keeps one of its own, shown only when an Encore earns a badge
    await expect(moment).toBeVisible();
    await expect(moment.locator('.gf-newbadge-row')).toHaveCount(2);
    await expect(moment.locator('.gf-newbadge-name').first()).toHaveText('First Repair');
    await expect(moment.locator('.gf-newbadge-eyebrow').first()).toHaveText('New badge');
    expect(await moment.locator('.gf-newbadge-medal').first().evaluate((el) => getComputedStyle(el).animationName), 'the flourish plays when motion is welcome').toBe('gf-medal-drop');
    await page.waitForTimeout(1_800);
    await shot('new-badge');
    // The software GL is slow, so the flourish has long finished by the time a picture is taken: put the plate away, bring it back to play it again, then hold every
    // animation in it at 0.5 s so the picture is of the medallions in the air.
    await moment.evaluate((node) => {
      const el = node as HTMLElement;
      el.hidden = true;
      void el.offsetWidth;
      el.hidden = false;
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = 500;
      }
    });
    await page.waitForTimeout(150);
    await shot('new-badge-mid-flourish');
    await moment.evaluate((node) => (node as HTMLElement).getAnimations({ subtree: true }).forEach((a) => a.finish()));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await moment.locator('.gf-newbadge-medal').first().evaluate((el) => getComputedStyle(el).animationName), 'and is still when the player asks for less motion').toBe('none');
    expect(await moment.locator('.gf-medal-rays').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const open = moment.getByRole('button', { name: 'Open the cabinet' });
    const openBox = (await open.boundingBox())!;
    expect(openBox.height, 'the button is a full tap target').toBeGreaterThanOrEqual(44);
    expect(openBox.width).toBeGreaterThanOrEqual(44);

    // ---- the cabinet ---------------------------------------------------------------------------------------------------------------
    await press(open);
    const cabinet = page.locator('.gf-cabinet');
    await expect(cabinet).toBeVisible();
    expect(api.calls.map((c) => c.key)).toContain('GET /api/stats');
    await expect(cabinet.locator('.gf-badge')).toHaveCount(CABINET_BADGES.length);
    await expect(cabinet.locator('.gf-badge.is-lit')).toHaveCount(3);
    await cabinet.scrollIntoViewIfNeeded();
    const boxes = await cabinet.locator('.gf-badge').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height })));
    for (const b of boxes) {
      expect(b.w, 'every medallion is a tap target wide enough').toBeGreaterThanOrEqual(44);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }
    // a dim medallion shows its hint on a tap
    const gold = cabinet.getByRole('button', { name: /^Gold Medal/ });
    await press(gold);
    await expect(cabinet.locator('.gf-cab-name')).toHaveText('Gold Medal');
    await expect(cabinet.locator('.gf-cab-hint')).toHaveText(cabinetBadge('medal-gold').hint);
    await expect(gold).toHaveAttribute('aria-pressed', 'true');
    await expect(cabinet.locator('.gf-cab-state')).toContainText('Not earned yet');
    await shot('cabinet');
    await cabinet.locator('.gf-cab-plaque').scrollIntoViewIfNeeded();
    await shot('cabinet-hint');
    // a lit one says since when
    await press(cabinet.getByRole('button', { name: /^Seven Bells/ }));
    await expect(cabinet.locator('.gf-cab-name')).toHaveText('Seven Bells');
    await expect(cabinet.locator('.gf-cab-state')).toContainText('In the cabinet since Dec 10');
    // nothing spills sideways on the page
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
});
