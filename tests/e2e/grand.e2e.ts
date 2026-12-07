import { test, expect, type Locator, type Page } from '@playwright/test';
import { checkGrandBuild, grandSockets, grandStages } from '../../src/shared/race';
import { getBlueprint } from '../../src/shared/content/blueprints';
import type { FinishRequest } from '../../src/shared/api';
import { GRAND_DAY, grandChallengeOf, installApiFixture, installDevvitStub } from './fixture-api';

// The Sunday Grand Build, start to finish: splash -> Start -> the letter -> Begin the build -> seven stages (tap a part, then its glowing socket) -> wind the key ->
// Run -> Finish -> "Built". Phone (390x844, touch) and desktop (1280x800, mouse). Every action is a real pointer event on the canvas or a DOM control; the `?debug`
// hooks only say where things are. At every step: only the open stage's parts are in the tray, every tap target is at least 44 px, and the plaque names the stage.
// Screenshots go to `E2E_SHOTS` (default test-results/shots).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const MIN_PX = 44;
const bp = getBlueprint('music_box')!;
const stages = grandStages().stages;
const challenge = grandChallengeOf(GRAND_DAY);

type Px = { x: number; y: number };
type Size = { w: number; h: number };
type PartProbe = { partId: string; socket: string | null; locked: boolean; visible: boolean; at: Px; size: Size };
type SocketProbe = { id: string; occupant: string | null; armed: boolean; at: Px; size: Size };
type Gf = {
  probe: { parts(): PartProbe[]; sockets(): SocketProbe[] };
  touch: { selected(): string | null };
  race: { snapshot(): { phase: string; canFinish: boolean; ranked: boolean } };
  state(): { windUnits: number };
};
/** Reads the page's `?debug` handle: `read` runs in the page (it is sent as source, so it may use `g` and `arg` only, no variables of the test). */
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test.describe('the Sunday Grand Build, start to finish', () => {
  test('splash, letter, seven stages, wind, Run, Finish, Built', async ({ page }, info) => {
    test.setTimeout(900_000); // software GL: the desktop window draws slowly, and twelve parts go in by hand
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    const press = async (l: Locator): Promise<void> => {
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
        }, { timeout: 20_000, intervals: [250] })
        .toBe(true);
    };
    /** The smallest tap target seen on the way: the thumb rule (44 px) is for every one of them. */
    let smallest = Infinity;
    const noted = (s: Size): void => void (smallest = Math.min(smallest, s.w, s.h));

    const api = await installApiFixture(page, { loggedIn: true, grand: true });
    const host = await installDevvitStub(page);

    // ---- splash -> Start ------------------------------------------------------------------------------------------------
    await page.goto('/splash.html');
    await expect(page.locator('#day')).toContainText('Grand Build Sunday');
    await expect(page.locator('#symptom')).toContainText('seven stages');
    await expect.poll(() => host.channels()).toContain('race_2026_12_13');
    await shot('1-splash');
    await press(page.locator('#start'));
    await expect.poll(() => host.expandedTo()).toMatch(/\/game\.html$/);
    await page.goto(`${(await host.expandedTo()) as string}?debug`);

    // ---- the Sunday letter ------------------------------------------------------------------------------------------------
    const begin = page.getByRole('button', { name: 'Begin the build' });
    await expect(begin).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.gf-letter')).toContainText('Grand Build Sunday');
    await shot('2-letter');
    await press(begin);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
    await expect.poll(() => gf(page, (g) => g.race.snapshot().ranked), { message: 'the server stamped the start: a ranked run' }).toBe(true);
    expect(api.bodies('POST /api/race/start')).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Skip' }), 'no coach marks on a Grand Build: the plaque does that job').toHaveCount(0);
    await still();

    // ---- stage 1: the tray holds the frame's two brackets and nothing else ---------------------------------------------------
    await expect(page.locator('.gf-stage-name')).toHaveText('Stage 1 of 7: the frame');
    await expect(page.locator('.gf-pips .gf-pip')).toHaveCount(7);
    await expect(page.locator('.gf-pips .gf-pip.is-open')).toHaveCount(1);
    await expect(page.locator('.gf-wind'), 'nothing to wind before the key is in').not.toBeVisible();
    await shot('3-stage-1');

    // A socket of a later stage is no target yet: tapping where it lies seats nothing.
    const arbor = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === 'arbor')!;
    expect(arbor.armed, 'a later stage\'s socket is shut').toBe(false);
    await tapAt(arbor.at);
    await page.waitForTimeout(400);
    expect((await gf(page, (g) => g.probe.sockets())).find((s) => s.id === 'arbor')!.occupant).toBeNull();
    expect(await gf(page, (g) => g.touch.selected())).toBeNull();

    // ---- the seven stages ---------------------------------------------------------------------------------------------------
    for (const [index, stage] of stages.entries()) {
      const open = new Set(stage.byHand);
      for (const [n, socket] of stage.byHand.entries()) {
        const partId = bp.intended[socket];
        await still();
        const parts = await gf(page, (g) => g.probe.parts());
        const sockets = await gf(page, (g) => g.probe.sockets());

        // Only the open stage's parts are in the tray; the later stages' lie hidden.
        const loose = parts.filter((p) => p.socket === null && p.visible).map((p) => p.partId).sort();
        const wanted = stage.byHand.slice(n).map((id) => bp.intended[id]).sort();
        expect(loose, `stage ${index + 1}: the tray holds this stage's remaining parts`).toEqual(wanted);
        // The plaque names the stage; only this stage's sockets take a part.
        await expect(page.locator('.gf-stage-name')).toHaveText(new RegExp(`^Stage ${index + 1} of 7: the `));
        for (const s of sockets.filter((s) => grandSockets().includes(s.id) && !open.has(s.id))) expect(s.armed, `${s.id} is not open in stage ${index + 1}`).toBe(false);
        expect(sockets.find((s) => s.id === socket)!.armed, `${socket} is open`).toBe(true);

        // Tap the part, then its glowing socket. Both are at least a thumb wide.
        const part = parts.find((p) => p.socket === null && p.visible && p.partId === partId)!;
        const target = sockets.find((s) => s.id === socket)!;
        noted(part.size);
        noted(target.size);
        expect(part.size.w, `${partId} is a ${MIN_PX}px target`).toBeGreaterThanOrEqual(MIN_PX);
        expect(part.size.h).toBeGreaterThanOrEqual(MIN_PX);
        expect(target.size.w, `${socket} is a ${MIN_PX}px target`).toBeGreaterThanOrEqual(MIN_PX);
        expect(target.size.h).toBeGreaterThanOrEqual(MIN_PX);
        await tapAt(part.at);
        await expect.poll(() => gf(page, (g) => g.touch.selected()), { message: `${partId} is chosen` }).toBe(partId);
        if (index === 3 && n === 0) await shot('4-stage-4-chosen');
        await tapAt(target.at);
        await expect
          .poll(() => gf(page, (g, a) => g.probe.sockets().find((s) => s.id === a.socket)?.occupant ?? null, { socket }), { message: `${socket} takes ${partId}` })
          .toBe(partId);
        await expect.poll(() => gf(page, (g) => g.touch.selected())).toBeNull();
        if (index === 3 && n === stage.byHand.length - 1) {
          await still();
          await shot('5-stage-4-done');
        }
      }
      if (index + 1 < stages.length) await expect(page.locator('.gf-stage-name')).not.toHaveText(new RegExp(`^Stage ${index + 1} of`), { timeout: 10_000 });
    }

    // ---- the machine is whole ------------------------------------------------------------------------------------------------
    await expect(page.locator('.gf-stage-name')).toHaveText('All 7 stages built');
    await expect(page.locator('.gf-pips .gf-pip.is-done')).toHaveCount(7);
    await still();
    await shot('6-whole');
    expect(smallest, 'the smallest tap target on the way, in px').toBeGreaterThanOrEqual(MIN_PX);
    info.annotations.push({ type: 'smallest tap target (px)', description: String(smallest) });

    // ---- wind the key, Run -----------------------------------------------------------------------------------------------------
    const key = (await gf(page, (g) => g.probe.parts())).find((p) => p.partId.startsWith('winding_key') && p.socket !== null)!;
    for (let i = 0; i < 8; i++) {
      await tapAt(key.at);
      await expect.poll(() => gf(page, (g) => g.state().windUnits)).toBe(i + 1);
    }
    await press(page.getByRole('button', { name: 'Run the machine' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
    await expect.poll(() => gf(page, (g) => g.race.snapshot().canFinish)).toBe(true);
    await shot('7-runs');

    // ---- Finish -> Built --------------------------------------------------------------------------------------------------------
    await press(page.getByRole('button', { name: 'Finish and send your time' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('Built', { timeout: 20_000 });
    await shot('8-built');
    const [finish] = api.bodies<FinishRequest>('POST /api/race/finish');
    expect(finish, 'the finish request was sent').toBeDefined();
    expect(Object.keys(finish.build).sort(), 'the twelve big sockets and nothing else').toEqual([...grandSockets()].sort());
    for (const id of grandSockets()) expect(finish.build[id], id).toBe(bp.intended[id]);
    expect(checkGrandBuild(challenge, finish.build), 'the server would accept the build the game sent').toMatchObject({ ok: true });
    expect(finish.swaps, 'twelve parts seated once each: no extra swaps').toBe(0);
    expect(finish.runs).toBe(1);
    expect(finish.helper).toBe(false);
    await expect(page.getByRole('button', { name: /Ribbons gallery/ }), 'everyone built the same machine: no gallery').toHaveCount(0);

    // ---- Practice again: the bench is set out afresh, at stage 1 ---------------------------------------------------------------
    await press(page.getByRole('button', { name: 'Practice again' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 90_000 }).toBe('diagnose');
    await expect(page.locator('.gf-stage-name')).toHaveText('Stage 1 of 7: the frame');
    await still();
    const again = await gf(page, (g) => g.probe.parts().filter((p) => p.socket === null && p.visible).map((p) => p.partId));
    expect(again.sort(), 'the tray holds the two brackets again').toEqual([bp.intended.bracket_left, bp.intended.bracket_right].sort());
    await shot('9-again');

    expect(errors).toEqual([]);
  });
});
