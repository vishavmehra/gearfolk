// The fixture page's script: mounts the panels over a stand-in bench with a fake controller and a stubbed API.
// `?s=` picks the scene: letter, fixing, runsTrue, finished, practice, board, coach, loggedout. `?shared=1` makes Share answer 409.

import { mountRaceUi } from '../../src/client/ui/race-ui';
import { BOARD, CARD, fakeController, makeInit, PRACTICE_CARD } from './fixtures';
import type { FakeController } from './fixtures';

const q = new URLSearchParams(location.search);
const scene = q.get('s') ?? 'fixing';

if (scene !== 'coach') localStorage.setItem('gearfolk:coach:v1', '1');
else localStorage.removeItem('gearfolk:coach:v1');
localStorage.removeItem('gearfolk:shared:2026-12-07:vishav');

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// The server is not here: answer the three calls the panels make.
window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input);
  const wait = (r: Response): Promise<Response> => new Promise((ok) => setTimeout(() => ok(r), 200));
  if (url.startsWith('/api/board')) return wait(json({ day: '2026-12-07', board: BOARD, live: { racers: 38, bestMs: 31_400 } }));
  if (url.startsWith('/api/share')) return wait(q.get('shared') ? json({ error: 'Already shared today.' }, 409) : json({ ok: true }));
  if (url.startsWith('/api/flair')) {
    const on = (JSON.parse(String(init?.body ?? '{}')) as { on: boolean }).on;
    return wait(json({ on, preview: 'Gearfolk · best 742 · 3-day streak' }));
  }
  return Promise.resolve(json({ error: 'not found' }, 404));
};

const loggedIn = scene !== 'loggedout';
const init = makeInit({ loggedIn });
const initial = {
  letter: { phase: 'letter' as const, elapsedMs: 0 },
  coach: { phase: 'fixing' as const },
  runsTrue: { phase: 'runsTrue' as const, status: 'runs' as const, canFinish: true, elapsedMs: 38_400 },
  finished: { phase: 'finished' as const, card: CARD, elapsedMs: 41_230 },
  practice: { phase: 'finished' as const, card: PRACTICE_CARD, ranked: false, elapsedMs: 41_230 },
  loggedout: { phase: 'fixing' as const, ranked: false },
}[scene as 'letter'] ?? {};

const ctrl = fakeController(initial);
const ui = mountRaceUi(document.getElementById('ui') as HTMLElement, ctrl, init);
window.__ui = ui;

declare global {
  interface Window {
    __ctrl: FakeController;
    __ui: ReturnType<typeof mountRaceUi>;
  }
}
window.__ctrl = ctrl;
