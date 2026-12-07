// The fixture page's script: mounts the panels over a stand-in bench with a fake controller and a stubbed API.
// `?s=` picks the scene (see SCENES below); `?shared=1` makes Share answer 409; `?fail=` makes an endpoint fail
// (`ribbons`: 403, `stats`: 500); `?slow=1` delays every answer by 4 s so the loading states can be shot.

import { mountRaceUi } from '../../src/client/ui/race-ui';
import type { RaceState } from '../../src/client/game/race';
import { BOARD, CARD, fakeController, makeInit, PRACTICE_CARD } from './fixtures';
import type { FakeController, InitOptions } from './fixtures';
import { CLOSED_CARD, DUEL_STATE, GUILD_STATE, RICH_CARD, serveApi } from './p1-fixtures';

const q = new URLSearchParams(location.search);
const scene = q.get('s') ?? 'fixing';
// Scenes that need a click path (the ghost run, the town, a build on the bench, the flourish tray) are driven by tests/ui/shots.ts.
const FRIDAY = '2026-12-11';
const SATURDAY = '2026-12-12';

if (scene !== 'coach') localStorage.setItem('gearfolk:coach:v1', '1');
else localStorage.removeItem('gearfolk:coach:v1');
for (const key of Object.keys(localStorage)) if (key.startsWith('gearfolk:shared:') || key.startsWith('gearfolk:tip:') || key.startsWith('gearfolk:guild:')) localStorage.removeItem(key);
if (q.get('tips') !== '1') for (const tip of ['guild', 'ribbons', 'saboteur', 'board']) localStorage.setItem(`gearfolk:tip:${tip}`, '1');

const fail = q.get('fail');
const slow = q.get('slow') === '1';
const serve = serveApi({
  'GET /api/board': () => ({ body: { day: '2026-12-07', board: BOARD, live: { racers: 38, bestMs: 31_400, leadingGuild: 'teal' } } }),
  'POST /api/share': () => (q.get('shared') ? { status: 409, body: { error: 'Already shared today.' } } : { body: { ok: true } }),
  // `?remind=on` starts the toggle on; `?remind=refuse` makes Reddit refuse (the toggle drops away on the first tap).
  'POST /api/remind': (_u, init) => ({ body: q.get('remind') === 'refuse' ? { available: false } : { available: true, on: (JSON.parse(String(init?.body ?? '{}')) as { on: boolean }).on } }),
  'GET /api/guild': () => ({ body: scene === 'duel' ? DUEL_STATE : scene === 'member' ? { ...GUILD_STATE, guild: 'teal' } : GUILD_STATE }),
  ...(fail === 'ribbons' ? { 'GET /api/ribbons': () => ({ status: 403, body: { error: 'Finish the repair first.' } }) } : {}),
  ...(fail === 'stats' ? { 'GET /api/stats': () => ({ status: 500, body: { error: 'The workshop is out of ink.' } }) } : {}),
});
window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  new Promise((ok) => setTimeout(() => void serve(input, init).then(ok), slow ? 4000 : 200));

const loggedIn = scene !== 'loggedout';
const options: InitOptions = { loggedIn };
if (['member', 'duel'].includes(scene)) options.guild = 'teal';
if (['friday'].includes(scene)) options.day = FRIDAY;
if (['saturday', 'duel'].includes(scene)) {
  options.day = SATURDAY;
  options.saboteurCredit = 'tick_and_tock';
}
if (['returning'].includes(scene)) options.rankedDone = true;
options.guilds = GUILD_STATE.standings;
const init = makeInit(options);
if (init.user && q.get('remind') === 'on') init.user.remind = true;

const initial: Record<string, Partial<RaceState>> = {
  letter: { phase: 'letter', elapsedMs: 0 },
  saturday: { phase: 'letter', elapsedMs: 0 },
  coach: { phase: 'fixing' },
  runsTrue: { phase: 'runsTrue', status: 'runs', canFinish: true, elapsedMs: 38_400 },
  finished: { phase: 'finished', card: CARD, elapsedMs: 41_230 },
  rich: { phase: 'finished', card: RICH_CARD, elapsedMs: 41_230 },
  closed: { phase: 'finished', card: CLOSED_CARD, elapsedMs: 41_230 },
  practice: { phase: 'finished', card: PRACTICE_CARD, ranked: false, elapsedMs: 41_230 },
  loggedout: { phase: 'fixing', ranked: false },
};
const finishedScenes = ['finished', 'rich', 'closed', 'practice'];
const start: Partial<RaceState> = initial[scene] ?? (finishedScenes.includes(scene) ? {} : { phase: 'fixing' });

const ctrl = fakeController(start, { card: scene === 'closed' ? CLOSED_CARD : RICH_CARD });
const ui = mountRaceUi(document.getElementById('ui') as HTMLElement, ctrl, init);
window.__ui = ui;
window.__ctrl = ctrl;

declare global {
  interface Window {
    __ctrl: FakeController;
    __ui: ReturnType<typeof mountRaceUi>;
  }
}
