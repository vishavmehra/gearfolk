import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '02',
    title: 'Devvit Web architecture',
    subtitle:
      'devvit.json names four entry points, one Hono server, three scheduler tasks, three menu items, four triggers and three settings. All of it ships as one app, gearfolk-race.',
    w: 1440,
    h: 900,
    legend: ['client', 'server', 'shared', 'data', 'reddit'],
  });

  d.group(30, 150, 260, 690, 'post.entrypoints', { kind: 'plain' });
  d.group(310, 150, 360, 690, 'Client (Vite 7, dist/client)', {
    kind: 'client',
  });
  d.group(700, 150, 340, 690, 'Server (Hono, dist/server)', { kind: 'server' });
  d.group(1080, 150, 330, 305, 'Reddit calls the server', { kind: 'reddit' });
  d.group(1080, 470, 330, 370, 'The server calls Reddit', { kind: 'reddit' });

  const e1 = d.box(
    50,
    195,
    220,
    70,
    'default',
    ['splash.html, inline in the feed'],
    { kind: 'plain', titleSize: 16, size: 13 }
  );
  const e2 = d.box(50, 360, 220, 70, 'game', ['game.html, expanded view'], {
    kind: 'plain',
    titleSize: 16,
    size: 13,
  });
  const e3 = d.box(
    50,
    445,
    220,
    70,
    '_direct_launch',
    ['game.html, opened from a link'],
    { kind: 'plain', titleSize: 16, size: 13 }
  );
  const e4 = d.box(50, 575, 220, 70, 'gazette', ['gazette.html, inline'], {
    kind: 'plain',
    titleSize: 16,
    size: 13,
  });

  const sp = d.box(
    330,
    180,
    320,
    120,
    'Splash page',
    [
      'Plain DOM, no three.js, so it loads fast in the feed. Letter, looping video, live line, Sharp Eye, Great Clock gauge. Taps only.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );
  const gm = d.box(
    330,
    335,
    320,
    190,
    'Game page',
    [
      'three.js through @iwsdk/core on a flat page. The bench scene, touch layer (drag, tap, circular wind), DOM panels for the HUD, letter, checklist, score card, board, season, cabinet and town. Audio and haptics.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );
  const gz = d.box(
    330,
    555,
    320,
    120,
    'Gazette page',
    [
      'The daily newspaper, drawn from /api/gazette. Podium, honours, guilds, Town League, Great Clock.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );
  d.text(
    330,
    700,
    'Every page imports src/shared: the types of every endpoint (shared/api.ts) and the same race core the server runs.',
    { size: 13, wrap: 320, italic: true }
  );

  d.arrow([e1.r, [300, e1.cy], [300, sp.cy], sp.l]);
  d.arrow([e2.r, [300, e2.cy], [300, 400], [330, 400]]);
  d.arrow([e3.r, [300, e3.cy], [300, 460], [330, 460]]);
  d.arrow([e4.r, [300, e4.cy], [300, gz.cy], gz.l]);

  d.arrow(
    [
      [650, sp.cy],
      [685, sp.cy],
    ],
    { noHead: true }
  );
  d.arrow(
    [
      [650, gm.cy],
      [685, gm.cy],
    ],
    { noHead: true }
  );
  d.arrow(
    [
      [650, gz.cy],
      [685, gz.cy],
    ],
    { noHead: true }
  );
  d.arrow(
    [
      [685, gz.cy],
      [685, 230],
      [720, 230],
    ],
    { label: '/api/*', at: [685, 440], lanchor: 'end', lcolor: '#3B2617' }
  );

  const api = d.box(
    720,
    190,
    145,
    130,
    '/api/*',
    [
      'init, race/start, race/finish, board, gazette, guild, ribbon, encore, sharp-eye, tip, show, remind, flair, share',
    ],
    { kind: 'server', titleSize: 16, size: 12 }
  );
  const internal = d.box(
    875,
    190,
    145,
    130,
    '/internal/*',
    [
      'cron/rollover, cron/race-post, cron/opening-night, menu/*, triggers/*, settings validation',
    ],
    { kind: 'server', titleSize: 16, size: 12 }
  );
  const core = d.box(
    720,
    360,
    300,
    215,
    'src/server/core',
    [
      'Race: race, board, challenge, replay.',
      'Day: rollover, close, gazette, post, time.',
      'Players: user, season, flair, share, guild, ribbons.',
      'Features: badges, clock, encore, sharp-eye, tip, remind, show, saboteur, town, league, settings.',
    ],
    { kind: 'server', titleSize: 16, size: 13, align: 'left' }
  );
  const shared = d.box(
    720,
    625,
    300,
    190,
    'src/shared (pure TypeScript)',
    [
      'race: challenge, score, medals, conditions, Encore, Sharp Eye.',
      'sim: the mechanical solver.',
      'content: blueprints, parts, towns, letters.',
    ],
    { kind: 'shared', titleSize: 16, size: 13, align: 'left' }
  );
  d.arrow([api.b, [api.cx, 340], [api.cx, core.y]]);
  d.arrow([internal.b, [internal.cx, core.y]]);
  d.arrow([core.b, shared.t], { both: true });

  const sch = d.box(
    1100,
    185,
    290,
    88,
    'Scheduler',
    [
      "rollover 00:00 UTC, race-post at the mod's hour, opening-night 20:00 UTC",
    ],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const menu = d.box(
    1100,
    283,
    290,
    78,
    'Mod menu and settings',
    [
      "Post today's race, close a day, opening night. Settings: post hour, Town League, Town.",
    ],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const trg = d.box(
    1100,
    371,
    290,
    70,
    'Triggers',
    ['App install, app upgrade, comment delete, post delete.'],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  d.arrow(
    [
      [1060, sch.cy],
      [1060, trg.cy],
    ],
    { noHead: true }
  );
  for (const b of [sch, menu, trg])
    d.arrow([b.l, [1060, b.cy]], { noHead: true });
  d.arrow([
    [1060, 255],
    [1020, 255],
  ]);

  const rds = d.cyl(
    1100,
    505,
    290,
    110,
    'Redis',
    [
      'Per-install store. Hashes, sorted sets and strings, with a 30-day expiry on user keys.',
    ],
    { size: 13 }
  );
  const rt = d.box(
    1100,
    630,
    290,
    70,
    'Realtime',
    ["Sends board and Great Clock messages on the day's channel."],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const rapi = d.box(
    1100,
    712,
    290,
    55,
    'Reddit API',
    ['Posts, comments, flair, snoovatars.'],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const nt = d.box(1100, 778, 290, 50, 'Push (beta) and global Redis', [], {
    kind: 'reddit',
    titleSize: 15,
    size: 12,
    dashed: true,
  });
  d.arrow([core.r, [1060, core.cy], [1060, 560]], { noHead: true });
  d.arrow(
    [
      [1060, 560],
      [1060, 803],
    ],
    { noHead: true }
  );
  for (const b of [rds, rt, rapi, nt]) d.arrow([[1060, b.cy], b.l], {});
  return d;
}
