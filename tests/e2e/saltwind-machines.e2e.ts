import { test, expect, type Page } from '@playwright/test';
import type { DayKey } from '../../src/shared/api';
import { fixPartOf, installApiFixture, installDevvitStub, saltwindChallengeOf, SEASON_START } from './fixture-api';

// The Winch and the Lighthouse (P2 "more towns"), each as the day's repair in a subreddit that hosts Saltwind: the bench, the faulty part out, the fix in,
// the machine wound and run to the verdict. Phone (390x844, touch) and desktop (1280x800). Pictures go to `E2E_SHOTS` (default test-results/shots).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const addDays = (day: DayKey, n: number): DayKey => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10) as DayKey;

/** One day per machine and kind of fault (a gear, the spring) found by walking the season from its start, as machines.e2e.ts does. */
const days = new Map<string, DayKey>();
for (let n = 0; n < 60; n++) {
  const day = addDays(SEASON_START, n);
  const c = saltwindChallengeOf(day);
  const key = `${c.machine}:${c.faultySocket === 'spring' ? 'spring' : 'gear'}`;
  if (!days.has(key)) days.set(key, day);
}

type Gf = {
  probe: { sockets(): Array<{ id: string; occupant: string | null }>; parts(): Array<{ partId: string; socket: string | null }> };
  touch: { perform(body: Record<string, unknown>): boolean };
  race: { snapshot(): { phase: string } };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

test.describe('the Winch and the Lighthouse, one day each', () => {
  for (const [key, day] of days) {
    const [machine, kind] = key.split(':');
    test(`${machine} (${kind} fault, ${day}): the faulty part comes out, the fix goes in, and the machine runs true`, async ({ page }, info) => {
      test.setTimeout(480_000);
      const phone = info.project.name === 'phone';
      test.skip(kind === 'spring' && !phone, 'the spring path is shown on the phone; the desktop runs the gear path');
      const press = (name: string | RegExp) => (phone ? page.getByRole('button', { name }).tap({ force: true }) : page.getByRole('button', { name }).click({ force: true }));
      const errors: string[] = [];
      page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
      page.on('pageerror', (err) => errors.push(String(err)));
      const challenge = saltwindChallengeOf(day);
      const fix = fixPartOf(challenge);
      const socket = challenge.faultySocket;
      expect(challenge.machine).toBe(machine);

      await installApiFixture(page, { loggedIn: true, town: 'saltwind', day });
      await installDevvitStub(page);
      await page.goto('/game.html?debug');
      await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
      await press('Begin the repair');
      await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
      const skip = page.getByRole('button', { name: 'Skip' });
      if (await skip.isVisible()) await skip.click({ force: true });
      await page.waitForTimeout(2_500); // the bench settles: the machine and its tray
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-${machine}-${kind}-bench.png` });

      const occupant = (): Promise<string | null | undefined> => gf(page, (g, s) => g.probe.sockets().find((x) => x.id === s)?.occupant, socket);
      const seated = (): Promise<number> => gf(page, (g) => g.probe.sockets().filter((x) => x.occupant !== null).length);
      const whole = await seated();
      expect(await gf(page, (g, a) => g.touch.perform({ kind: 'pull', partId: a.bad, socket: a.socket }), { bad: challenge.faultyPartId, socket })).toBe(true);
      await expect.poll(occupant).toBeNull();
      await page.waitForTimeout(1_200);
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-${machine}-${kind}-pulled.png` });
      expect(await gf(page, (g, a) => g.touch.perform({ kind: 'seat', partId: a.fix, socket: a.socket }), { fix, socket })).toBe(true);
      await expect.poll(occupant).toBe(fix);
      await expect.poll(seated, { message: 'everything that came out with the part is back' }).toBe(whole);
      for (let i = 0; i < 8; i++) await gf(page, (g) => g.touch.perform({ kind: 'wind', units: 1 }));
      await press('Run the machine');
      await page.waitForTimeout(6_000); // the machine is up to speed
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-${machine}-${kind}-running.png` });
      await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 200_000 }).toBe('runsTrue');
      expect(errors).toEqual([]);
    });
  }
});

test.describe('the finished machines in the debug demo', () => {
  for (const machine of ['winch', 'lighthouse']) {
    test(`${machine}: stands running on its own and draws`, async ({ page }, info) => {
      test.setTimeout(300_000);
      const errors: string[] = [];
      page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
      page.on('pageerror', (err) => errors.push(String(err)));
      await page.goto(`/game.html?debug&demo=${machine}`);
      await page.waitForFunction(() => ((window as unknown as { __world?: { renderer?: { info?: { render?: { frame?: number } } } } }).__world?.renderer?.info?.render?.frame ?? 0) >= 30, undefined, { timeout: 240_000, polling: 500 });
      await page.waitForTimeout(4_000); // the machine is up to speed, the lamp lit
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-${machine}-demo.png` });
      expect(errors).toEqual([]);
    });
  }
});
