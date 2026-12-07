import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '12',
    title: 'Two towns, one week',
    subtitle:
      'The week has a shape. Monday is gentle, the workshop gets harder to Saturday, and Sunday is a different kind of day.',
    w: 1440,
    h: 900,
    legend: ['client', 'key', 'server', 'plain'],
  });
  const o = { top: true, size: 12.5, titleSize: 15, pgap: 4 };

  const days = [
    [
      'Mon',
      'Fair weather',
      'No condition. The gentlest repair of the week.',
      'plain',
    ],
    ['Tue', 'Stiff key or Fog', 'Mild conditions start here.', 'server'],
    ['Wed', 'Fog, Stiff key or Crowded tray', 'Three to draw from.', 'server'],
    [
      'Thu',
      'Crowded tray, Fog or Helper is out',
      'The Helper may be missing.',
      'server',
    ],
    [
      'Fri',
      'Crowded tray, Helper is out or Low lamp',
      'The lamp can be dim.',
      'server',
    ],
    [
      'Sat',
      'Low lamp or Helper is out',
      "Saboteur Saturday: players' own designed fault.",
      'key',
    ],
    [
      'Sun',
      'Grand Build',
      'The Music Box in seven stages. No fault, no condition, no Encore.',
      'key',
    ],
  ];
  const w = 185;
  days.forEach(([dn, t, body, kind], i) => {
    d.box(40 + i * 197, 190, w, 150, dn + ': ' + t, [body], {
      ...o,
      kind,
      align: 'left',
    });
  });
  d.arrow(
    [
      [60, 168],
      [1380, 168],
    ],
    { color: '#C9A227', sw: 3 }
  );
  d.text(
    60,
    150,
    'The mean condition bonus climbs every day from Tuesday (12.5 points) to Saturday (27.5).',
    { size: 13, bold: true, fill: '#5B3A24' }
  );
  d.text(
    40,
    372,
    'Bonuses, from the code: Stiff key +10, Fog +15, Crowded tray +20, Low lamp +25, Helper is out +30. A condition a day cannot honour is never picked (see diagram 07).',
    { size: 13, wrap: 1360 }
  );

  d.group(40, 430, 660, 390, 'Two towns', { kind: 'client' });
  d.box(
    60,
    468,
    620,
    150,
    'Tockton: a town of music boxes and mills',
    [
      'Six machines, each with a district that wakes when it is mended: Music Box (Music Box Row), Carousel (Carousel Green), Windmill (Windmill Hill), Clock Tower (Clock Tower Square), Well (The Well Court), Belfry (Belfry Lane).',
    ],
    { ...o, kind: 'client', align: 'left' }
  );
  d.box(
    60,
    630,
    620,
    170,
    'Saltwind: a harbour town',
    [
      'Two machines: Winch (Winch Quay) and Lighthouse (Lantern Pier). Its story: the lighthouse and winches stopped the night the tide clock stopped.',
    ],
    { ...o, kind: 'client', align: 'left' }
  );

  d.group(740, 430, 660, 390, 'Which town a subreddit hosts', {
    kind: 'server',
  });
  d.box(
    760,
    468,
    620,
    110,
    'The Town setting, chosen by moderators',
    [
      'Tockton, Saltwind, or Rotate by season: odd seasons are Tockton, even seasons are Saltwind. Letters, machines, districts and the town view follow it.',
    ],
    { ...o, kind: 'server', align: 'left' }
  );
  d.box(
    760,
    590,
    620,
    100,
    'Saturdays and Sundays',
    [
      "Saturday: players design a fault from fixed lists during the week and vote; the most-voted design is that Saturday's challenge. Choices are ids, never free text.",
    ],
    { ...o, kind: 'key', align: 'left' }
  );
  d.box(
    760,
    702,
    620,
    98,
    'The default',
    [
      'Tockton is the default: a payload with no town, or an unknown town id, means Tockton.',
    ],
    { ...o, kind: 'plain', align: 'left' }
  );
  return d;
}
