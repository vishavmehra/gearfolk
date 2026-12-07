import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '06',
    title: 'The scoring pipeline',
    subtitle:
      "scoreRun gives up to 800 for the repair. The server adds the day's bonuses, and the close adds two more. The medal is shown beside the score, not inside it.",
    w: 1440,
    h: 940,
    legend: ['client', 'server', 'key', 'plain', 'shared'],
  });
  const top = { top: true, align: 'left', pgap: 4, size: 13 };

  d.box(
    40,
    160,
    250,
    215,
    'The page reports',
    [
      'build: socket to part',
      'swaps, runs, Helper used',
      'X-ray count',
      'every command, with its time',
      'flourish decor',
    ],
    { kind: 'client', titleSize: 16, ...top }
  );
  d.box(
    40,
    395,
    250,
    215,
    'The server holds',
    [
      'start and finish stamps, so the time is its own',
      "the day's challenge, par and condition",
      "the player's Sharp Eye guess",
    ],
    { kind: 'server', titleSize: 16, ...top }
  );
  const chk = d.box(
    330,
    160,
    230,
    450,
    'checkBuild',
    [
      'Unlocked sockets only.',
      'Tray parts, with their counts.',
      'Then the mechanical solver runs the build.',
      'It must run, and for long enough.',
      'A build that does not run is refused with 422 and scores nothing.',
    ],
    { kind: 'shared', titleSize: 17, ...top, pgap: 8 }
  );
  d.arrow([
    [290, 267],
    [330, 267],
  ]);
  d.arrow([
    [290, 502],
    [310, 502],
    [310, 400],
    [330, 400],
  ]);

  d.group(600, 150, 350, 590, 'scoreRun: the repair, up to 800', {
    kind: 'key',
  });
  const fix = d.box(
    620,
    190,
    310,
    110,
    'Fix 300',
    [
      'The machine runs true: the intended part, or a near fix such as a gear of another size that still runs in band.',
    ],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );
  const spd = d.box(
    620,
    312,
    310,
    100,
    'Speed up to 250',
    [
      'Full marks at 45 seconds or less, falling in a straight line to 0 at 600 seconds.',
    ],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );
  const prc = d.box(
    620,
    424,
    310,
    130,
    'Precision up to 150',
    [
      "How close the machine's speed is to its target. The intended fix always earns full marks. 0 at the edge of the tolerance band.",
    ],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );
  const thr = d.box(
    620,
    566,
    310,
    150,
    'Thrift up to 100',
    [
      'Start at 100. Minus 15 for each swap after the first, 10 for each Run after the second, 40 for the Helper. Never below 0.',
    ],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );
  d.arrow([chk.r, [580, chk.cy], [580, 245], fix.l]);
  d.arrow([[580, chk.cy], [580, 362], spd.l]);
  d.arrow([[580, chk.cy], [580, 489], prc.l]);
  d.arrow([[580, chk.cy], [580, 641], thr.l]);
  d.arrow(
    [
      [580, 245],
      [580, 641],
    ],
    { noHead: true }
  );

  d.group(1000, 150, 400, 590, 'Added by the server at the finish', {
    kind: 'server',
  });
  d.box(
    1020,
    190,
    360,
    90,
    'Workshop condition',
    [
      "The day's modifier pays a fixed bonus: Stiff key +10, Fog +15, Crowded tray +20, Low lamp +25, Helper is out +30.",
    ],
    { kind: 'server', titleSize: 15, size: 12.5 }
  );
  d.box(
    1020,
    290,
    360,
    70,
    'Flourish up to +50',
    [
      "Decor on the machine's three anchors: half for filling them, half for variety.",
    ],
    { kind: 'server', titleSize: 15, size: 12.5 }
  );
  d.box(
    1020,
    370,
    360,
    100,
    'Clean Repair +50',
    [
      'No X-ray, no Helper, no wrong Run. The server takes the worse of what the page says and what the recorded actions show.',
    ],
    { kind: 'server', titleSize: 15, size: 12.5 }
  );
  d.box(
    1020,
    480,
    360,
    70,
    'Sharp Eye +40',
    ['For a correct guess made in the feed. The line is capped at 50.'],
    { kind: 'server', titleSize: 15, size: 12.5 }
  );
  d.box(
    1020,
    560,
    360,
    160,
    'Medal, shown not added',
    [
      'Par is a pure function of the challenge. Gold at or under par, Silver within 1.5 times par, Bronze otherwise. On repair days par runs 0:45 to 1:10: modelled times, to be tuned in playtests.',
    ],
    { kind: 'plain', titleSize: 15, size: 12.5 }
  );
  d.arrow([
    [950, 445],
    [1000, 445],
  ]);

  const tot = d.box(
    600,
    770,
    800,
    70,
    'Card total, then the board',
    [
      'The board ranks by total; a tie goes to the faster run. A practice card is scored the same way and written nowhere.',
    ],
    { kind: 'key', titleSize: 16, size: 13 }
  );
  d.arrow([
    [775, 740],
    [775, 770],
  ]);
  d.arrow([
    [1200, 740],
    [1200, 770],
  ]);
  d.box(
    40,
    640,
    520,
    200,
    'Added when the day closes',
    [
      'Originality up to 100: the fewer players who built the same thing, the more it is worth. A rare enough build earns the Rare Build seal.',
      'Ribbons: 5 each, up to 50, from other players.',
      'Closing a day twice changes nothing: every write is an absolute value.',
    ],
    { kind: 'server', titleSize: 16, ...top, pgap: 6 }
  );
  d.arrow(
    [
      [560, 805],
      [600, 805],
    ],
    { dashed: true }
  );
  d.text(
    40,
    870,
    'Sunday Grand Build: scored by its own function, grandBuildScore (stages built, time, swaps, Helper). It has no workshop condition, Encore or Sharp Eye.',
    { size: 13, italic: true }
  );
  return d;
}
