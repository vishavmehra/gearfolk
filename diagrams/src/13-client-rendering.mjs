import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '13',
    title: 'The two faces of the client',
    subtitle:
      'A light card in the feed, a full workshop one tap away. Each is its own entrypoint, so the feed never pays for the three.js scene.',
    w: 1440,
    h: 920,
    legend: ['client', 'shared', 'server', 'plain'],
  });
  const o = { top: true, size: 12.5, titleSize: 15, pgap: 4, align: 'left' };

  d.group(40, 150, 420, 650, 'In the feed: splash.html, inline', {
    kind: 'client',
  });
  d.box(
    60,
    188,
    380,
    120,
    'Plain DOM and CSS',
    [
      "No three.js and no scroll. Taps only, so the feed keeps its scrolling. It paints the day's letter, the symptom, the workshop condition, the Sharp Eye choice and the Great Clock gauge from the init reply.",
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    320,
    380,
    100,
    'The machine loop',
    [
      "A short muted video of today's machine, when its files exist. If they are missing, a painted sign shows instead. Every file is optional.",
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    432,
    380,
    120,
    'The Start tap',
    [
      'Reddit expands a post only for a trusted gesture, so the expand request is made inside the click handler. The function is deliberately synchronous, and a test pins that.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    564,
    380,
    100,
    'Live podium',
    [
      "The day's realtime channel updates the standing and the Great Clock gauge while the post is on screen.",
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    676,
    380,
    104,
    'The Gazette: gazette.html',
    [
      'Inline: a compact podium and one button. Expanded: the full edition, which may scroll. Also plain DOM.',
    ],
    { ...o, kind: 'client' }
  );

  d.group(500, 150, 440, 650, 'Expanded: game.html', { kind: 'client' });
  d.arrow(
    [
      [440, 492],
      [500, 492],
    ],
    { label: 'expand', at: [470, 478] }
  );
  d.box(
    520,
    188,
    400,
    580,
    'How the page boots',
    [
      "1. Start what needs no world: the workshop models, the shared materials, and GET /api/init for the challenge. When it arrives, queue the race machine's models. The town, the trunk, the letter's envelope and the parcel are not fetched at all.",
      '2. The engine builds the world while those download.',
      '3. The bench is set from the challenge, and one race controller is built.',
      '4. The shaders are compiled behind the page, the first picture is drawn, and only then does the race clock start and POST /api/race/start stamp the server.',
      '5. The DOM panels mount over the canvas: letter, HUD medallions, score card, board. The touch layer reads the bench.',
    ],
    { ...o, kind: 'client', pgap: 12, size: 13.5 }
  );

  d.group(980, 150, 420, 650, 'What the page is made of', { kind: 'plain' });
  d.box(
    1000,
    188,
    380,
    112,
    'touch/',
    [
      'Pointer events become commands: pull, seat, wind. The same commands go on a bus the controller records, and a replay feeds recorded ones back through the same executor.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    1000,
    312,
    380,
    112,
    'world/',
    [
      'The bench: stage, machines, parts, lighting, audio, and a frame cap for the 2D page. Built on the @iwsdk/core engine layer, which wraps three.js.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    1000,
    436,
    380,
    104,
    'ui/ and game/',
    [
      'DOM panels over the canvas, the race plan, the live board, Encore, the ghost replay.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    1000,
    552,
    380,
    100,
    'On demand only',
    [
      '"See Tockton" builds the town on the first ask. It is 4.4 MiB of models that the race never loads.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    1000,
    664,
    380,
    116,
    'shared/',
    [
      'Pure code the server also imports: the solver, scoring, the challenge, the content tables. The page and the server cannot disagree about a build.',
    ],
    { ...o, kind: 'shared' }
  );

  d.text(
    40,
    828,
    'Verified in a desktop browser by the test suite. Frame rate and memory on a real phone inside the Reddit app have not been measured yet.',
    { size: 13, italic: true, wrap: 1360 }
  );
  return d;
}
