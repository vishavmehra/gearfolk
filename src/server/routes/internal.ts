import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { createPost } from '../core/post';

/** Endpoints Reddit calls (`/internal/*`): menu items, triggers and scheduled jobs named in devvit.json. */
export const internal = new Hono();

internal.post('/menu/post-create', async (c) => {
  try {
    await createPost();
    return c.json<UiResponse>({ showToast: 'Post created' }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create post' }, 400);
  }
});

internal.post('/triggers/on-app-install', async (c) => {
  try {
    await createPost();
    const input = await c.req.json<OnAppInstallRequest>();
    return c.json<TriggerResponse>({ status: 'success', message: `Post created (trigger: ${input.type})` }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create post' }, 400);
  }
});
