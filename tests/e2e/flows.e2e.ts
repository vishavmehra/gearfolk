import { test, expect, type Page } from '@playwright/test';
import type { Command, FinishRequest } from '../../src/shared/api';
import { flourishAnchors } from '../../src/shared/race';
import { challengeOf, DEFAULT_DAY, fixPartOf, installApiFixture, installDevvitStub } from './fixture-api';

// P1/P2 client flows on the real bench: direct launch with no splash, the portrait bench, a flourish placed by a tap on an anchor, the ghost replay of the day's
// top run, another player's build seated on the bench, and Tockton behind the finished card. Phone (390x844, touch) and desktop (1280x800, mouse).
//
// The `?debug` hooks only report WHERE things are and what the controller says; the bench is driven the way the game drives it: the touch layer's executor for
// the part moves (the same path a tap takes, and it records on the command bus), the DOM's own buttons for Run and Finish, real pointer events for a flourish.

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const fix = fixPartOf(challenge);
const bad = challenge.faultyPartId;
const socket = challenge.faultySocket;
const [anchor1, anchor2] = flourishAnchors(challenge.machine);
const other = challenge.tray.find((t) => t.partId !== fix && t.partId !== bad)?.partId;

type Px = { x: number; y: number };
type RaceSnapshot = { phase: string; replayState?: { playing: boolean; done: boolean; t: number; durationMs: number }; townPhase?: string; viewing?: boolean; decor?: Record<string, string>; armedDecor?: string | null };
type Gf = {
  probe: {
    parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>;
    sockets(): Array<{ id: string; occupant: string | null; at: Px }>;
  };
  touch: { perform(body: Record<string, unknown>): boolean };
  decor: { points(): Array<{ id: string; x: number; y: number }> };
  race: {
    snapshot(): RaceSnapshot;
    armDecor(item: string | null): void;
    replay(actions: Command[]): void;
    stopReplay(): void;
    seeTown(): Promise<void>;
    leaveTown(): void;
    viewBuild(build: Record<string, string>, decor?: Record<string, string>): Promise<boolean>;
    endView(): void;
  };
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

/** Opens the game as a player who is sent straight to it: no splash, no host expand. */
async function openDirect(page: Page): Promise<void> {
  await page.goto('/game.html?debug');
  await expect(page.getByRole('button', { name: 'Begin the repair' })).toBeVisible({ timeout: 90_000 });
}

/** Runs `take` with every panel of the page hidden but the 3D scene, so a picture shows what the scene alone does (the card sits over it in play). */
async function sceneOnly<T>(page: Page, take: () => Promise<T>): Promise<T> {
  const style = await page.addStyleTag({ content: 'body > *:not(#scene-container) { visibility: hidden !important; }' });
  try {
    return await take();
  } finally {
    await style.evaluate((el) => (el as unknown as { remove(): void }).remove());
  }
}

/** Begins the repair and puts the coach marks away. */
async function begin(page: Page, phone: boolean): Promise<void> {
  const press = async (name: string): Promise<void> => {
    const b = page.getByRole('button', { name });
    await (phone ? b.tap({ force: true }) : b.click({ force: true }));
  };
  await press('Begin the repair');
  await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click({ force: true });
}

test.describe('direct launch and the bench held upright', () => {
  test('game.html with no splash boots to the letter, and the bench fits the screen', async ({ page }, info) => {
    test.setTimeout(480_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const api = await installApiFixture(page, { loggedIn: true });
    await installDevvitStub(page);
    await openDirect(page);
    expect(api.calls.map((c) => c.key), 'the page asked for today\'s challenge itself').toContain('GET /api/init');
    expect(api.calls.map((c) => c.key), 'and never touched the splash\'s endpoints').not.toContain('GET /api/gazette');
    await begin(page, phone);
    await page.waitForTimeout(2_500); // the parts fly to their places
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-bench.png` });

    const { w, h } = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    const parts = await gf(page, (g) => g.probe.parts());
    const sockets = await gf(page, (g) => g.probe.sockets());
    expect(parts.length).toBeGreaterThan(2);
    for (const p of [...parts.map((x) => x.at), ...sockets.map((x) => x.at)]) {
      expect(p.x, 'inside the page, side to side').toBeGreaterThan(8);
      expect(p.x).toBeLessThan(w - 8);
      expect(p.y, 'below the timer strip').toBeGreaterThan(0.06 * h);
      if (phone) expect(p.y, 'above the thumb zone the HUD dock keeps').toBeLessThan(0.78 * h);
    }
    if (phone) {
      // The tray is nearer the player than the machine: lower on the screen.
      const trayY = parts.filter((p) => p.socket === null).map((p) => p.at.y);
      const machineY = sockets.map((s) => s.at.y);
      expect(Math.min(...trayY), 'the tray lies below the machine').toBeGreaterThan(Math.max(...machineY) - 4);
      // The 3D sign, the blueprint sheet and the medallions have no room on a phone: the page's own controls carry them.
      const shown = await page.evaluate(() => {
        const world = (window as unknown as { __world: { scene: { getObjectByName(n: string): { visible: boolean; parent: unknown } | undefined } } }).__world;
        const on = (name: string): boolean => {
          let o = world.scene.getObjectByName(name) as { visible: boolean; parent: unknown } | null | undefined;
          if (!o) return false;
          for (; o; o = o.parent as typeof o) if (!o.visible) return false;
          return true;
        };
        return { lens: on('UI_Lens'), helper: on('UI_Helper'), pause: on('UI_Pause'), sheet: on('Blueprint_Sheet') };
      });
      expect(shown).toEqual({ lens: false, helper: false, pause: false, sheet: false });
    }
    // The same two moments as the P0 acceptance shots (pulled, seated), for the before/after comparison of the portrait bench.
    await gf(page, (g, a) => g.touch.perform({ kind: 'pull', partId: a.bad, socket: a.socket }), { bad, socket });
    await expect.poll(() => occupant(page)).toBeNull();
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-pulled.png` });
    await gf(page, (g, a) => g.touch.perform({ kind: 'seat', partId: a.fix, socket: a.socket }), { fix, socket });
    await expect.poll(() => occupant(page)).toBe(fix);
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-seated.png` });
    expect(errors).toEqual([]);
  });
});

test.describe('after the machine runs true', () => {
  test('a flourish by a tap, the finish, the ghost replay, another build, and Tockton', async ({ page }, info) => {
    test.setTimeout(720_000);
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    const api = await installApiFixture(page, { loggedIn: true });
    await installDevvitStub(page);
    await openDirect(page);
    await begin(page, phone);
    await page.waitForTimeout(2_000);

    // ---- repair, through the executor: pull the faulty part, seat the fix, wind, Run -----------------------------------------
    expect(await gf(page, (g, a) => g.touch.perform({ kind: 'pull', partId: a.bad, socket: a.socket }), { bad, socket })).toBe(true);
    await expect.poll(() => occupant(page)).toBeNull();
    await page.waitForTimeout(800);
    expect(await gf(page, (g, a) => g.touch.perform({ kind: 'seat', partId: a.fix, socket: a.socket }), { fix, socket })).toBe(true);
    await expect.poll(() => occupant(page)).toBe(fix);
    for (let i = 0; i < 8; i++) await gf(page, (g) => g.touch.perform({ kind: 'wind', units: 1 }));
    const run = page.getByRole('button', { name: 'Run the machine' });
    await (phone ? run.tap({ force: true }) : run.click({ force: true }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');

    // ---- a flourish: arm an item, tap an anchor ------------------------------------------------------------------------------
    await gf(page, (g) => g.race.armDecor('lamp'));
    await page.waitForTimeout(400);
    await shot('flourish-armed');
    const points = await gf(page, (g) => g.decor.points());
    expect(points.map((p) => p.id)).toEqual([...flourishAnchors(challenge.machine)]);
    const w = await page.evaluate(() => window.innerWidth);
    const h = await page.evaluate(() => window.innerHeight);
    for (const p of points) {
      expect(p.x, 'every anchor is on the screen').toBeGreaterThan(0);
      expect(p.x).toBeLessThan(w);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(h);
    }
    await tapAt(points[0]);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().decor)).toEqual({ [anchor1]: 'lamp' });
    expect((await gf(page, (g) => g.race.snapshot())).armedDecor).toBeNull();
    await gf(page, (g) => g.race.armDecor('bell'));
    await tapAt(points[1]);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().decor)).toEqual({ [anchor1]: 'lamp', [anchor2]: 'bell' });
    expect((await gf(page, (g) => g.race.snapshot())).phase, 'the tap went to the flourish, not to a part (that would be a pull)').toBe('runsTrue');
    await page.waitForTimeout(1_200); // the props load
    await shot('flourish-placed');

    // ---- Finish: the request carries the flourishes ---------------------------------------------------------------------------
    const finish = page.getByRole('button', { name: 'Finish and send your time' });
    await (phone ? finish.tap({ force: true }) : finish.click({ force: true }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 30_000 }).toBe('finished');
    const [req] = api.bodies<FinishRequest>('POST /api/race/finish');
    expect(req.decor).toEqual({ [anchor1]: 'lamp', [anchor2]: 'bell' });

    // ---- the ghost replay of the top run -------------------------------------------------------------------------------------
    const top = await page.evaluate(async (day) => (await (await fetch(`/api/replay?day=${day}`)).json()) as { actions: Command[] }, DEFAULT_DAY);
    // A sampler in the page writes down what stands in the socket as the replay goes (the software GL draws slowly, a poll from outside would miss the steps).
    await page.evaluate((id) => {
      const w = window as unknown as { __occ: string[]; __gf: Gf };
      w.__occ = [];
      let last = '';
      setInterval(() => {
        const o = w.__gf.probe.sockets().find((s) => s.id === id)?.occupant;
        const v = o === undefined ? 'gone' : (o ?? 'empty'); // gone: the machine has become a running rig
        if (v !== last) w.__occ.push((last = v));
      }, 20);
    }, socket);
    await gf(page, (g, actions) => g.race.replay(actions), top.actions);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().replayState?.done), { timeout: 120_000, message: 'the replay plays out' }).toBe(true);
    await sceneOnly(page, () => shot('replay-done'));
    const seen = await page.evaluate(() => (window as unknown as { __occ: string[] }).__occ);
    expect(seen, 'their pull, then their seat, then the run: the actions reached the bench').toEqual(expect.arrayContaining(['empty', fix]));
    expect(seen.indexOf('empty'), 'the pull before the seat').toBeLessThan(seen.lastIndexOf(fix));
    expect((await gf(page, (g) => g.race.snapshot())).replayState?.t, 'it ends on their time').toBe(top.actions[top.actions.length - 1].t);
    await gf(page, (g) => g.race.stopReplay());
    await expect.poll(() => gf(page, (g) => g.race.snapshot().replayState)).toBeUndefined();
    await expect.poll(() => occupant(page), { timeout: 30_000, message: 'the viewer\'s own finished build is back' }).toBe(fix);

    // ---- another player's build, on this bench ---------------------------------------------------------------------------------
    if (other) {
      expect(await gf(page, (g, a) => g.race.viewBuild({ [a.socket]: a.other }, {}), { socket, other })).toBe(true);
      expect(await occupant(page), 'their part is in the socket').toBe(other);
      expect((await gf(page, (g) => g.race.snapshot())).viewing).toBe(true);
      await sceneOnly(page, () => shot('view'));
      await gf(page, (g) => g.race.endView());
      await expect.poll(() => occupant(page), { timeout: 30_000 }).toBe(fix);
      expect((await gf(page, (g) => g.race.snapshot())).viewing).toBeUndefined();
    }

    // ---- See Tockton ---------------------------------------------------------------------------------------------------------------
    const stageShown = (): Promise<number> =>
      page.evaluate(() => {
        const world = (window as unknown as { __world: { getSceneObject(id: string): { children: Array<{ visible: boolean; name: string }> } | undefined } }).__world;
        return (world.getSceneObject('stage')?.children ?? []).filter((c) => c.visible).length;
      });
    const stageTurn = (): Promise<number> => page.evaluate(() => (window as unknown as { __world: { getSceneObject(id: string): { rotation: { y: number } } | undefined } }).__world.getSceneObject('stage')?.rotation.y ?? NaN);
    const benchTurn = await stageTurn();
    if (phone) expect(benchTurn, 'the rolled bench is turned a quarter').toBeCloseTo(Math.PI / 2, 6);
    const before = await stageShown();
    await gf(page, (g) => g.race.seeTown());
    expect((await gf(page, (g) => g.race.snapshot())).townPhase).toBe('open');
    expect(api.calls.map((c) => c.key)).toContain('GET /api/town');
    expect(await stageShown(), 'the bench is out of sight: the velvet stand and the town are what stand on the stage').toBeLessThan(before);
    await page.waitForTimeout(500 + 2_500); // the ripple starts, then runs
    expect(await stageTurn(), 'the street is never turned: its houses stand upright on a phone as on a desktop').toBe(0);
    await sceneOnly(page, () => shot('town'));
    await gf(page, (g) => g.race.leaveTown());
    expect((await gf(page, (g) => g.race.snapshot())).townPhase).toBe('closed');
    expect(await stageShown(), 'the bench is back').toBe(before);
    expect(await stageTurn(), 'and turned as it was').toBeCloseTo(benchTurn, 6);
    await page.waitForTimeout(600);
    await sceneOnly(page, () => shot('back-from-town'));
    expect(errors).toEqual([]);
  });
});
