import { Hono } from 'hono';
import type { OnCommentDeleteRequest, OnPostDeleteRequest, SettingsValidationRequest, SettingsValidationResponse, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { isDateKey } from '../../shared/game/date';
import { leagueNote } from '../core/league';
import { dropPost } from '../core/post';
import { closeDayNow, ensurePreviewPost, ensureRacePost, rollover, setUp } from '../core/rollover';
import { validPostHour } from '../core/settings';
import { dropComment } from '../core/share';
import { startShow } from '../core/show';
import { today } from '../core/time';

/** Endpoints Reddit calls (`/internal/*`): the scheduled job, the mod menu items and the triggers named in devvit.json. */
export const internal = new Hono();

// ---- Scheduler: one daily job at 00:00 UTC -----------------------------------------------------------------------------

internal.post('/cron/rollover', async (c) => {
  const r = await rollover(today());
  return c.json({ status: r.ran ? 'done' : 'already done' });
});

// The race post at the mod's hour: a one-off job the rollover schedules when the hour is later than midnight. Repeating it is harmless, because the post has its own guard.
internal.post('/cron/race-post', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { data?: { day?: unknown } } | null;
  const day = body?.data?.day;
  if (!isDateKey(day) || day !== today()) return c.json({ status: 'ignored' }); // a stale job from another day must not post
  const r = await ensureRacePost(day);
  return c.json({ status: r.created ? 'done' : 'already done' });
});

// Opening night: every day at 20:00 UTC; it acts only on the season's last day, and only once.
internal.post('/cron/opening-night', async (c) => {
  const r = await startShow('cron');
  return c.json({ status: r.started ? 'done' : r.why });
});

// The setting's validation: a whole hour 0-23.
internal.post('/settings/validate-post-hour', async (c) => {
  const body = (await c.req.json().catch(() => null)) as SettingsValidationRequest<number> | null;
  return c.json<SettingsValidationResponse>(validPostHour(body?.value));
});

// ---- Mod menu (the same functions the job calls) -------------------------------------------------------------------------

internal.post('/menu/post-race', async (c) => {
  try {
    const r = await ensureRacePost(today());
    return c.json<UiResponse>({ showToast: r.created ? "Today's race post is up" : "Today's race post already exists" });
  } catch (e) {
    console.error('post-race failed', e);
    return c.json<UiResponse>({ showToast: "Could not post today's race" });
  }
});

internal.post('/menu/close-day', async (c) => {
  try {
    const r = await closeDayNow();
    const league = await leagueNote(today()); // so a moderator can see whether the Town League took this subreddit's score
    return c.json<UiResponse>({ showToast: `${r.created ? "Today's Gazette is up" : "Today's Gazette already exists"}. ${league}` });
  } catch (e) {
    console.error('close-day failed', e);
    return c.json<UiResponse>({ showToast: 'Could not post the Gazette' });
  }
});

// A practice-only post of the Sunday Grand Build, so a moderator or a judge can see it on any day of the week.
internal.post('/menu/grand-preview', async (c) => {
  try {
    const r = await ensurePreviewPost();
    return c.json<UiResponse>({ showToast: r.created ? 'The Grand Build preview is up (practice only)' : 'A Grand Build preview post already exists' });
  } catch (e) {
    console.error('grand-preview failed', e);
    return c.json<UiResponse>({ showToast: 'Could not post the Grand Build preview' });
  }
});

internal.post('/menu/opening-night', async (c) => {
  try {
    const r = await startShow('menu');
    return c.json<UiResponse>({ showToast: r.sent === false ? 'Opening night is set, but the message could not be sent; posts opened later will play it' : 'Opening night begins in 15 seconds' });
  } catch (e) {
    console.error('opening-night failed', e);
    return c.json<UiResponse>({ showToast: 'Could not start opening night' });
  }
});

// ---- Triggers --------------------------------------------------------------------------------------------------------

// Install and upgrade run the same steps. A failure is logged, not raised: a mod can use the menu item to post today's race.
for (const path of ['/triggers/install', '/triggers/upgrade']) {
  internal.post(path, async (c) => {
    try {
      await setUp();
    } catch (e) {
      console.error(`${path} failed`, e);
    }
    return c.json<TriggerResponse>({});
  });
}

internal.post('/triggers/comment-delete', async (c) => {
  const e = await c.req.json<OnCommentDeleteRequest>();
  if (e.commentId && e.postId) await dropComment(e.commentId, e.postId);
  return c.json<TriggerResponse>({});
});

internal.post('/triggers/post-delete', async (c) => {
  const e = await c.req.json<OnPostDeleteRequest>();
  if (e.postId) await dropPost(e.postId);
  return c.json<TriggerResponse>({});
});
