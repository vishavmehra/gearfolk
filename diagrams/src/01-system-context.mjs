import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '01',
    title: 'System context',
    subtitle:
      'Who plays Gearfolk, where it runs, and which parts of Reddit it uses. Everything lives inside Reddit: there is no outside server.',
    w: 1440,
    h: 840,
  });

  d.group(340, 150, 660, 235, 'Reddit post: three entry pages', {
    kind: 'client',
  });
  d.group(
    340,
    425,
    660,
    365,
    'Gearfolk app: one Devvit Web install per subreddit',
    { kind: 'server' }
  );
  d.group(1050, 150, 350, 640, 'Reddit platform', { kind: 'reddit' });

  const players = d.box(
    40,
    195,
    240,
    140,
    'Players',
    [
      'Phone or desktop, in the Reddit feed. Everyone in a subreddit gets the same machine on the same UTC day.',
    ],
    { kind: 'plain' }
  );
  const mods = d.box(
    40,
    455,
    240,
    130,
    'Moderators',
    [
      'App settings: race post hour, Town, Town League. Mod menu: post the race, close a day, opening night.',
    ],
    { kind: 'plain' }
  );
  d.text(
    40,
    640,
    'Arrows from the server go to Reddit services. The scheduler calls the server.',
    { size: 13, wrap: 240, italic: true }
  );

  const feed = d.box(
    360,
    190,
    195,
    180,
    'Feed card',
    [
      'splash.html, inline. Plain DOM and a looping video. Letter, live line, Sharp Eye, Great Clock gauge, Start.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );
  const game = d.box(
    575,
    190,
    195,
    180,
    'Game view',
    [
      'game.html, expanded. The 3D bench, HUD, letter, score card, board, town, season, cabinet.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );
  d.box(
    790,
    190,
    195,
    180,
    'Gazette post',
    [
      'gazette.html, inline. The daily newspaper: podium, honours, guilds, league, Great Clock.',
    ],
    { kind: 'client', titleSize: 16, size: 13 }
  );

  const server = d.box(
    360,
    470,
    620,
    100,
    'Hono server (dist/server/index.cjs)',
    [
      '/api/* for the three pages. /internal/* for the scheduler, the mod menu and the triggers.',
    ],
    { kind: 'server' }
  );
  const core = d.box(
    360,
    620,
    300,
    140,
    'Race core and mechanical solver',
    [
      'Shared TypeScript: the daily challenge, scoring, medals, conditions, Encore and the solver. The server and the pages run the same code.',
    ],
    { kind: 'shared', titleSize: 16, size: 13 }
  );
  const redis = d.cyl(
    690,
    620,
    290,
    140,
    'Redis (this install)',
    [
      'Runs, boards, streaks, cabinet, Great Clock, guilds, Gazette. Keys that hold a user id expire after 30 days.',
    ],
    { size: 13 }
  );

  const sched = d.box(
    1080,
    190,
    290,
    90,
    'Scheduler',
    [
      "00:00 UTC daily job, a one-off job at the mod's post hour, 20:00 UTC opening night.",
    ],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const rt = d.box(
    1080,
    300,
    290,
    90,
    'Realtime',
    ['One channel per day: live board, Great Clock nudges, opening night.'],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const api = d.box(
    1080,
    410,
    290,
    120,
    'Reddit API',
    [
      "Creates the race and Gazette posts and the sticky comment. Reads comments for the Townsfolk's tip. Sets flair. Reads snoovatars.",
    ],
    { kind: 'reddit', titleSize: 16, size: 13 }
  );
  const push = d.box(
    1080,
    550,
    290,
    80,
    'Push notifications',
    ['Opt-in daily reminder. A Reddit beta, so it may be refused.'],
    { kind: 'reddit', titleSize: 16, size: 13, dashed: true }
  );
  const gred = d.cyl(
    1080,
    650,
    290,
    120,
    'Global Redis',
    [
      'Written by every public install: a weekly Town League table of subreddit names, scores and counts. Never a user id.',
    ],
    { size: 13 }
  );

  d.arrow([players.r, [320, players.cy], [320, feed.cy], feed.l]);
  d.arrow([feed.r, game.l], { label: 'Start', lift: 18 });
  d.arrow(
    [
      [900, 385],
      [900, 470],
    ],
    { label: '/api/*', at: [930, 427], lanchor: 'start', both: true }
  );
  d.arrow([mods.r, server.l], {
    label: 'settings,\nmenu',
    at: [320, 497],
    lift: 18,
  });
  d.arrow(
    [
      [510, 570],
      [510, 620],
    ],
    {
      label: 'same code',
      at: [535, 596],
      lanchor: 'start',
      noHead: true,
      dashed: true,
    }
  );
  d.arrow(
    [
      [835, 570],
      [835, 620],
    ],
    { both: true }
  );

  d.arrow([server.r, [1030, server.cy]], { noHead: true });
  d.arrow(
    [
      [1030, 235],
      [1030, 710],
    ],
    { noHead: true }
  );
  d.arrow([[1030, 235], sched.l], { both: true });
  for (const t of [rt, api, push, gred]) d.arrow([[1030, t.cy], t.l]);
  return d;
}
