import { Diagram, tw, wrap } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '03',
    title: 'One ranked run, request by request',
    subtitle:
      'From the feed card to the score card. The server stamps the clock, re-checks the build with the solver and scores the run; the page only reports what the player did.',
    w: 1440,
    h: 1000,
    legend: ['client', 'server', 'data', 'reddit', 'key'],
  });
  const X = { splash: 200, game: 470, server: 800, redis: 1070, rt: 1305 };
  const heads = [
    ['splash', 'Feed card', 'splash.html', 'client'],
    ['game', 'Game page', 'game.html', 'client'],
    ['server', 'Hono /api', 'server', 'server'],
    ['redis', 'Redis', 'this install', 'data'],
    ['rt', 'Realtime', 'channel race_YYYY_MM_DD', 'reddit'],
  ];
  for (const [k, t, sub, kind] of heads)
    d.box(X[k] - 100, 150, 200, 62, t, [sub], {
      kind,
      titleSize: 16,
      size: 12.5,
    });
  d.text(40, 165, 'Step', { size: 13, bold: true, fill: '#6E5A47' });

  let y = 252;
  let n = 0;
  const gutter = (cy) => d.num(56, cy, ++n, { r: 12 });
  const msg = (from, to, label, o = {}) => {
    gutter(y);
    d.arrow(
      [
        [X[from], y],
        [X[to], y],
      ],
      { label, at: [(X[from] + X[to]) / 2, y - 13], dashed: o.dashed }
    );
    y += o.gap ?? 54;
  };
  const note = (k, w, lines, kind = 'key') => {
    const inner = w - 20;
    const count = lines.flatMap((l) => wrap(l, inner, 13)).length;
    const h = Math.ceil(count * 17.2 + 18);
    gutter(y + h / 2 - 20);
    d.box(X[k] - w / 2, y - 20, w, h, '', lines, { kind, size: 13, pad: 10 });
    y += h + 14;
  };

  msg(
    'splash',
    'server',
    'GET /api/init/inline: letter and symptom, without the answer'
  );
  msg('splash', 'game', 'Start tap: the expanded view opens');
  msg('game', 'server', 'GET /api/init: challenge, viewer, board, settings');
  msg('server', 'redis', 'post record, user record, board rows');
  msg('game', 'server', 'POST /api/race/start, after the first frame is drawn');
  msg(
    'server',
    'redis',
    'hSetNX run:{day}:{uid} start (the first stamp stays)'
  );
  note(
    'game',
    320,
    [
      'The player seats, pulls, winds and runs. The page records every command with its time.',
    ],
    'client'
  );
  msg(
    'game',
    'server',
    'POST /api/race/finish: build, swaps, runs, helper, xrays, actions, decor'
  );
  note(
    'server',
    400,
    [
      "Parse and clamp (16 KB cap). Ranked only if the player is signed in and the post's day is today (UTC); anything else is practice.",
      'checkBuild: only unlocked sockets, tray parts and counts, then the solver. A build that does not run is refused (422).',
    ],
    'server'
  );
  msg(
    'server',
    'redis',
    'hSetNX run finish: only the request that wins this is ranked'
  );
  note(
    'server',
    400,
    [
      "ms = the server's finish stamp minus its start stamp.",
      'scoreRun, medal and par, Clean Repair, flourish, Sharp Eye.',
    ],
    'key'
  );
  msg(
    'server',
    'redis',
    'zAdd lb:{day}, run card, streak, season total, town wakes'
  );
  msg(
    'server',
    'redis',
    'Great Clock turn, flair, cabinet badges (never block the run)'
  );
  msg(
    'server',
    'rt',
    "publish the board on the day's channel, at most once a second"
  );
  msg('rt', 'splash', 'live line and board refresh on every open post', {
    dashed: true,
  });
  msg('server', 'game', '{ card, board, live, newBadges }: the score card');
  d.h = y + 50;
  const life = Object.values(X).map(
    (x) =>
      `<path d="M${x} 212 V${d.h - 56}" stroke="#B8A88F" stroke-width="2" stroke-dasharray="6 6" fill="none"/>`
  );
  d.parts.unshift(...life);
  void tw;
  return d;
}
