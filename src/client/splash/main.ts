// The inline splash: today's letter, a loop of today's machine showing its symptom, the live line and a Start medallion.
// Plain DOM, no three.js. The Start tap works from the first paint: it never waits for `/api/init`.

import '../styles/tokens.css';
import './splash.css';
import type { BoardResponse, InitResponse } from '../../shared/api';
import { MACHINE_NAMES } from '../world/ui/copy';
import { paintMedallion, paintPaper, paintPlaque } from '../ui/paint-dom';
import { dayLabel, liveLine, startNote, symptomLine } from './format';
import { asLive, watchLive } from './live';
import { handleStart } from './start';
import { mountLoop } from './video';

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const stage = byId('stage');
const video = byId<HTMLVideoElement>('loop');
const sign = byId('sign');
const letter = byId('letter');
const start = byId<HTMLButtonElement>('start');

// ---- Start: first thing wired, and synchronous ------------------------------------------------------------------------

let launching = false;
start.addEventListener('click', (event) => {
  if (launching) return;
  launching = true;
  window.setTimeout(() => (launching = false), 1500);
  handleStart(event);
});

// ---- Painted faces (see ui/paint-dom.ts): repainted whenever their boxes change size ------------------------------------

let signLabel = '';
const paintAll = (): void => {
  paintPaper(letter, { rule: false });
  paintMedallion(start, { glyph: 'repair', label: 'Start' });
  if (!sign.hidden) paintPlaque(sign, { label: signLabel });
};
let painting = 0;
const resizeObserver = new ResizeObserver(() => {
  cancelAnimationFrame(painting);
  painting = requestAnimationFrame(paintAll);
});
for (const el of [letter, start, sign]) resizeObserver.observe(el);
paintAll();

// ---- Data -------------------------------------------------------------------------------------------------------------

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

/** `/api/init`, tried three times: a cold start of the server should not leave the card blank. */
async function loadInit(): Promise<InitResponse | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await getJson<InitResponse>('/api/init');
    } catch (err) {
      console.warn('init failed', err);
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  return null;
}

const setText = (id: string, text: string): void => {
  byId(id).textContent = text;
};

function render(init: InitResponse): void {
  const { challenge, today, postDay } = init;
  const isToday = postDay === today;
  const machine = MACHINE_NAMES[challenge.machine] ?? 'Machine';
  setText('day', `Day ${challenge.seasonDay} · ${machine}`);
  setText('letter-text', challenge.letter.message);
  setText('letter-from', `— ${challenge.letter.sender}`);
  setText('live-text', liveLine(init.live, isToday));
  start.setAttribute('aria-label', isToday ? "Start today's repair" : 'Practice this repair');

  const note = startNote(init);
  byId('note').hidden = note === null;
  if (note !== null) setText('note', note);

  const symptom = byId('symptom');
  symptom.hidden = false;
  symptom.textContent = isToday ? symptomLine(challenge.symptom) : `${dayLabel(postDay)}: ${symptomLine(challenge.symptom)}`;

  signLabel = machine;
  sign.hidden = false;
  paintAll();

  mountLoop(stage, video, challenge.machine, challenge.symptom, () => stage.classList.add('has-media'));
  watchLive({
    day: postDay,
    realtime: isToday,
    poll: async () => asLive((await getJson<BoardResponse>(`/api/board?day=${encodeURIComponent(postDay)}`)).live),
    onLive: (live) => setText('live-text', liveLine(live, isToday)),
  });
}

void loadInit().then((init) => {
  if (init) render(init);
  else setText('live-text', 'The workshop is still waking. You can start anyway.');
});
