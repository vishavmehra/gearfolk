import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '15',
    title: 'Who is trusted with what',
    subtitle:
      'The page is a view and a request. The server decides identity, time, ranking and the result, and it re-checks every build with the same solver.',
    w: 1440,
    h: 960,
    legend: ['client', 'server', 'data', 'reddit', 'warn'],
  });
  const o = { top: true, size: 12.5, titleSize: 15, pgap: 4, align: 'left' };

  d.group(40, 150, 360, 590, 'The page: untrusted', { kind: 'client' });
  d.box(
    60,
    188,
    320,
    170,
    'It sends',
    [
      'The build (socket to part), its counts of swaps, Runs and Helper calls, the commands it recorded, a Sharp Eye choice, a vote or a guild choice. Ids from authored lists, never text.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    370,
    320,
    170,
    'It never sends',
    [
      'A name, free text, a user id, a time, a score or a rank. The game has no text input, so there is nothing to type and nothing to filter.',
    ],
    { ...o, kind: 'client' }
  );
  d.box(
    60,
    552,
    320,
    170,
    'It cannot decide',
    [
      'Its own clock, its own score, whether a run is ranked, or whether a build runs. All of these are re-derived on the server.',
    ],
    { ...o, kind: 'client' }
  );

  d.group(450, 150, 520, 590, 'The server: Hono on Devvit, decides', {
    kind: 'server',
  });
  const checks = [
    [
      'Who',
      'The user id comes from the Devvit request context, never from the body.',
    ],
    [
      'What shape',
      'The body must be a small JSON object (16 KB cap). Counts are clamped; ids must be in the authored tables.',
    ],
    [
      'When',
      "The server stamps the start and the finish itself, once (hSetNX). The page's clock is only for display.",
    ],
    [
      'Ranked or not',
      "Ranked only if signed in and the post's day is today (UTC). Anything else is practice and is never written.",
    ],
    [
      'Does it run',
      "checkBuild repeats the page's check with the same solver: unlocked sockets, the tray's parts and counts, then a run. Failure is a 422.",
    ],
    [
      'Clean Repair',
      'The server takes the worse of what the page claims and what its recorded actions show.',
    ],
    [
      'Twice is safe',
      'One ranked card per player per day. A retry gets the same card. Closing a day twice changes nothing.',
    ],
  ];
  checks.forEach(([t, b], i) =>
    d.box(470, 188 + i * 76, 480, 70, t, [b], {
      ...o,
      kind: 'server',
      size: 12,
      titleSize: 14,
      pgap: 2,
    })
  );

  d.group(1020, 150, 380, 330, "Redis: the app's own", { kind: 'data' });
  d.box(
    1040,
    188,
    340,
    130,
    'Only what diagram 08 lists',
    [
      'Every key is built in keys.ts. Any key that holds a player id is renewed to 30 days after each write, so it expires.',
    ],
    { ...o, kind: 'data' }
  );
  d.box(
    1040,
    330,
    340,
    130,
    'Global Redis, league only',
    [
      'One score per subreddit per week, from public subreddits that have not opted out. No player ids.',
    ],
    { ...o, kind: 'data' }
  );

  d.group(1020, 510, 380, 230, 'Reddit, through the Devvit API', {
    kind: 'reddit',
  });
  d.box(
    1040,
    548,
    340,
    176,
    'What the app asks of Reddit',
    [
      'It creates the daily race and Gazette posts and a pinned comment. It sets a user\'s flair only if they opted in. It posts "Reply as u/you" only when a player taps it. Permissions in devvit.json are Redis, realtime and the Reddit API. There is no HTTP permission, so the app calls no other service.',
    ],
    { ...o, kind: 'reddit' }
  );

  d.arrow(
    [
      [400, 445],
      [450, 445],
    ],
    { both: true }
  );
  d.arrow(
    [
      [970, 330],
      [1020, 330],
    ],
    { both: true }
  );
  d.arrow(
    [
      [970, 640],
      [1020, 640],
    ],
    { both: true }
  );

  d.box(
    40,
    770,
    1360,
    118,
    'What a determined player can still do',
    [
      "Share a solution with a friend, or read the page's network traffic. Neither can change the clock, the rank or the result of a build, because those come from the server.",
      "Known gap: the game page's init reply still carries the faulty part, so someone reading it before pressing Start could answer the Sharp Eye guess correctly. It is worth 40 points, and the guess locks the moment a run starts.",
      'Not yet proven on real Reddit: realtime delivery between two devices, the posted comment and flair writes, the league, and push reminders. They are covered by tests against a stand-in, not by a playtest.',
    ],
    { ...o, kind: 'warn', size: 12.5, pgap: 6 }
  );
  return d;
}
