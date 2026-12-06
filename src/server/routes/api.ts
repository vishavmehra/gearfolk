import { Hono } from 'hono';
import type { InitResponse } from '../../shared/api';

/** Endpoints the client calls (`/api/*`). Skeleton: the server lane adds the race, board, share and flair routes here. */
export const api = new Hono();

api.get('/init', (c) => {
  const today = new Date().toISOString().slice(0, 10); // the UTC day: the challenge is the same for everyone
  return c.json<Pick<InitResponse, 'today'>>({ today }); // the server lane returns the full InitResponse
});
