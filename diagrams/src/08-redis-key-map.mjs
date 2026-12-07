import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '08',
    title: 'What the app stores',
    subtitle:
      'Every key is built in one file, keys.ts. Any key that holds a player id is given a 30-day expiry after each write, so expiry is the deletion path.',
    w: 1440,
    h: 960,
    legend: ['data', 'server', 'key', 'plain'],
  });
  const L = {
    kind: 'data',
    align: 'left',
    top: true,
    size: 13,
    titleSize: 15,
    pgap: 3,
  };

  d.group(40, 150, 420, 740, 'Per day: the suffix is the UTC date', {
    kind: 'data',
  });
  d.box(
    56,
    188,
    388,
    190,
    'The race',
    [
      "run:{day}:{uid}  the player's card",
      'lb:{day}  the board, a sorted set of totals',
      'names:{day}, ms:{day}  names, exact time',
      'stats:{day}, streaks:{day}, share:{day}',
      'fp:{day}  build fingerprints, for originality',
    ],
    L
  );
  d.box(
    56,
    388,
    388,
    150,
    "The day's extras",
    [
      'enc:{day}, encrun:{day}:{uid}  Encore',
      'sharp:{day}, sharpn:{day}  Sharp Eye guesses and tally',
      'rib:{day}, ribv:{day}:{uid}  ribbons',
      'badges:{day}, closed:{day}',
    ],
    L
  );
  d.box(
    56,
    548,
    388,
    130,
    'Guilds and posts',
    [
      'gld:{day}, gm:{day}:{guild}, g:{day}',
      'daypost:{day}, gazpost:{day}, rollover:{day}',
      'gazette:{day}, tip:{day}',
    ],
    L
  );
  d.box(
    56,
    688,
    388,
    186,
    'Saturday',
    [
      'sab:{sat}  designs, by designer id',
      'sabv:{sat}, sabu:{sat}:{uid}  votes and who voted',
      'sabpick:{sat}  the chosen design and its challenge',
    ],
    L
  );

  d.group(500, 150, 420, 360, 'Per player', { kind: 'data' });
  d.box(
    516,
    188,
    388,
    130,
    'user:{uid}',
    [
      'A hash: the Reddit username, streak and best streak, the last day raced, a 14-day record, the flair choice and season totals. Guild, badge and reminder choice are written by their own code.',
    ],
    { ...L }
  );
  d.box(
    516,
    328,
    388,
    100,
    'cabinet:{uid}',
    [
      "The Tinkerer's cabinet: badge id to the day earned, and one entry per machine repaired.",
    ],
    L
  );
  d.box(
    516,
    438,
    388,
    62,
    'season:{n}',
    ['A sorted set: player id to season total.'],
    L
  );
  d.text(
    500,
    535,
    'All of these, and every key above that names a player, are renewed to 30 days after each write. No key outlives the promise made in the Your data section.',
    { size: 13, wrap: 420, italic: true }
  );

  d.group(500, 640, 420, 250, 'Per week, season and install', { kind: 'data' });
  d.box(
    516,
    678,
    388,
    200,
    'Config and standing data',
    [
      'cfg  season start; no player data',
      'post:{postId}  kind, day, sticky',
      "town  each district's awake day",
      'cup:{week}  guild cup totals',
      'gc:{week}  the Great Clock: turns and goals',
      "show:{S}  the season's show, 2-day expiry",
      'remind:users, remind:off',
    ],
    L
  );

  d.group(960, 150, 440, 330, 'Global Redis: shared by every install', {
    kind: 'key',
  });
  d.box(
    976,
    188,
    408,
    120,
    'league:{week}',
    [
      "One score per subreddit per week, written at each day's close. The Gazette reads the top ten back. A subreddit that opts out takes no part.",
    ],
    { ...L, kind: 'key' }
  );
  d.box(
    976,
    318,
    408,
    140,
    'leaguemeta:{subreddit}',
    [
      'A display line for each subreddit that takes part: its name, nothing about its players.',
    ],
    { ...L, kind: 'key' }
  );

  d.group(960, 520, 440, 370, 'What we do not store', { kind: 'plain' });
  d.box(
    976,
    558,
    408,
    316,
    '',
    [
      'No name or text typed by a player: the game has no free-text input.',
      'The app keeps no email, IP address, device id or token. Identity is the Reddit user id that Devvit supplies to the server.',
      'No link of any kind is shown in the game.',
      'No outbound network access: devvit.json asks for Redis, realtime and the Reddit API only, with no HTTP permission.',
      'All data lives in the Redis of this app, plus the league rows above.',
    ],
    { kind: 'plain', size: 13, align: 'left', top: true, pgap: 8 }
  );
  return d;
}
