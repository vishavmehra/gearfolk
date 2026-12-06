import { Hono } from 'hono';
import type { FlairRequest, FlairResponse, FinishResponse, GuildRequest, ShareResponse, StartResponse } from '../../shared/api';
import { ApiError } from '../core/errors';
import { setFlair } from '../core/flair';
import { finishRace, MAX_BODY, startRace } from '../core/race';
import { shareScore } from '../core/share';
import { today } from '../core/time';
import { board, dayParam, gazette, init, replay, setGuild, stats } from '../core/views';

/** Endpoints the client calls (`/api/*`). Request and response shapes are in `shared/api.ts` (`ApiEndpoints`). */
export const api = new Hono();

api.get('/init', async (c) => c.json(await init()));

api.post('/race/start', async (c) => c.json<StartResponse>(await startRace()));

api.post('/race/finish', async (c) => {
  const text = await c.req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, 'the finish body is too large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'the body must be JSON');
  }
  return c.json<FinishResponse>(await finishRace(body));
});

api.get('/board', async (c) => c.json(await board(dayParam(c.req.query('day'), today()))));

api.post('/share', async (c) => c.json<ShareResponse>(await shareScore()));

api.post('/flair', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Partial<FlairRequest> | null;
  if (typeof body?.on !== 'boolean') throw new ApiError(400, 'on must be true or false');
  return c.json<FlairResponse>(await setFlair(body.on));
});

api.get('/gazette', async (c) => c.json(await gazette(c.req.query('day'))));

api.get('/replay', async (c) => c.json(await replay(c.req.query('day'))));

api.post('/guild', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Partial<GuildRequest> | null;
  return c.json(await setGuild(body?.guild));
});

api.get('/stats', async (c) => c.json(await stats()));
