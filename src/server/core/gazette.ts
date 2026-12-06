import { redis } from '@devvit/web/server';
import type { DayKey, GazetteData } from '../../shared/api';
import { dayNumber } from '../../shared/game/date';
import { readBoard, readLive } from './board';
import { k } from './keys';
import { challengeOf } from './post';
import { MACHINE_NAMES, clock } from './share';
import { touch } from './store';

/** Authored one-liners about the town waking up; picked by the day so the same Gazette always carries the same line. */
const TEASERS = [
  'The Carousel Row is stirring: listen for the calliope.',
  'Smoke was seen over the Bakery chimney before dawn.',
  'Someone has oiled the Well winch; the town wonders who.',
  'The Belfry rope swayed all night with nobody on it.',
  'The Windmill sails turned a quarter-turn on a still day.',
  'A new letter sits on the post-office counter, unopened.',
];

export const teaserFor = (day: DayKey): string => TEASERS[dayNumber(day) % TEASERS.length] ?? TEASERS[0]!;

/** Collects the day's results into the Gazette: podium, fastest hands, truest tick, streak honours and the town teaser. */
export async function buildGazette(day: DayKey): Promise<GazetteData> {
  const [challenge, live, podium, stats, streakRows] = await Promise.all([
    challengeOf(day),
    readLive(day),
    readBoard(day, 3),
    redis.hGetAll(k.stats(day)),
    redis.zRange(k.streaks(day), 0, 2, { by: 'rank', reverse: true }),
  ]);
  const names = streakRows.length ? await redis.hMGet(k.names(day), streakRows.map((r) => r.member)) : [];
  return {
    day,
    machine: challenge.machine,
    racers: live.racers,
    podium,
    fastestHands: stats.fastName && live.bestMs !== null ? { name: stats.fastName, value: live.bestMs } : null,
    truestTick: stats.tickName ? { name: stats.tickName, value: Number(stats.tickPts ?? 0) } : null,
    streaks: streakRows
      .map((r, i) => ({ name: names[i] ?? 'anonymous', value: r.score }))
      .filter((s) => s.value >= 2),
    townTeaser: teaserFor(day),
  };
}

/** Plain-text-safe name: backslash-escapes the characters Markdown would turn into emphasis, links or table cells. */
const esc = (s: string): string => s.replace(/([\\_*`~[\]|<>#])/g, '\\$1');

/** The `textFallback` of the Gazette post: the same podium and honours as Markdown, with no links. */
export function gazetteMarkdown(g: GazetteData): string {
  const lines = [
    `**Gearfolk Gazette: ${g.day}**`,
    '',
    g.racers > 0
      ? `The ${MACHINE_NAMES[g.machine] ?? 'machine'} was mended by ${g.racers} ${g.racers === 1 ? 'pair of hands' : 'pairs of hands'} today.`
      : `Nobody mended the ${MACHINE_NAMES[g.machine] ?? 'machine'} today. The workshop stayed quiet.`,
    '',
  ];
  if (g.podium.length > 0) {
    lines.push('| Place | Name | Points | Time |', '|:--|:--|--:|--:|');
    for (const r of g.podium) lines.push(`| ${r.rank} | ${esc(r.name)} | ${r.total} | ${clock(r.ms)} |`);
    lines.push('');
  }
  if (g.fastestHands) lines.push(`**Fastest hands:** ${esc(g.fastestHands.name)}, ${clock(g.fastestHands.value)}`, '');
  if (g.truestTick) lines.push(`**Truest tick:** ${esc(g.truestTick.name)}, ${g.truestTick.value} precision points`, '');
  if (g.streaks.length > 0) {
    lines.push(`**Streak honours:** ${g.streaks.map((s) => `${esc(s.name)} (${s.value} days)`).join(', ')}`, '');
  }
  lines.push(`*${g.townTeaser}*`);
  return lines.join('\n');
}

/** Stores the Gazette data for `GET /api/gazette`. */
export async function saveGazette(g: GazetteData): Promise<void> {
  await redis.set(k.gazette(g.day), JSON.stringify(g));
  await touch(k.gazette(g.day));
}

/** Reads a stored Gazette, or null when it has not been written. */
export async function readGazette(day: DayKey): Promise<GazetteData | null> {
  const raw = await redis.get(k.gazette(day));
  return raw ? (JSON.parse(raw) as GazetteData) : null;
}
