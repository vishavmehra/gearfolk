import { Diagram } from './lib.mjs';

export default function build() {
  const d = new Diagram({
    id: '04',
    title: 'The daily loop',
    subtitle:
      'One UTC day from midnight to midnight. The scheduler opens and closes the day; between the two, the whole subreddit races the same machine.',
    w: 1440,
    h: 900,
    legend: ['server', 'client', 'key', 'plain'],
  });
  const X0 = 70;
  const X1 = 1370;
  const xh = (h) => X0 + ((X1 - X0) * h) / 24;
  const top = { top: true, align: 'left', pgap: 6, size: 13.5 };

  d.add(
    `<rect x="${X0}" y="392" width="${X1 - X0}" height="18" rx="9" fill="#EDDCC5" stroke="#5B3A24" stroke-width="2"/>`
  );
  d.add(
    `<rect x="${X0 + 2}" y="394" width="${xh(20) - X0 - 2}" height="14" rx="7" fill="#F8EBBE"/>`
  );
  for (const h of [0, 6, 12, 18, 24]) {
    d.add(
      `<line x1="${xh(h)}" y1="386" x2="${xh(h)}" y2="416" stroke="#5B3A24" stroke-width="2"/>`
    );
    d.text(
      h === 24 ? xh(h) - 8 : xh(h),
      422,
      h === 24
        ? '24:00 = next 00:00 UTC'
        : `${String(h).padStart(2, '0')}:00 UTC`,
      {
        size: 13,
        anchor: h === 0 ? 'start' : h === 24 ? 'end' : 'middle',
        bold: true,
      }
    );
  }
  d.text(
    X0 + 24,
    362,
    'The day, in UTC. Dark bar: the day the player sees. Light bar: until the night job.',
    { size: 13, italic: true }
  );

  d.box(
    50,
    150,
    590,
    205,
    '00:00 UTC: rollover job',
    [
      '1  Close yesterday: originality points, ribbon bonus, guild table, weekly cup, category badges, flair.',
      "2  Write this subreddit's score to the Town League (public subreddits that have not opted out).",
      "3  Post yesterday's Gazette, once.",
      "4  Post today's race and its sticky comment, once. Run twice, it changes nothing.",
    ],
    { kind: 'server', titleSize: 17, ...top, pgap: 5 }
  );
  d.arrow([
    [xh(0) + 2, 355],
    [xh(0) + 2, 390],
  ]);

  d.box(
    690,
    150,
    300,
    160,
    "Mod's post hour",
    [
      'If the mod set a later hour, the rollover schedules a one-off race-post job for that hour. If scheduling fails, the race goes up at midnight.',
    ],
    { kind: 'server', titleSize: 16, dashed: true, ...top }
  );
  d.arrow(
    [
      [xh(9), 310],
      [xh(9), 390],
    ],
    { dashed: true }
  );

  d.box(
    1040,
    150,
    330,
    160,
    '20:00 UTC: opening-night job',
    [
      "Runs every day, acts only on the season's last day, and only once. One realtime message starts the theatre show on every open post.",
    ],
    { kind: 'server', titleSize: 16, ...top }
  );
  d.arrow([
    [xh(20), 310],
    [xh(20), 390],
  ]);

  d.group(50, 460, 880, 370, 'While the day is open', { kind: 'client' });
  d.box(
    70,
    500,
    270,
    310,
    'The ranked race',
    [
      'Read the letter, repair, Run.',
      'Finish: the first finish of the day is the ranked one.',
      'Board, streak, season total, Great Clock turn and badges update.',
      'The live board travels by realtime, with a 20 second poll as a backstop.',
    ],
    { kind: 'key', titleSize: 16, ...top }
  );
  d.box(
    360,
    500,
    280,
    310,
    'Around the race',
    [
      'Sharp Eye: guess the faulty part in the feed, before you start.',
      'Encore: three more faults on one clock.',
      "Ribbons: up to 3 a day, for other players' builds.",
      "Townsfolk's tip: a finisher's Tip: comment shows as a note on the bench.",
      'Guild and cup standings. Saboteur designs and votes, Sunday to Friday.',
    ],
    { kind: 'client', titleSize: 16, ...top }
  );
  d.box(
    660,
    500,
    250,
    310,
    'Optional, never required',
    [
      'Reply as u/you: one spoiler-free score comment a day.',
      'Streak flair, if you opt in.',
      'Remind me, if you opt in.',
      'Practice on past days, or signed out: a card, nothing saved.',
    ],
    { kind: 'plain', titleSize: 16, ...top }
  );

  d.box(
    960,
    460,
    410,
    370,
    'At the next 00:00 UTC',
    [
      'closed:{day} is set, so ribbons stop.',
      "Sharp Eye answers open to everyone, with the crowd's tally.",
      'The Gazette reads the day: podium, Fastest Hands, Truest Tick, how the town solved it, Rare Build, guilds, cup, ribbons, badges, Town League and Great Clock.',
      'Records that hold a user id expire 30 days after the last play.',
    ],
    { kind: 'server', titleSize: 16, ...top }
  );
  d.arrow([
    [xh(24) - 4, 424],
    [xh(24) - 4, 458],
  ]);
  return d;
}
