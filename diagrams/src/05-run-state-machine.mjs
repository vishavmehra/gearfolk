import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '05',
    title: 'The run, as a state machine',
    subtitle:
      'The phases are the ones in src/client/game/race.ts. The server decides afterwards whether the finish is ranked or practice.',
    w: 1440,
    h: 880,
    legend: ['client', 'server', 'key', 'warn', 'plain'],
  });
  const W = 164;
  const xs = Array.from({ length: 7 }, (_, i) => 50 + i * 200);
  const y = 170;
  const H = 150;
  const feed = d.box(
    xs[0],
    y,
    W,
    H,
    'Feed card',
    [
      'Sharp Eye: one optional guess of four parts. It locks when the run starts.',
    ],
    { kind: 'client', titleSize: 16, size: 12.5 }
  );
  const load = d.box(
    xs[1],
    y,
    W,
    H,
    'loading',
    [
      'Start opens the bench. The models and shaders load; the first frame is drawn.',
    ],
    { kind: 'client', titleSize: 16, size: 12.5 }
  );
  const letter = d.box(
    xs[2],
    y,
    W,
    H,
    'letter',
    [
      "Symptom, par and medals, the day's condition. The server stamps the start. Begin, or the first touch.",
    ],
    { kind: 'client', titleSize: 16, size: 12.5 }
  );
  const diag = d.box(
    xs[3],
    y,
    W,
    H,
    'diagnose',
    [
      'The clock starts at 0. Pull a part, pick from the tray, seat it, wind the key.',
    ],
    { kind: 'client', titleSize: 16, size: 12.5 }
  );
  const running = d.box(
    xs[4],
    y,
    W,
    H,
    'running',
    [
      'The solver runs the build and says: runs true, runs wrong, jams, incomplete.',
    ],
    { kind: 'client', titleSize: 16, size: 12.5 }
  );
  const true_ = d.box(
    xs[5],
    y,
    W,
    H,
    'runsTrue',
    ['It ran true for long enough. Finish is offered.'],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );
  const fin = d.box(
    xs[6],
    y,
    W,
    H,
    'finished',
    ['The score card, with the medal, rows and board.'],
    { kind: 'key', titleSize: 16, size: 12.5 }
  );

  d.arrow([feed.r, load.l], { label: 'Start', lift: 14 });
  d.arrow([load.r, letter.l]);
  d.arrow([letter.r, diag.l], { label: 'Begin', lift: 14 });
  d.arrow([diag.r, running.l], { label: 'Run', lift: 14 });
  d.arrow([running.r, true_.l], { label: 'true', lift: 14 });
  d.arrow([true_.r, fin.l], { label: 'Finish', lift: 14 });

  const fix = d.box(
    830,
    400,
    190,
    135,
    'fixing',
    [
      'A wrong Run: change something and Run again. Each Run counts for thrift.',
    ],
    { kind: 'warn', titleSize: 16, size: 12.5 }
  );
  d.arrow(
    [
      [xs[4] + 40, y + H],
      [xs[4] + 40, 400],
    ],
    { label: 'wrong', at: [xs[4] + 32, 360], lanchor: 'end' }
  );
  d.arrow(
    [
      [xs[4] + W - 40, 400],
      [xs[4] + W - 40, y + H],
    ],
    { label: 'Run again', at: [xs[4] + W - 32, 360], lanchor: 'start' }
  );

  const aids = d.box(
    430,
    400,
    370,
    135,
    'On the bench, any time',
    [
      'X-ray lens: shows what turns inside (Low lamp allows one look).',
      'Helper: points at the fix, costs 40 thrift (off on some days).',
      'Checklist parchment: seven steps, crossed off by tap.',
      'Flourish: decor on three anchors, for style points.',
    ],
    { kind: 'client', titleSize: 15, size: 12.5, align: 'left', top: true }
  );
  d.arrow(
    [
      [xs[3] + 82, y + H],
      [xs[3] + 82, 400],
    ],
    { dashed: true, noHead: true }
  );

  const gate = d.box(
    1060,
    400,
    330,
    135,
    'Ranked or practice?',
    [
      "The server decides, never the page. Ranked needs: signed in, the post's day is today (UTC), the first finish, and a start stamp.",
    ],
    { kind: 'server', titleSize: 16, size: 13 }
  );
  d.arrow([
    [xs[6] + 82, y + H],
    [xs[6] + 82, 400],
  ]);
  d.arrow(
    [
      [xs[5] + 82, y + H],
      [xs[5] + 82, 400],
    ],
    { dashed: true, label: 'Finish', at: [xs[5] + 82, 360], lanchor: 'middle' }
  );

  const ranked = d.box(
    470,
    600,
    500,
    200,
    'Ranked finish',
    [
      "Time is the server's own: finish stamp minus start stamp.",
      "On the day's board; the streak moves; the season total grows.",
      'The town district wakes; the Great Clock turns once.',
      'Cabinet badges may unlock. Medal, Clean Repair and Sharp Eye are added.',
      'Encore is offered, unless the machine has too few faults (the Belfry) or it is a Grand Build Sunday.',
    ],
    { kind: 'key', titleSize: 16, size: 13, align: 'left', top: true }
  );
  const prac = d.box(
    1010,
    600,
    380,
    200,
    'Practice finish',
    [
      'A past day, signed out, or a repeat of today. The score card shows the same rows, but nothing is written and nothing reaches the board.',
    ],
    { kind: 'plain', titleSize: 16, size: 13 }
  );
  d.arrow([
    [1110, 535],
    [1110, 570],
    [720, 570],
    [720, 600],
  ]);
  d.arrow([
    [1300, 535],
    [1300, 600],
  ]);

  const after = d.box(
    50,
    600,
    390,
    200,
    'After the card',
    [
      'Encore: three more faults on one clock.',
      'Board, Season (14-day calendar, cabinet), Town view.',
      'Reply as u/you, Remind me, streak flair: all optional.',
      'Watch the top run as a ghost replay on your own bench.',
    ],
    { kind: 'client', titleSize: 16, size: 13, align: 'left', top: true }
  );
  d.arrow([ranked.l, after.r]);
  void [fix, aids, gate, prac];
  return d;
}
