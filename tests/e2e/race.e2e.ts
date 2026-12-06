import { test, expect, type Locator, type Page } from '@playwright/test';
import { checkBuild } from '../../src/shared/race';
import type { Command, FinishRequest } from '../../src/shared/api';
import { challengeOf, DEFAULT_DAY, installApiFixture, installDevvitStub } from './fixture-api';

// The P0 acceptance run: splash -> Start -> the bench boots -> letter -> Begin -> X-ray -> tap the faulty part (pull) -> tap the right tray part ->
// tap its socket -> wind the key -> Run -> it runs -> Finish -> score card -> Board -> Share. Phone (390x844, touch) and desktop (1280x800, mouse).
//
// The `?debug` hooks (`__gf.probe`) only say WHERE things are on the screen; every action is a real pointer event on the canvas or a DOM control, so the
// touch layer, the command bus, the controller and the panels are all in the path. Screenshots go to `E2E_SHOTS` (default test-results/shots).

const SHOTS = process.env.E2E_SHOTS ?? 'test-results/shots';
const challenge = challengeOf(DEFAULT_DAY);
const fixPart = challenge.tray.find((t) => checkBuild(challenge, { [challenge.faultySocket]: t.partId }).ok)?.partId;

type Px = { x: number; y: number };
type Gf = {
  probe: {
    parts(): Array<{ partId: string; socket: string | null; locked: boolean; at: Px }>;
    sockets(): Array<{ id: string; occupant: string | null; at: Px }>;
    plaques(): Array<{ name: string; active: boolean; at: Px }>;
  };
  touch: { selected(): string | null };
  race: { snapshot(): { phase: string; xray: boolean; canFinish: boolean; ranked: boolean; elapsedMs: number }; actions(): Command[] };
  state(): { windUnits: number };
};
/** Reads the page's `?debug` handle: `read` runs in the page (it is sent as source, so it may use `g` and `arg` only, no variables of the test). */
const gf = <T, A = undefined>(page: Page, read: (g: Gf, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(({ src, a }) => new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as { __gf: Gf }).__gf, a) as T, { src: read.toString(), a: arg });

/** Collects console errors and uncaught page errors while the test runs. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test.describe('the daily race, start to share', () => {
  test('splash, Start, letter, X-ray, pull, seat, wind, Run, Finish, Board, Share', async ({ page }, info) => {
    test.setTimeout(480_000); // software GL: the desktop window draws slowly
    const phone = info.project.name === 'phone';
    const errors = watchErrors(page);
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    /** A finger (or a mouse) on the page: a real pointer event, nothing injected into the game. */
    const tapAt = async (p: Px): Promise<void> => (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    const press = async (l: Locator): Promise<void> => {
      await expect(l).toBeVisible();
      await (phone ? l.tap({ force: true }) : l.click({ force: true })); // the HUD medallions pulse when they are the next thing to press, so they are never "stable"
    };
    /** The bench is still while no part moves between two looks (a pulled part goes home to its tray place). */
    const still = async (): Promise<void> => {
      let last = '';
      await expect
        .poll(async () => {
          const now = JSON.stringify(await gf(page, (g) => g.probe.parts().map((p) => p.at)));
          const same = now === last;
          last = now;
          return same;
        }, { timeout: 15_000, intervals: [250] })
        .toBe(true);
    };
    const partAt = async (find: (p: Awaited<ReturnType<Gf['probe']['parts']>>[number]) => boolean): Promise<Px> => {
      const parts = await gf(page, (g) => g.probe.parts());
      const hit = parts.find(find);
      expect(hit, 'the part is on the bench').toBeDefined();
      return (hit as { at: Px }).at;
    };

    const api = await installApiFixture(page, { loggedIn: true });
    const host = await installDevvitStub(page);
    expect(fixPart, 'the tray holds a part that fixes today\'s machine').toBeDefined();

    // ---- splash -> Start ------------------------------------------------------------------------------------------------
    await page.goto('/splash.html');
    await expect(page.locator('h1').first()).toBeVisible();
    await expect.poll(() => host.channels(), { message: 'the splash subscribed to the day\'s channel' }).toContain('race_2026_12_14');
    await shot('1-splash');
    await press(page.locator('#start'));
    await expect.poll(() => host.expandedTo(), { message: 'Start asks the host to expand to the game' }).toMatch(/\/game\.html$/);
    const entry = await host.expandedTo();
    // Reddit would open the expanded view now; the test does the same.
    await page.goto(`${entry}?debug`);

    // ---- the bench boots, the letter ------------------------------------------------------------------------------------
    const begin = page.getByRole('button', { name: 'Begin the repair' });
    await expect(begin).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('canvas').first()).toBeAttached();
    await shot('2-letter');
    await press(begin);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('diagnose');
    expect(api.bodies('POST /api/race/start')).toHaveLength(1);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().ranked), { message: 'the server stamped the start: a ranked run' }).toBe(true);
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) {
      await shot('2b-coach');
      await press(skip); // the coach marks are for a first visit; a player who knows the game skips them
    }
    await still();

    // ---- X-ray ----------------------------------------------------------------------------------------------------------
    await press(page.getByRole('button', { name: 'X-ray lens' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().xray)).toBe(true);
    await shot('3-xray');

    // ---- tap the faulty part: it comes out ------------------------------------------------------------------------------
    await tapAt(await partAt((p) => p.socket === challenge.faultySocket && p.partId === challenge.faultyPartId));
    await expect.poll(() => gf(page, (g) => g.probe.parts().some((p) => p.socket === null))).toBe(true);
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toBe('fixing');
    await still();
    await shot('4-pulled');

    // ---- tap the right tray part, then its socket ------------------------------------------------------------------------
    await tapAt(await partAt((p) => p.socket === null && p.partId === fixPart));
    await expect.poll(() => gf(page, (g) => g.touch.selected()), { message: 'the tray part is chosen' }).toBe(fixPart);
    await shot('5-chosen');
    const socketAt = (await gf(page, (g) => g.probe.sockets())).find((s) => s.id === challenge.faultySocket);
    expect(socketAt, 'the faulty socket is on the bench').toBeDefined();
    await tapAt((socketAt as { at: Px }).at);
    await expect
      .poll(() => gf(page, (g, a) => g.probe.parts().some((p) => p.socket === a.socket && p.partId !== a.faulty), { socket: challenge.faultySocket, faulty: challenge.faultyPartId }), { message: 'the part is seated' })
      .toBe(true);
    await expect.poll(() => gf(page, (g) => g.touch.selected())).toBeNull();
    await still();
    await shot('6-seated');

    // ---- wind the key: a tap winds one unit, eight fill the spring --------------------------------------------------------
    const key = await partAt((p) => p.partId.startsWith('winding_key') && p.socket !== null);
    for (let i = 0; i < 8; i++) {
      await tapAt(key);
      await expect.poll(() => gf(page, (g) => g.state().windUnits)).toBe(i + 1);
    }
    await shot('7-wound');

    // ---- Run ---------------------------------------------------------------------------------------------------------------
    await press(page.getByRole('button', { name: 'Run the machine' }));
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase)).toMatch(/running|runsTrue/);
    await shot('8a-running');
    await expect.poll(() => gf(page, (g) => g.race.snapshot().phase), { timeout: 150_000, message: 'it runs true' }).toBe('runsTrue');
    await expect.poll(() => gf(page, (g) => g.race.snapshot().canFinish)).toBe(true);
    await shot('8-runs');

    // ---- Finish -> the score card ------------------------------------------------------------------------------------------
    await press(page.getByRole('button', { name: 'Finish and send your time' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('Repaired', { timeout: 20_000 });
    await shot('9-score');
    const [finish] = api.bodies<FinishRequest>('POST /api/race/finish');
    expect(finish, 'the finish request was sent').toBeDefined();
    expect(checkBuild(challenge, finish.build), 'the server would accept the build the game sent').toMatchObject({ ok: true });
    expect(finish.build).toEqual({ [challenge.faultySocket]: fixPart });
    expect(finish.swaps).toBe(1);
    expect(finish.runs, 'one press of Run is one run').toBe(1);
    expect(finish.helper).toBe(false);
    const kinds = (finish.actions ?? []).map((a) => a.kind);
    for (const [before, after] of [['xray', 'pull'], ['pull', 'seat'], ['seat', 'wind'], ['wind', 'run']] as const) {
      expect(kinds.indexOf(before), `${before} before ${after}`).toBeGreaterThanOrEqual(0);
      expect(kinds.indexOf(before)).toBeLessThan(kinds.lastIndexOf(after));
    }
    expect(kinds.filter((k) => k === 'pull')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'seat')).toHaveLength(1);

    // ---- Board ---------------------------------------------------------------------------------------------------------------
    await press(page.getByRole('tab', { name: 'Board' }));
    await expect(page.locator('#gf-sheet-title')).toHaveText('The honour roll');
    await expect(page.getByText('brassfox').first()).toBeVisible();
    await shot('10-board');

    // ---- Share ---------------------------------------------------------------------------------------------------------------
    await press(page.getByRole('tab', { name: 'Score' }));
    const share = page.getByRole('button', { name: /Reply as u\/tester/ });
    await expect(share).toBeEnabled();
    await press(share);
    await expect(page.getByRole('button', { name: 'Shared' })).toBeVisible();
    expect(api.bodies('POST /api/share')).toHaveLength(1);
    await shot('11-shared');

    expect(errors).toEqual([]);
  });
});
