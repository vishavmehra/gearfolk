import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '11',
    title: 'The badge cabinet',
    subtitle:
      'Fourteen badges for long-term goals. Every badge is authored in one table; the server awards by id, and the client draws from the same table.',
    w: 1440,
    h: 900,
    legend: ['shared', 'server', 'data', 'client', 'key'],
  });
  const o = { top: true, size: 12.5, titleSize: 15, pgap: 4, align: 'left' };

  d.box(
    40,
    150,
    400,
    150,
    'One authored table',
    [
      "CABINET_BADGES in shared/badges.ts: id, name, a one-line hint in the town's voice, and a tier (brass, teal enamel or lamp gilt rim). No text ever comes from a payload.",
    ],
    { ...o, kind: 'shared' }
  );
  d.box(
    40,
    330,
    400,
    130,
    'award(uid, id, day)',
    [
      'Writes the id and the day into cabinet:{uid} only the first time (hSetNX), renews the 30-day expiry, and returns true only when the badge is new. Never throws.',
    ],
    { ...o, kind: 'server' }
  );
  d.box(
    40,
    490,
    400,
    100,
    'cabinet:{uid}',
    [
      'badge id to the day earned, and m:{machine} to the day that machine was first mended.',
    ],
    { ...o, kind: 'data' }
  );
  d.box(
    40,
    620,
    400,
    170,
    'In the page',
    [
      'The finish reply carries the badges that are new, so the score card can show them. A cabinet view draws every medallion; a locked one shows its hint when tapped.',
    ],
    { ...o, kind: 'client' }
  );
  d.arrow([
    [240, 300],
    [240, 330],
  ]);
  d.arrow([
    [240, 460],
    [240, 490],
  ]);
  d.arrow(
    [
      [240, 590],
      [240, 620],
    ],
    { dashed: true }
  );

  d.group(500, 150, 440, 640, 'Awarded at a ranked finish', { kind: 'server' });
  const rows = [
    ['First Repair', 'The first ranked finish.'],
    ['Seven Bells', 'A streak of seven days.'],
    ['Swift Hands', 'A true repair in under 30 seconds.'],
    ['Master Builder', 'Finish a Sunday Grand Build.'],
    ['Salt in the Gears', 'Mend a Saltwind machine.'],
    [
      'Whole Town Humming',
      'Every machine of the hosting town mended at least once.',
    ],
  ];
  rows.forEach(([n, t], i) =>
    d.box(520, 190 + i * 94, 400, 82, n, [t], { ...o, kind: 'server' })
  );
  d.text(
    520,
    760,
    'awardAtFinish never throws: the cabinet is never why a finish fails.',
    { size: 12.5, italic: true, wrap: 400 }
  );

  d.group(980, 150, 420, 400, 'Awarded when a day closes', { kind: 'key' });
  const crow = [
    [
      'Honour Roll',
      "First three of the day's final board, when three or more raced.",
    ],
    ["Saboteur's Pride", 'The designer of the Saturday design the town chose.'],
    [
      'Crown of the Cup',
      'Everyone who raced for the guild that won the week, on the Sunday that ends it.',
    ],
  ];
  crow.forEach(([n, t], i) =>
    d.box(1000, 190 + i * 116, 380, 104, n, [t], { ...o, kind: 'key' })
  );

  d.group(980, 580, 420, 210, 'Awarded where the feature finishes', {
    kind: 'plain',
  });
  d.box(
    1000,
    620,
    380,
    150,
    '',
    [
      'Gold Medal, Spotless Bench, Sharp Eye, Encore and Winder of the Great Clock are awarded where each of those features ends: a gold medal on the card, a clean repair, a correct Sharp Eye call, a finished Encore, and a wound Great Clock milestone.',
    ],
    { ...o, kind: 'plain', size: 12.5 }
  );
  return d;
}
