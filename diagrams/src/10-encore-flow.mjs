import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '10',
    title: 'Encore: three more faults',
    subtitle:
      'After the ranked repair a player may go on to three faults of the same machine, back to back on one server clock. It is a second board, not extra points.',
    w: 1440,
    h: 900,
    legend: ['client', 'server', 'data', 'key', 'shared'],
  });
  const o = { align: 'left', top: true, size: 13, titleSize: 15, pgap: 5 };

  d.text(40, 150, "The player's side of one Encore", { size: 15, bold: true });
  const a = d.box(
    40,
    175,
    300,
    160,
    '1  Offered after the card',
    [
      'The score card offers "Encore: three more faults, one clock" when the day has one. It does not appear on a Sunday Grand Build or on a machine with fewer than three other faults.',
    ],
    { ...o, kind: 'client' }
  );
  const b = d.box(
    380,
    175,
    300,
    160,
    '2  POST /api/encore/start',
    [
      'Refused unless this is a race post, it is today (UTC), and the player has a ranked card for the day. Then the server stamps its own clock and starts a fresh attempt: stage 0, no wrong Runs, no Helper calls.',
    ],
    { ...o, kind: 'server', size: 12.5 }
  );
  const c = d.box(
    720,
    175,
    300,
    160,
    '3  Stage 1, 2, 3',
    [
      'Each stage is an ordinary repair on the same machine, with a new fault and its own tray. The page sends the stage number, the build, and its count of wrong Runs and Helper calls.',
    ],
    { ...o, kind: 'client', size: 12.5 }
  );
  const e = d.box(
    1060,
    175,
    340,
    160,
    '4  The third stage ends it',
    [
      "The server adds the penalties to the elapsed time and writes it to the Encore board only if it beats the player's best of the day. The reply says the rank and whether it improved.",
    ],
    { ...o, kind: 'server', size: 12.5 }
  );
  d.arrow([a.r, b.l]);
  d.arrow([b.r, c.l]);
  d.arrow([c.r, e.l]);
  d.arrow(
    [
      [870, 335],
      [870, 385],
      [530, 385],
      [530, 335],
    ],
    { dashed: true, label: 'next stage, once the build runs', at: [700, 385] }
  );

  d.group(40, 440, 640, 410, 'What the server decides', { kind: 'server' });
  d.box(
    60,
    478,
    600,
    112,
    'Which three faults',
    [
      "A seeded shuffle of the machine's other faults, keyed on the day and the machine. They differ from the day's own fault and from each other, and sit in three different sockets when the machine has that many. Every player gets the same three, and so does a test.",
    ],
    { ...o, kind: 'shared', size: 12.5 }
  );
  d.box(
    60,
    600,
    600,
    112,
    'Only the next stage, only a build that runs',
    [
      'A stage other than the next one is refused with 409. The build goes through the same checkBuild as the daily repair and is refused with 422 if it does not run. A repeated stage, from a lost reply or a retry, is answered again without a second write.',
    ],
    { ...o, kind: 'server', size: 12.5 }
  );
  d.box(
    60,
    722,
    600,
    112,
    'Penalties only grow',
    [
      'The counts are clamped (at most 60 wrong Runs and 20 Helper calls), and a later request that names fewer than an earlier one keeps the earlier count, so a page cannot lower its own penalty.',
    ],
    { ...o, kind: 'server', size: 12.5 }
  );

  d.group(720, 440, 680, 410, 'The time and the board', { kind: 'data' });
  d.box(
    740,
    478,
    640,
    116,
    'Time = elapsed + penalties',
    [
      "Elapsed time is the server's clock from the start stamp to the third stage. Add 10 seconds for each Run that did not run true and 30 seconds for each Helper call, because the Helper points at the fix.",
    ],
    { ...o, kind: 'key', size: 12.5 }
  );
  d.box(
    740,
    604,
    640,
    116,
    'Stored in two places',
    [
      "encrun:{day}:{uid} holds the attempt (start, stage, wrong, helpers, ms). enc:{day} is a sorted set of each player's best time in milliseconds; the board reads its ten fastest with the viewer's own row.",
    ],
    { ...o, kind: 'data', size: 12.5 }
  );
  d.box(
    740,
    730,
    640,
    104,
    'Not part of the score',
    [
      "The Encore never changes the card's total or the main board. It has its own board, a section of the Board tab. A day with no Encore simply shows no offer, and nothing waits on it.",
    ],
    { ...o, kind: 'plain', size: 12.5 }
  );
  return d;
}
