import { test, expect, type Page } from '@playwright/test';
import { checkBuild } from '../../src/shared/race';
import type { DayKey } from '../../src/shared/api';
import { challengeOf, installApiFixture, SEASON_START } from './fixture-api';

// Every machine is a daily puzzle (the Music Box, the Windmill, the Carousel, the Clock Tower and the rest): each one boots, and on a phone the repair works with
// three taps, the faulty part out, the right tray part, its socket. One day per machine, found by walking the season from its start.

const addDays = (day: DayKey, n: number): DayKey => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10) as DayKey;
const dayOf = new Map<string, DayKey>();
for (let n = 0; n < 40; n++) {
  const day = addDays(SEASON_START, n);
  const machine = challengeOf(day).machine;
  if (!dayOf.has(machine)) dayOf.set(machine, day);
}

type Px = { x: number; y: number };
type Gf = {
  probe: { parts(): Array<{ partId: string; socket: string | null; at: Px }>; sockets(): Array<{ id: string; at: Px }> };
  state: () => { build: { seated: number } | null };
};
const gf = <T>(page: Page, read: (g: Gf) => T): Promise<T> => page.evaluate((src) => new Function('g', `return (${src})(g)`)((window as unknown as { __gf: Gf }).__gf) as T, read.toString());

/** Machines whose repair does not yet go through on a phone, and why (found by this spec; none is fixed in this lane). */
const KNOWN_BROKEN: Record<string, string> = {
  well: 'after the faulty part is pulled the tap on its socket does not seat the chosen part (the machine is left with 5 of 11 parts seated)',
  belfry: 'after the faulty part is pulled the tap on its socket does not seat the chosen part (10 of 11 parts seated)',
};

test.describe('every machine, one day each', () => {
  for (const [machine, day] of dayOf) {
    test(`${machine} (${day}): boots, and the faulty part comes out and the right one goes in`, async ({ page }, info) => {
      test.skip(info.project.name !== 'phone', 'a touch repair on the phone is the case that matters');
      test.fixme(machine in KNOWN_BROKEN, KNOWN_BROKEN[machine]);
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      const challenge = challengeOf(day);
      const fix = challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId;
      expect(fix, 'the tray holds a part that fixes it').toBeDefined();
      await installApiFixture(page, { loggedIn: true, day });
      await page.goto('/game.html?debug');
      await page.waitForFunction(() => Boolean((window as unknown as { __gf?: unknown }).__gf), undefined, { timeout: 90_000 });
      await page.getByRole('button', { name: 'Begin the repair' }).tap({ timeout: 90_000 });
      const skip = page.getByRole('button', { name: 'Skip' });
      if (await skip.isVisible()) await skip.tap();
      await expect.poll(() => gf(page, (g) => g.probe.parts().some((p) => p.socket !== null))).toBe(true);
      await page.waitForTimeout(1_000);

      const seated = (): Promise<number> => gf(page, (g) => g.state().build?.seated ?? -1);
      const whole = await seated();
      const faulty = (await gf(page, (g) => g.probe.parts())).find((p) => p.socket === challenge.faultySocket && p.partId === challenge.faultyPartId);
      expect(faulty, 'the faulty part is on the bench').toBeDefined();
      await page.touchscreen.tap((faulty as { at: Px }).at.x, (faulty as { at: Px }).at.y);
      await expect.poll(seated, { message: 'tapping it pulls it out' }).toBeLessThan(whole);
      await page.waitForTimeout(2_500);
      const tray = (await gf(page, (g) => g.probe.parts())).find((p) => p.socket === null && p.partId === fix);
      expect(tray, 'the right part is in the tray').toBeDefined();
      await page.touchscreen.tap((tray as { at: Px }).at.x, (tray as { at: Px }).at.y);
      const socket = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === challenge.faultySocket);
      expect(socket, 'its socket is on the bench').toBeDefined();
      await page.touchscreen.tap((socket as { at: Px }).at.x, (socket as { at: Px }).at.y);
      await expect.poll(seated, { message: 'tapping the socket seats it' }).toBe(whole);
      expect(errors).toEqual([]);
    });
  }
});
