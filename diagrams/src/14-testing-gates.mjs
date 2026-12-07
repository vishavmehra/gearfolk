import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '14',
    title: 'How a change earns its place',
    subtitle:
      'The gates a change goes through before it is merged, and the one upload command that follows. The app is never published.',
    w: 1440,
    h: 900,
    legend: ['shared', 'server', 'key', 'warn'],
  });
  const o = { top: true, size: 12.5, titleSize: 15, pgap: 4, align: 'left' };

  d.text(40, 150, 'The gates, in order', { size: 15, bold: true });
  const gates = [
    [
      '1  Types',
      'npm run test:types',
      'tsc --build over client, server and shared, plus the test projects.',
    ],
    ['2  Lint', 'npm run lint', 'eslint over src and tests.'],
    [
      '3  Unit tests',
      'npm run test:unit',
      'vitest run: the logic, the routes, the DOM panels, the content.',
    ],
    [
      '4  Build',
      'npm run build',
      'vite build of the client entrypoints and the server bundle.',
    ],
    [
      '5  Hygiene',
      'npm run check',
      'tools/check-clean.sh: forbidden names, no outbound link in the app, nothing that navigates away, one Markdown file, no publish command.',
    ],
    [
      '6  Browser',
      'npm run test:e2e',
      'Playwright on Chromium: phone 390x844 touch and desktop 1280x800.',
    ],
  ];
  const w = 210;
  gates.forEach(([t, cmd, body], i) => {
    const x = 40 + i * 227;
    d.box(x, 175, w, 170, t, [cmd, body], {
      ...o,
      kind: i === 5 ? 'key' : 'server',
      size: 12.5,
    });
    if (i < 5)
      d.arrow([
        [x + w, 260],
        [x + 227, 260],
      ]);
  });
  d.box(
    720,
    380,
    680,
    80,
    'Then: devvit upload',
    [
      'The build goes to the private test subreddit and is installed there. deploy runs types, unit and check first, then uploads.',
    ],
    { ...o, kind: 'key' }
  );
  d.box(
    40,
    380,
    650,
    80,
    'Never: a public release',
    [
      'The app stays private. The hygiene gate fails if a launch or publish command appears in a script or workflow.',
    ],
    { ...o, kind: 'warn' }
  );
  d.arrow([
    [1275, 345],
    [1275, 380],
  ]);

  d.group(40, 500, 1360, 300, 'What the unit tests hold in place', {
    kind: 'shared',
  });
  d.box(
    60,
    538,
    320,
    240,
    'The rules (tests/shared)',
    [
      'The solver and checkBuild, scoring and medals, the seed and the pool.',
      'Sweeps of 400 consecutive days: every day has a machine, a fault the solver calls broken, one intended fix and a fix in the tray. The same sweep covers Encore faults and Sharp Eye options.',
      'Great Clock goals and milestones.',
    ],
    { ...o, kind: 'shared', pgap: 7 }
  );
  d.box(
    400,
    538,
    320,
    240,
    'The server (tests/server)',
    [
      'Requests go to the real Hono app through app.request, against an in-memory stand-in for Redis and Reddit.',
      'The close, the rollover, the board, guilds, ribbons, badges, the Great Clock, Encore, Sharp Eye, the league and reminders, including repeats and out-of-order calls.',
    ],
    { ...o, kind: 'server', pgap: 7 }
  );
  d.box(
    740,
    538,
    320,
    240,
    'The page (tests/ui, splash, touch, town)',
    [
      'DOM panels and the inline card, touch gestures to commands, the town and its dressing, the machine models and sockets, the audio and the render gate.',
    ],
    { ...o, kind: 'shared' }
  );
  d.box(
    1080,
    538,
    300,
    240,
    'The repository (tests/docs)',
    [
      'The README keeps its required sections for players and moderators and ends with the developer notes.',
    ],
    { ...o, kind: 'shared', pgap: 7 }
  );
  return d;
}
