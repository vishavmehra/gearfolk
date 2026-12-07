import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '09',
    title: 'The Great Clock',
    subtitle:
      'One ranked finish winds the clock one turn, once per player per day. Three goals a week dress the town in bunting, lanterns and fireworks.',
    w: 1440,
    h: 900,
    legend: ['client', 'server', 'data', 'key'],
  });
  const o = { align: 'left', top: true, size: 13, titleSize: 15, pgap: 4 };

  const a = d.box(
    40,
    150,
    600,
    100,
    'A ranked finish',
    [
      "The finish route has made this run the player's one ranked run for the day. A practice run is never ranked, so it never winds the clock.",
    ],
    { ...o, kind: 'server' }
  );
  const b = d.box(
    40,
    285,
    600,
    120,
    'Once per player per day',
    [
      "A marker field, gc, is set on the player's run hash with hSetNX. A retry or a parallel request finds it taken and only reads the clock. A crash between marker and count loses a turn rather than doubling one.",
    ],
    { ...o, kind: 'server' }
  );
  const c = d.box(
    40,
    440,
    600,
    90,
    'Count the turn',
    [
      "hIncrBy on gc:{week}, a hash that holds turns and the week's goals. No player id is stored in it. It expires two days after the week ends.",
    ],
    { ...o, kind: 'data' }
  );
  const e = d.box(
    40,
    565,
    600,
    100,
    'Does the turn land exactly on a goal?',
    [
      'milestoneOf(turns, goals) gives 0 to 3. Only the request whose turn equals a goal sends the nudge, so there is one message per milestone.',
    ],
    { ...o, kind: 'key' }
  );
  const f = d.box(
    40,
    700,
    600,
    120,
    "Realtime nudge on the day's race channel",
    [
      'A clock message carries the week, turns, goals and milestone. Open posts redraw the gauge at once. The page never trusts the milestone it is sent: it recomputes it from turns and goals.',
    ],
    { ...o, kind: 'client' }
  );
  d.arrow([
    [340, 250],
    [340, 285],
  ]);
  d.arrow([
    [340, 405],
    [340, 440],
  ]);
  d.arrow([
    [340, 530],
    [340, 565],
  ]);
  d.arrow(
    [
      [340, 665],
      [340, 700],
    ],
    { label: 'yes', at: [362, 682], lanchor: 'start' }
  );

  d.group(700, 150, 700, 330, 'The goals of a week', { kind: 'key' });
  d.box(
    720,
    190,
    320,
    130,
    'A new town',
    [
      "25, 75 and 150 turns. One turn is one player's ranked finish on one day, so the middle goal is about eleven finishers a day.",
    ],
    { ...o, kind: 'key', size: 12.5 }
  );
  d.box(
    1060,
    190,
    320,
    130,
    'After the first week',
    [
      "The middle goal is last week's turns, rounded to 5 and never under 15. The first goal is a third of it and the third is twice it.",
    ],
    { ...o, kind: 'key', size: 12.5 }
  );
  d.box(
    720,
    335,
    660,
    125,
    'Worked through the formula',
    [
      'Last week 75 turns gives 25, 75, 150, the defaults. Last week 300 gives 100, 300, 600. A very quiet week of 9 gives 5, 15, 30. The counter starts again every Monday 00:00 UTC (ISO week).',
    ],
    { ...o, kind: 'plain', size: 13 }
  );

  d.group(700, 510, 700, 310, 'What the town looks like', { kind: 'client' });
  const ps = [
    [
      'Goal 1',
      'Bunting',
      'Pennants in brass, teal, cream and lamp light, strung between the lamp posts and up to the roofs.',
    ],
    [
      'Goal 2',
      'Lanterns',
      'Warm paper lanterns hang from the same swags, with a soft halo as night comes on.',
    ],
    [
      'Goal 3',
      'Fireworks',
      'Rockets and shells of sparks over the town. Held still under reduced motion.',
    ],
  ];
  ps.forEach(([g, n, t], i) => {
    const x = 720 + i * 224;
    d.box(x, 550, 208, 140, g + ': ' + n, [t], {
      kind: 'client',
      titleSize: 15,
      size: 13,
    });
  });
  d.text(
    720,
    712,
    'The gauge on the score card and the Gazette shows the same three goals. It is hidden when the server sends no clock, so an older server or a failed init leaves the card as it was.',
    { size: 13, wrap: 660 }
  );
  d.text(
    720,
    768,
    'Not yet seen live: the dressings are covered by unit and browser tests, not yet seen in the Reddit feed on a phone.',
    { size: 13, wrap: 660, italic: true }
  );
  return d;
}
