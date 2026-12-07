import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '07',
    title: 'How a daily challenge is made',
    subtitle:
      'A pure function of the UTC day. The server, the page and the tests all call it and always get the same answer. No Math.random anywhere.',
    w: 1440,
    h: 930,
    legend: ['shared', 'key', 'server', 'plain'],
  });
  const steps = [
    [
      '1',
      'Which town, which weekday',
      'The Town setting (Tockton, Saltwind, or rotate by season) picks the pool. A Sunday is the Grand Build: the Music Box, built in seven stages, with no fault, no condition and no Encore.',
    ],
    [
      '2',
      'Which machine',
      "The pool is every machine of that town that has a fault. Each cycle of n days takes a seeded shuffle of the pool (FNV-1a into mulberry32), and the first slot is moved off yesterday's machine. So a season shows each machine in turn, never the same one two days running.",
    ],
    [
      '3',
      'Which fault',
      "One of that machine's faults, chosen by the cycle and a hash of the machine. Faults come from the authored repairs plus every gear or spring socket a hand can reach and pull out clean.",
    ],
    [
      '4',
      'The tray',
      "The intended part, every honest alternative (a part that also runs in band), and decoys: 2 on a weekday, 4 on a weekend, with the near fixes first. Shuffled by the day's seed.",
    ],
    [
      '5',
      'The workshop condition',
      'Tuesday to Saturday draw from a ramp that gets harder through the week. A condition the day cannot honour is never picked: no Stiff key on a machine with no key, no Crowded tray without spare parts.',
    ],
    [
      '6',
      'The letter',
      "Written in the town's voice, with a tone taken from the symptom: too fast, too slow, or stops soon. Seeded by the day.",
    ],
  ];
  steps.forEach(([n, t, body], i) => {
    const y = 150 + i * 118;
    d.box(40, y, 780, 104, t, [body], {
      kind: i === 5 ? 'key' : 'shared',
      titleSize: 16,
      size: 13,
      align: 'left',
      top: true,
      padL: 56,
      pad: 14,
    });
    d.num(40 + 26, y + 26, n, { r: 14 });
    if (i < 5)
      d.arrow([
        [430, y + 104],
        [430, y + 118],
      ]);
  });
  d.box(
    870,
    150,
    530,
    92,
    'Inputs',
    [
      'The UTC day, the day the season began, and the hosting town. Nothing from the client.',
    ],
    { kind: 'server', titleSize: 16, size: 13, align: 'left', top: true }
  );
  d.arrow([
    [870, 196],
    [820, 196],
  ]);
  const out = d.box(
    870,
    700,
    530,
    130,
    'The Challenge',
    [
      'day, season day, machine, letter, faulty socket and part, unlocked sockets, tray, symptom, condition.',
      "The page also gets the conditions' rules (lens uses, Helper, key slack, fog) from the same data.",
    ],
    { kind: 'key', titleSize: 16, size: 13, align: 'left', top: true, pgap: 5 }
  );
  d.arrow([
    [820, 760],
    [870, 760],
  ]);
  d.group(870, 275, 530, 395, 'Why it is always solvable and fair', {
    kind: 'shared',
  });
  d.box(
    890,
    310,
    490,
    340,
    '',
    [
      "A fault is a (machine, socket, wrong part) that the solver itself calls broken. The fix is the blueprint's intended part, and it is always in the tray.",
      'The same checkBuild and solver judge a build on the server and in the page, so they cannot disagree.',
      'The solver is deterministic: same input, same output, whatever the order of its arrays.',
      'Tests sweep 400 consecutive days: every day has a machine, a fault the solver calls broken, exactly one intended fix, and every condition appears at least once. The same sweep covers the Encore faults.',
      'Not yet checked: that the pars feel right to real players. They are modelled times.',
    ],
    { kind: 'plain', size: 13, align: 'left', top: true, pgap: 7 }
  );
  return d;
}
