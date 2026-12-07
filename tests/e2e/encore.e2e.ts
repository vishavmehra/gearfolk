import { test, expect, type Locator, type Page } from '@playwright/test';
import { getBlueprint } from '../../src/shared/content/blueprints';
import { checkBuild } from '../../src/shared/race';
import { ENCORE_STAGES, encorePlan } from '../../src/shared/race/encore';
import type { EncoreStageRequest } from '../../src/shared/encore-api';
import { challengeOf, DEFAULT_DAY, installApiFixture, installDevvitStub } from './fixture-api';

// Encore, end to end: the day's ranked repair is finished first, then the score card offers "Encore: three more faults, one clock"; the three stages are played on the
// same machine with real pointer events (tap the faulty part, tap a tray part, tap its socket, wind, Run); the page names each stage to the server (the stub judges it
// with the real checker); then the "Encore done" card, and the Encore board. Phone (390x844, touch) and desktop (1280x800, mouse).
//
// Screenshots go to `E2E_SHOTS` (default test-results/shots). Run it with `E2E_PORT=4335 npx playwright test tests/e2e/encore.e2e.ts`.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const day = challengeOf(DEFAULT_DAY);
const fixOfDay = day.tray.find((t) => checkBuild(day, { [day.faultySocket]: t.partId }).ok)?.partId;
const plan = encorePlan(day) ?? [];
/** The part that mends stage `n` (1 to 3): the one the blueprint intends in that stage's socket. */
const fixOf = (n: number): string => getBlueprint(day.machine)?.intended[plan[n - 1].fault.socket] ?? '';

type Px = { x: number; y: number };
type EncoreSnap = { mode: string; stage: number; phase: string; ranked: boolean; wrongRuns: number; helpers: number; elapsedMs: number; result?: { ms: number; ranked: boolean; rank?: number } };
type Gf = {
  probe: {
    parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>;
    sockets(): Array<{ id: string; occupant: string | null; at: Px }>;
    plaques(): Array<{ name: string; active: boolean; at: Px }>;
  };
  touch: { selected(): string | null };
  race: { snapshot(): { phase: string } };
  encore: { snapshot(): EncoreSnap };
  state(): { windUnits: number; mode: string };
};
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** What the page said and what the test did: printed when a step fails. */
const notes: string[] = [];

test.describe('Encore: three more faults, one clock', () => {
  test.afterEach(({ browserName: _browserName }, info) => {
    if (info.status !== info.expectedStatus) console.log(notes.join('\n'));
  });

  test('finish the day, take the Encore, mend three machines, see the done card and the board', async ({ page }, info) => {
    test.setTimeout(1_500_000); // four software-GL runs of the machine on one page
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    notes.length = 0;
    page.on('console', (msg) => ['warning', 'error'].includes(msg.type()) && notes.push(`page ${msg.type()}: ${msg.text()}`));
    const say = (text: string): void => void notes.push(`${new Date().toISOString().slice(11, 19)} ${text}`);
    const diag = async (): Promise<string> => JSON.stringify(await gf(page, (g) => ({ encore: g.encore.snapshot(), race: g.race.snapshot().phase, state: g.state(), plaques: g.probe.plaques() })));
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-encore-${name}.png` });
    const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    const press = async (l: Locator): Promise<void> => {
      await expect(l).toBeVisible();
      await (phone ? l.tap({ force: true }) : l.click({ force: true }));
    };
    /** The bench is still while no part has moved by more than 2 px between two looks (a pulled part goes home to its tray place; a hovered one may breathe). */
    const still = async (): Promise<void> => {
      let last: Array<{ partId: string; at: Px }> = [];
      let moved: string[] = [];
      try {
        await expect
          .poll(async () => {
            const now = (await gf(page, (g) => g.probe.parts().map((p) => ({ partId: p.partId + '@' + p.socket, at: p.at })))) as typeof last;
            moved = now.filter((p, i) => !last[i] || last[i].partId !== p.partId || Math.hypot(last[i].at.x - p.at.x, last[i].at.y - p.at.y) > 2).map((p) => p.partId);
            last = now;
            return moved.length === 0;
          }, { timeout: 20_000, intervals: [250] })
          .toBe(true);
      } catch (e) {
        say(`the bench never settled; still moving: ${moved.join(', ')}`);
        throw e;
      }
    };
    const partAt = async (find: (p: Awaited<ReturnType<Gf['probe']['parts']>>[number]) => boolean): Promise<Px> => {
      const hit = (await gf(page, (g) => g.probe.parts())).find(find);
      expect(hit, 'the part is on the bench').toBeDefined();
      return (hit as { at: Px }).at;
    };
    /** Mends the machine on the bench with the part that fixes `socket`, then winds the key: the same taps for the day and for every Encore stage. */
    const repair = async (socket: string, faulty: string, fix: string): Promise<void> => {
      await tapAt(await partAt((p) => p.socket === socket && p.partId === faulty));
      await expect.poll(() => gf(page, (g, a) => g.probe.parts().some((p) => p.socket === a.socket && p.partId === a.faulty), { socket, faulty }), { message: 'the faulty part is out' }).toBe(false);
      await still();
      await tapAt(await partAt((p) => p.socket === null && p.partId === fix));
      await expect.poll(() => gf(page, (g) => g.touch.selected()), { message: 'the tray part is chosen' }).toBe(fix);
      const socketAt = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === socket);
      expect(socketAt, 'the socket is on the bench').toBeDefined();
      await tapAt((socketAt as { at: Px }).at);
      await expect.poll(() => gf(page, (g, a) => g.probe.parts().some((p) => p.socket === a.socket && p.partId === a.fix), { socket, fix }), { message: 'the part is seated' }).toBe(true);
      await still();
      // A part that stood on the one pulled comes loose with it (the day's own rules), so the player puts it back before the machine is whole: e.g. the spring's pinion.
      const intended = getBlueprint(day.machine)?.intended ?? {};
      for (let i = 0; i < 3 && (await gf(page, (g) => g.state().mode)) === 'build'; i++) {
        const empty = (await gf(page, (g) => g.probe.sockets())).find((s) => s.occupant === null && day.unlocked.includes(s.id));
        if (!empty) break;
        say(`${empty.id} came loose: putting ${intended[empty.id]} back`);
        await tapAt(await partAt((p) => p.socket === null && p.partId === intended[empty.id]));
        await expect.poll(() => gf(page, (g) => g.touch.selected()), { message: 'the loose part is chosen' }).toBe(intended[empty.id]);
        await tapAt(empty.at);
        await expect.poll(() => gf(page, (g, id) => g.probe.sockets().find((s) => s.id === id)?.occupant ?? null, empty.id), { message: `${empty.id} holds a part again` }).not.toBeNull();
        await still();
      }
      expect(await gf(page, (g) => g.state().mode), 'the machine is whole: the key can be wound').toBe('wind');
      const key = await partAt((p) => p.partId.startsWith('winding_key') && p.socket !== null);
      for (let i = 0; i < 8; i++) {
        await tapAt(key);
        await expect.poll(() => gf(page, (g) => g.state().windUnits)).toBe(i + 1);
      }
    };

    const api = await installApiFixture(page, { loggedIn: true });
    const host = await installDevvitStub(page);
    expect(plan, 'the default day has an Encore').toHaveLength(ENCORE_STAGES);
    expect(fixOfDay, 'the tray holds a part that fixes the day').toBeDefined();

    // ---- the day's ranked repair, to the score card -------------------------------------------------------------------------
    await page.goto('/splash.html');
    await press(page.locator('#start'));
    await expect.poll(() => host.expandedTo()).toMatch(/\/game\.html$/);
    await page.goto(`${(await host.expandedTo()) as string}?debug`);
    await press(page.getByRole('button', { name: 'Begin the repair' }).first());
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 90_000 }).toBe('diagnose');
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) await press(skip);
    await still();
    await repair(day.faultySocket, day.faultyPartId, fixOfDay as string);
    await press(page.getByRole('button', { name: 'Run the machine' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
    await press(page.getByRole('button', { name: 'Finish and send your time' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('Repaired', { timeout: 20_000 });

    // ---- the offer on the score card -----------------------------------------------------------------------------------------
    const offer = page.locator('.gf-encore-go');
    await offer.scrollIntoViewIfNeeded();
    await expect(offer).toBeVisible();
    await expect(offer).toHaveText('Encore: three more faults, one clock');
    expect((await offer.boundingBox())?.height ?? 0, 'a tap target of at least 44 px').toBeGreaterThanOrEqual(44);
    await shot('1-offer');

    // ---- the three stages ----------------------------------------------------------------------------------------------------
    expect(api.bodies('POST /api/encore/start')).toHaveLength(0);
    await press(offer);
    await expect.poll(() => api.bodies('POST /api/encore/start').length, { message: 'the Encore asked the server for its start stamp' }).toBe(1);
    for (let n = 1; n <= ENCORE_STAGES; n++) {
      const { fault } = plan[n - 1];
      await expect.poll(async () => { const s = await gf(page, (g) => g.encore.snapshot()); return `${s.mode}:${s.stage}:${s.phase}`; }, { timeout: 90_000, message: `stage ${n} is set out` }).toBe(`on:${n}:diagnose`);
      await expect(page.locator('.gf-stage-name')).toHaveText(`Encore ${n} of ${ENCORE_STAGES}`);
      await expect(page.locator('.gf-pips .gf-pip.is-done')).toHaveCount(n - 1);
      expect(await gf(page, (g) => g.state().windUnits), 'the key is unwound in a new stage').toBe(0);
      await still();
      if (n === 1) await shot('2-stage-1');
      await repair(fault.socket, fault.faultyPartId, fixOf(n));
      if (n === 2) await shot('3-stage-2');
      say(`stage ${n}: repaired, pressing Run: ${await diag()}`);
      await press(page.getByRole('button', { name: 'Run the machine' }));
      await expect
        .poll(async () => { const s = await gf(page, (g) => g.encore.snapshot()); return s.stage > n || s.mode === 'done' || s.phase === 'running' || s.phase === 'runsTrue'; }, { timeout: 60_000, message: `stage ${n}: Run was pressed and the machine did not start` })
        .toBe(true);
      say(`stage ${n}: running: ${await diag()}`);
      if (n < ENCORE_STAGES) {
        await expect.poll(async () => (await gf(page, (g) => g.encore.snapshot())).stage, { timeout: 180_000, message: `stage ${n} mended, stage ${n + 1} set out` }).toBe(n + 1);
      } else {
        await expect(page.locator('.gf-encore-card')).toBeVisible({ timeout: 180_000 });
      }
    }

    // ---- the done card -------------------------------------------------------------------------------------------------------
    const done = page.locator('.gf-encore-card');
    await expect(done).toContainText('Encore done');
    await expect(done).toContainText('1:31'); // the stub's clean time, 91.5 s
    await expect(done).toContainText("Number 3 on today's Encore board");
    await expect(done.locator('.gf-seal')).toHaveCount(0); // no medal
    const snap = await gf(page, (g) => g.encore.snapshot());
    expect(snap).toMatchObject({ mode: 'done', ranked: true, wrongRuns: 0, helpers: 0 });
    await shot('4-done');

    // ---- what the server was told ----------------------------------------------------------------------------------------------
    const bodies = api.bodies<EncoreStageRequest>('POST /api/encore/stage');
    expect(bodies.map((b) => b.stage)).toEqual([1, 2, 3]);
    for (const b of bodies) {
      expect(b.day).toBe(day.day);
      expect(b.build[plan[b.stage - 1].fault.socket], `stage ${b.stage}: the mending part is in the build`).toBe(fixOf(b.stage));
      expect(checkBuild(plan[b.stage - 1].challenge, b.build), `stage ${b.stage}: the server would take it`).toMatchObject({ ok: true });
    }
    expect(api.bodies('POST /api/encore/start')).toHaveLength(1);

    // ---- the Encore board ----------------------------------------------------------------------------------------------------
    await press(done.getByRole('button', { name: 'Encore board' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('The honour roll');
    const rows = page.locator('.gf-board--encore li');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('u/brassfox');
    await expect(rows.last()).toContainText('u/tester');
    await page.locator('.gf-encore-board').scrollIntoViewIfNeeded();
    await shot('5-board');

    // ---- back to the day's results ---------------------------------------------------------------------------------------------
    await press(page.getByRole('button', { name: 'Close' }));
    await press(done.getByRole('button', { name: 'Back to results' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('Repaired');
    expect((await gf(page, (g) => g.encore.snapshot())).mode).toBe('idle');
    expect(await gf(page, (g) => g.race.snapshot().phase)).toBe('finished');
    await expect(page.locator('.gf-encore-go')).toBeVisible(); // and another Encore can be taken

    expect(errors).toEqual([]);
  });
});
