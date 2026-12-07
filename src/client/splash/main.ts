// The inline splash: today's letter, a loop of today's machine showing its symptom, the live line and a Start medallion.
// Plain DOM, no three.js. The Start tap works from the first paint: it never waits for `/api/init`.

import '../styles/tokens.css';
import './splash.css';
import type { BoardResponse, GuildStanding, GuildStateResponse, InitResponse, Live } from '../../shared/api';
import { MACHINE_NAMES } from '../world/ui/copy';
import { paintMedallion, paintPaper, paintPlaque } from '../ui/paint-dom';
import { dayHeading, dayLabel, dayLine, dayStamp, GRAND_SYMPTOM, guildChips, guildSummary, liveLine, startLabel, startNote, symptomLine } from './format';
import { drawClock } from './clock';
import { asLive, watchLive } from './live';
import { watchShow } from '../show';
import { drawCondition, foggy, symptomShown } from './conditions';
import { mountSharpEye } from './sharp-eye';
import { handleStart } from './start';
import { mountLoop } from './video';

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const stage = byId('stage');
const video = byId<HTMLVideoElement>('loop');
const sign = byId('sign');
const letter = byId('letter');
const start = byId<HTMLButtonElement>('start');
const sharpEye = mountSharpEye({ stage });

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
      return await getJson<InitResponse>('/api/init/inline'); // the card never holds the faulty part (Sharp Eye)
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

/** Today's special-day stamp on the machine's window (Saboteur Saturday, Grand Build); nothing on an ordinary day. */
function drawStamp(init: InitResponse): void {
  const stamp = dayStamp(init);
  byId('stamp').hidden = stamp === null;
  if (stamp === null) return;
  setText('stamp-label', stamp.label);
  setText('stamp-credit', stamp.credit ?? '');
  byId('stamp-credit').hidden = stamp.credit === undefined;
}

/** The guild strip under the live line: one chip per guild, the leader lit. Hidden until a guild has a standing or a known lead. */
function drawGuilds(standings: readonly GuildStanding[] | undefined, leading: Live['leadingGuild']): void {
  const chips = guildChips(standings, leading);
  const list = byId('guilds');
  list.hidden = chips.length === 0;
  list.setAttribute('aria-label', guildSummary(chips));
  list.replaceChildren(
    ...chips.map((chip) => {
      const li = document.createElement('li');
      li.className = chip.lead ? 'guild is-lead' : 'guild';
      const pip = document.createElement('i');
      pip.className = `pip pip-${chip.guild}`;
      const name = document.createElement('b');
      name.textContent = chip.label;
      li.append(pip, name);
      // Only the leader shows its score: four scores do not fit a phone's width, and the gap to the leader is the story. All of them are read aloud.
      if (chip.lead) {
        if (chip.score !== null) li.append(` ${chip.score}`);
        const em = document.createElement('em');
        em.textContent = 'leads';
        li.append(em);
      }
      return li;
    })
  );
}

function render(init: InitResponse): void {
  const { challenge, today, postDay } = init;
  const isToday = postDay === today;
  const machine = MACHINE_NAMES[challenge.machine] ?? 'Machine';
  setText('day', init.isGrandBuildDay ? dayHeading(init, challenge.seasonDay, machine) : dayLine(challenge.seasonDay, machine, init.settings?.town));
  setText('letter-text', challenge.letter.message);
  setText('letter-from', `— ${challenge.letter.sender}`);
  setText('live-text', liveLine(init.live, isToday, init.preview));
  drawStamp(init);
  drawClock(init.greatClock);
  let standings = init.guilds;
  let lead = init.live.leadingGuild;
  drawGuilds(standings, lead);
  start.setAttribute('aria-label', startLabel(init, isToday));

  const note = startNote(init);
  byId('note').hidden = note === null;
  if (note !== null) setText('note', note);

  const symptom = byId('symptom');
  symptom.hidden = false;
  const line = init.isGrandBuildDay ? GRAND_SYMPTOM : symptomShown(challenge, symptomLine(challenge.symptom));
  symptom.textContent = isToday || init.preview ? line : `${dayLabel(postDay)}: ${line}`; // a preview has no real day to name

  signLabel = machine;
  sign.hidden = false;
  paintAll();

  drawCondition(challenge, stage);
  mountLoop(stage, video, challenge.machine, foggy(challenge) ? { kind: 'speed_ratio', ratio: 1 } : challenge.symptom, () => stage.classList.add('has-media')); // under the fog the loop shows no tell
  if (init.postKind === 'race' && !init.isGrandBuildDay) void sharpEye.start(symptomShown(challenge, symptomLine(challenge.symptom))); // under the fog the guess is made blind
  watchLive({
    day: postDay,
    realtime: isToday,
    poll: async () => asLive((await getJson<BoardResponse>(`/api/board?day=${encodeURIComponent(postDay)}`)).live),
    onClock: drawClock,
    onLive: (live) => {
      setText('live-text', liveLine(live, isToday, init.preview));
      sharpEye.nudge();
      if (live.leadingGuild === lead) return;
      // The leader moved: mark it now, then fetch the standings so the scores match the new order (a failed fetch keeps the marker only).
      lead = live.leadingGuild;
      drawGuilds(standings, lead);
      void getJson<GuildStateResponse>(`/api/guild?day=${encodeURIComponent(postDay)}`).then(
        (res) => {
          standings = res.standings;
          drawGuilds(standings, lead);
        },
        () => undefined
      );
    },
  });
}

void loadInit().then((init) => {
  if (init) render(init);
  else setText('live-text', 'The workshop is still waking. You can start anyway.');
});

// Opening night (a season's last day): the show plays over the card, lit on the machine's window; the Start tap works again as soon as it ends or is skipped. No sound inline.
watchShow({ spot: () => stage.getBoundingClientRect() });
