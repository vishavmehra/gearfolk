import { reddit, redis } from '@devvit/web/server';
import type { DayKey, GazetteData } from '../../shared/api';
import { dayNumber } from '../../shared/game/date';
import { GUILD_LABELS } from '../../shared/lists';
import { readBoard, readLive } from './board';
import { challengeOf } from './challenge';
import { readGreatClock } from './clock';
import type { Closing } from './close';
import { gazetteLine } from '../../shared/great-clock';
import { cupFor, duelFor, standings } from './guild';
import { k } from './keys';
import { readLeague } from './league';
import { seasonStart } from './post';
import { saboteurPick } from './saboteur';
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

/** The snoovatar image of each name, or null where Reddit has none or will not say; the page draws a monogram medallion for a null (P1.7). */
export async function snoovatars(names: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  await Promise.all(
    [...new Set(names)].map(async (name) => {
      try {
        out[name] = (await reddit.getSnoovatarUrl(name)) ?? null;
      } catch {
        out[name] = null;
      }
    })
  );
  return out;
}

/** Collects the day's results into the Gazette: podium, honours, streaks, the town teaser, and what the close learned (rare build, how it was solved, guilds, cup, duel, ribbons, badges, Saboteur credit). */
export async function buildGazette(day: DayKey, closing?: Closing): Promise<GazetteData> {
  const [challenge, live, podium, stats, streakRows, table, cup, duel, pick] = await Promise.all([
    challengeOf(day),
    readLive(day),
    readBoard(day, 3),
    redis.hGetAll(k.stats(day)),
    redis.zRange(k.streaks(day), 0, 2, { by: 'rank', reverse: true }),
    standings(day),
    cupFor(day),
    duelFor(day),
    seasonStart().then((s) => saboteurPick(day, s <= day ? s : day)),
  ]);
  const names = streakRows.length ? await redis.hMGet(k.names(day), streakRows.map((r) => r.member)) : [];
  const league = await readLeague(day); // never throws
  const clock = await readGreatClock(day); // the week of `day`: its counter outlives the week by two days, so a Sunday Gazette still finds it
  const avatars = await snoovatars([...podium.map((r) => r.name), ...(closing?.ribbonsPodium ?? []).map((r) => r.name)]);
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
    ...(closing?.rareBuild ? { rareBuild: closing.rareBuild } : {}),
    ...(closing && closing.solutions.length > 0 ? { solutions: closing.solutions } : {}),
    ...(closing && closing.rareFinders.length > 0 ? { rareFinders: closing.rareFinders } : {}),
    ...(table.length > 0 ? { guilds: table } : {}),
    ...(closing && closing.ribbonsPodium.length > 0 ? { ribbonsPodium: closing.ribbonsPodium } : {}),
    ...(closing && closing.badges.length > 0 ? { badges: closing.badges } : {}),
    ...(cup ? { cup } : {}),
    ...(duel ? { duel } : {}),
    ...(league ? { league } : {}),
    ...(Object.keys(avatars).length > 0 ? { snoovatars: avatars } : {}),
    ...(pick ? { saboteur: { credit: pick.name, machine: pick.design.machine, votes: pick.votes } } : {}),
    ...(clock.turns > 0 ? { greatClock: clock } : {}),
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
  if (g.rareBuild) {
    const more = g.rareFinders && g.rareFinders.length > 1 ? ` and ${g.rareFinders.length - 1} more` : '';
    lines.push(`**Rare build:** ${esc(g.rareBuild.name)}${more}`, '');
  }
  if (g.guilds && g.guilds.length > 0) lines.push(`**Guilds:** ${g.guilds.map((s) => `${GUILD_LABELS[s.guild]} ${s.score}`).join(', ')}`, '');
  if (g.cup && g.cup.standings.length > 0) {
    lines.push(`**Guild Cup, ${g.cup.week}:** ${g.cup.standings.map((s) => `${GUILD_LABELS[s.guild]} ${s.total}`).join(', ')}`, '');
  }
  if (g.duel) {
    const verdict = g.duel.winner ? `${GUILD_LABELS[g.duel.winner]} wins the weekend` : 'still to be settled';
    lines.push(`**Weekend duel:** ${GUILD_LABELS[g.duel.a]} ${g.duel.scoreA} against ${GUILD_LABELS[g.duel.b]} ${g.duel.scoreB}, ${verdict}`, '');
  }
  if (g.ribbonsPodium && g.ribbonsPodium.length > 0) lines.push(`**Crowd ribbons:** ${g.ribbonsPodium.map((r) => `${esc(r.name)} (${r.value})`).join(', ')}`, '');
  if (g.saboteur) lines.push(`**Saboteur Saturday:** the fault was designed by ${esc(g.saboteur.credit)}, with ${g.saboteur.votes} votes`, '');
  if (g.greatClock) lines.push(`**The Great Clock:** ${gazetteLine(g.greatClock)}`, '');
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
