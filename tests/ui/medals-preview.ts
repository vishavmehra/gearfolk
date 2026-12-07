// The medals fixture page's script (lane MD): the panels over a stand-in bench with a fake controller, in the states the medals shots need.
// `?s=` picks the scene: letter, hud-gold, hud-silver, hud-bronze, score-clean, score-silver, score-bronze, board.

import type { ScoreCard } from '../../src/shared/api';
import { mountRaceUi } from '../../src/client/ui/race-ui';
import { CLEAN_BONUS, parFor } from '../../src/shared/race';
import { BOARD, CARD, fakeController, makeInit, PRACTICE_CARD } from './fixtures';

const scene = new URLSearchParams(location.search).get('s') ?? 'hud-gold';
localStorage.setItem('gearfolk:coach:v1', '1');
for (const key of Object.keys(localStorage)) if (key.startsWith('gearfolk:shared:') || key.startsWith('gearfolk:tip:')) localStorage.removeItem(key);
for (const tip of ['guild', 'ribbons', 'saboteur', 'board']) localStorage.setItem(`gearfolk:tip:${tip}`, '1');

window.fetch = (input: RequestInfo | URL): Promise<Response> => {
  const url = String(input);
  const body = url.includes('/api/board') ? { day: '2026-12-07', board: BOARD, live: { racers: 38, bestMs: 31_400 } } : { ok: true };
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
};

const init = makeInit();
const par = parFor(init.challenge);
const gold: ScoreCard = { ...CARD, par, medal: 'gold', clean: CLEAN_BONUS, total: CARD.total + CLEAN_BONUS };
const silver: ScoreCard = { ...CARD, par, medal: 'silver', ms: 61_400, speed: 190, total: 300 + 190 + 140 + 90 };
const bronze: ScoreCard = { ...PRACTICE_CARD, par, medal: 'bronze', ms: 112_000, speed: 150, clean: CLEAN_BONUS, total: 300 + 150 + 140 + 90 + CLEAN_BONUS };

const states = {
  letter: { phase: 'letter', elapsedMs: 0 },
  'hud-gold': { phase: 'fixing', elapsedMs: 38_000 },
  'hud-silver': { phase: 'fixing', elapsedMs: 62_000 },
  'hud-bronze': { phase: 'fixing', elapsedMs: 95_000 },
  'score-clean': { phase: 'finished', card: gold, elapsedMs: gold.ms },
  'score-silver': { phase: 'finished', card: silver, elapsedMs: silver.ms },
  'score-bronze': { phase: 'finished', card: bronze, ranked: false, elapsedMs: bronze.ms },
  board: { phase: 'fixing', elapsedMs: 38_000 },
} as const;

const ctrl = fakeController(states[scene as keyof typeof states] ?? states['hud-gold']);
const ui = mountRaceUi(document.getElementById('ui') as HTMLElement, ctrl, init);
window.__ui = ui;
window.__ctrl = ctrl;

declare global {
  interface Window {
    __ctrl: typeof ctrl;
    __ui: typeof ui;
  }
}
