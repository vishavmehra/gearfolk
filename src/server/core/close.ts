// The close of a day (rollover, before the Gazette): fingerprint rarity gives each finisher their originality points, the crowd's ribbons add theirs,
// the guild table and the weekly cup are settled, the category badges are handed out, and the figures the Gazette needs are gathered.
// Everything is written as an absolute value or a difference from what the run already holds (`run.bonus`), so closing a day twice changes nothing.

import { redis } from '@devvit/web/server';
import type { DayKey, GazetteData, GazetteHonour, Guild, ScoreCard } from '../../shared/api';
import { BADGES, isGuild } from '../../shared/lists';
import type { BadgeId } from '../../shared/lists';
import { classifyTray, isRareBuild, originalityPoints } from '../../shared/race';
import { awardAtClose } from './badges';
import { boardScore } from './board';
import { challengeOf } from './challenge';
import { refreshFlair } from './flair';
import { crownedGuild, recomputeCup, refreshGuildScore } from './guild';
import { k } from './keys';
import { recordLeague } from './league';
import { ribbonPoints } from './ribbons';
import { SEASON } from './season';
import { touch } from './store';
import { addDays, now, today } from './time';
import { loadUser, shownStreak } from './user';

const PAGE = 1000;
const BATCH = 25;
const RARE_NAMES = 10;

/** What the close learned, for the Gazette. */
export interface Closing {
  rareBuild?: GazetteHonour;
  rareFinders: string[];
  solutions: NonNullable<GazetteData['solutions']>;
  badges: NonNullable<GazetteData['badges']>;
  ribbonsPodium: GazetteHonour[];
}

interface Settled {
  uid: string;
  name: string;
  ms: number;
  total: number;
  precision: number;
  originality: number;
  rare: boolean;
  part: string | undefined;
  guild: Guild | undefined;
}

const chunks = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/** Every finisher of the day, best first. Redis has no key listing, so the board is walked in pages. */
async function finishers(day: DayKey): Promise<string[]> {
  const ids: string[] = [];
  for (let at = 0; ; at += PAGE) {
    const page = await redis.zRange(k.lb(day), at, at + PAGE - 1, { by: 'rank', reverse: true });
    ids.push(...page.map((r) => r.member));
    if (page.length < PAGE) return ids;
  }
}

/** The one badge a player wears when they won several categories: the first of `BADGES`. */
function wearers(winners: Partial<Record<BadgeId, string>>): Map<string, BadgeId> {
  const own = new Map<string, BadgeId>();
  for (const { id } of BADGES) {
    const uid = winners[id];
    if (uid && !own.has(uid)) own.set(uid, id);
  }
  return own;
}

/** Hands out the day's category badges and takes yesterday's away. Only players who opted in to the flair get it written; the record is kept for the init response either way. */
async function applyBadges(day: DayKey, winners: Partial<Record<BadgeId, string>>): Promise<void> {
  const own = wearers(winners);
  const t = today();
  const crown = await crownedGuild(t);
  const crowned = (guild: Guild | undefined) => (guild && guild === crown ? { crown: true } : {});
  const held = await redis.hGetAll(k.badges(addDays(day, -1)));
  for (const uid of Object.keys(held)) {
    if (own.has(uid)) continue;
    const rec = await loadUser(uid);
    if (!rec) continue;
    await redis.hDel(k.user(uid), ['badge', 'badgeDay']);
    if (rec.flairOn) await refreshFlair(rec.name, shownStreak(rec, t), crowned(rec.guild));
  }
  for (const [uid, badge] of own) {
    const rec = await loadUser(uid);
    if (!rec || (rec.badge === badge && rec.badgeDay === day)) continue;
    await redis.hSet(k.user(uid), { badge, badgeDay: day });
    await redis.hSet(k.badges(day), { [uid]: badge });
    await touch(k.user(uid), k.badges(day));
    if (rec.flairOn) await refreshFlair(rec.name, shownStreak(rec, t), { badge, ...crowned(rec.guild) });
  }
}

/** Closes `day`: see the file comment. Safe to repeat. */
export async function closeDay(day: DayKey): Promise<Closing> {
  await redis.set(k.closed(day), String(now()));
  await touch(k.closed(day));
  const ids = await finishers(day);
  if (ids.length === 0) {
    await applyBadges(day, {}); // a quiet day still takes yesterday's badges away
    await awardAtClose(day); // the cabinet: a Saturday's Saboteur and a week's crown do not need a finisher that day
    return { rareFinders: [], solutions: [], badges: [], ribbonsPodium: [] };
  }
  const n = ids.length;
  const [challenge, names, mss, fps, glds] = await Promise.all([
    challengeOf(day),
    redis.hGetAll(k.names(day)),
    redis.hGetAll(k.ms(day)),
    redis.hGetAll(k.fp(day)),
    redis.hGetAll(k.gld(day)),
  ]);

  const grand = challenge.grand !== undefined; // a Sunday Grand Build: one machine for everybody, so no originality, no rare build and no "how it was solved"
  const settle = async (uid: string): Promise<Settled | null> => {
    const run = await redis.hGetAll(k.run(day, uid));
    if (!run.card) return null;
    const card = JSON.parse(run.card) as ScoreCard;
    const count = Number(fps[run.fp ?? ''] ?? 1);
    const originality = grand ? 0 : originalityPoints(count, n);
    const rare = grand ? false : isRareBuild(count, n);
    const ribbons = ribbonPoints((await redis.zScore(k.rib(day), uid)) ?? 0);
    const bonus = originality + ribbons;
    const total = Number(run.base ?? card.total) + bonus;
    const delta = bonus - Number(run.bonus ?? 0);
    const ms = Number(mss[uid] ?? card.ms);

    const next: ScoreCard = { ...card, total, ...(grand ? {} : { originality }) };
    if (rare) next.rareBuild = true;
    else delete next.rareBuild;
    if (ribbons > 0) next.ribbons = ribbons;
    else delete next.ribbons;
    await redis.hSet(k.run(day, uid), { total: String(total), bonus: String(bonus), card: JSON.stringify(next) });
    await redis.zAdd(k.lb(day), { member: uid, score: boardScore(total, ms) });
    const guild = isGuild(glds[uid]) ? glds[uid] : undefined;
    if (guild) await redis.zAdd(k.gm(day, guild), { member: uid, score: total });
    const best = await redis.hGet(k.user(uid), 'best'); // a user record that has expired is not recreated
    if (best !== undefined) {
      if (delta !== 0) await redis.hIncrBy(k.user(uid), 'seasonTotal', delta);
      if (total > Number(best)) await redis.hSet(k.user(uid), { best: String(total) });
    }
    if (delta !== 0) await redis.zIncrBy(k.season(SEASON), uid, delta);
    await touch(k.run(day, uid), k.lb(day), k.user(uid), k.season(SEASON));
    return { uid, name: names[uid] ?? 'anonymous', ms, total, precision: card.precision, originality, rare, part: (JSON.parse(run.build ?? '{}') as Record<string, string>)[challenge.faultySocket], guild };
  };

  const done: Settled[] = [];
  for (const batch of chunks(ids, BATCH)) for (const s of await Promise.all(batch.map(settle))) if (s) done.push(s);

  await Promise.all([...new Set(done.map((d) => d.guild).filter((g): g is Guild => g !== undefined))].map((g) => refreshGuildScore(day, g)));
  await recomputeCup(day);
  await recordLeague(day, done.map((d) => d.total)); // the Town League (global Redis); never throws

  // How the subreddit solved it: the share of finishers that seated each tray part on the faulty socket.
  const classes = grand ? {} : classifyTray(challenge);
  const used = new Map<string, number>();
  for (const d of done) if (d.part && !grand) used.set(d.part, (used.get(d.part) ?? 0) + 1);
  const solutions = [...used]
    .map(([partId, count]) => ({ partId, share: Math.round((count / done.length) * 1000) / 1000, ...(classes[partId] ? { class: classes[partId] } : {}) }))
    .sort((a, b) => b.share - a.share || a.partId.localeCompare(b.partId));

  const rares = done.filter((d) => d.rare).sort((a, b) => b.originality - a.originality || a.ms - b.ms || a.uid.localeCompare(b.uid));
  const rareBuild: GazetteHonour | undefined = rares[0] ? { name: rares[0].name, value: rares[0].originality } : undefined;

  const [streakTop, ribbonTop] = await Promise.all([
    redis.zRange(k.streaks(day), 0, 0, { by: 'rank', reverse: true }),
    redis.zRange(k.rib(day), 0, 2, { by: 'rank', reverse: true }),
  ]);
  const pick = <T>(list: Settled[], by: (d: Settled) => T, better: (a: T, b: T) => boolean): Settled | undefined =>
    list.reduce<Settled | undefined>((top, d) => (!top || better(by(d), by(top)) ? d : top), undefined);
  const winners: Partial<Record<BadgeId, string>> = {};
  const set = (id: BadgeId, uid: string | undefined) => void (uid && (winners[id] = uid));
  set('champion', pick(done, (d) => boardScore(d.total, d.ms), (a, b) => a > b)?.uid);
  set('fastest', pick(done, (d) => d.ms, (a, b) => a < b)?.uid);
  set('truest', pick(done, (d) => d.precision * 1e9 - d.ms, (a, b) => a > b)?.uid);
  set('streak', streakTop[0] && streakTop[0].score >= 2 ? streakTop[0].member : undefined);
  set('rare', rares[0]?.uid);
  await applyBadges(day, winners);
  await awardAtClose(day); // the cabinet: the podium, the Saboteur's designer, the cup's crown (never throws)

  return {
    rareBuild,
    rareFinders: [...new Set(rares.map((r) => r.name))].slice(0, RARE_NAMES),
    solutions,
    badges: BADGES.flatMap((b) => (winners[b.id] ? [{ badge: b.id, name: names[winners[b.id]!] ?? 'anonymous' }] : [])),
    ribbonsPodium: ribbonTop.filter((r) => r.score > 0).map((r) => ({ name: names[r.member] ?? 'anonymous', value: r.score })),
  };
}
