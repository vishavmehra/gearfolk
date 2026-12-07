import { Hono } from 'hono';
import type { FlairRequest, FlairResponse, FinishResponse, GuildRequest, RemindRequest, RemindResponse, ShareResponse, StartResponse } from '../../shared/api';
import { ApiError } from '../core/errors';
import { encoreBoard, stageEncore, startEncore } from '../core/encore';
import { setFlair } from '../core/flair';
import { guildState, setGuild } from '../core/guild';
import { resolvePost } from '../core/post';
import { finishRace, MAX_BODY, startRace } from '../core/race';
import { replay } from '../core/replay';
import { setRemind } from '../core/remind';
import { giveRibbon, ribbons } from '../core/ribbons';
import { saboteurDay, saboteurState, submitSaboteur, voteSaboteur } from '../core/saboteur';
import { stats } from '../core/season';
import { shareScore } from '../core/share';
import { concealed, sealGuess, sharpEyePick, sharpEyeState } from '../core/sharp-eye';
import { currentShow } from '../core/show';
import { today } from '../core/time';
import { tipFor } from '../core/tip';
import { town } from '../core/town';
import { board, dayParam, gazette, init } from '../core/views';
import { context } from '@devvit/web/server';

/** Endpoints the client calls (`/api/*`). Request and response shapes are in `shared/api.ts` (`ApiEndpoints`). */
export const api = new Hono();

api.get('/init', async (c) => {
  const answer = await init();
  await sealGuess(answer); // this answer carries the faulty part: the day's Sharp Eye guess is shut from here on
  return c.json(answer);
});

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

api.get('/replay', async (c) => c.json(await replay(dayParam(c.req.query('day'), (await resolvePost()).day))));

api.post('/guild', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Partial<GuildRequest> | null;
  return c.json(await setGuild(body?.guild));
});

api.get('/stats', async (c) => c.json(await stats()));

api.get('/guild', async (c) => c.json(await guildState(dayParam(c.req.query('day'), today()))));

/** The JSON body of a POST, or null when it is missing or malformed (the handlers answer 400 for a null). */
const bodyOf = (c: { req: { json: () => Promise<unknown> } }): Promise<unknown> => c.req.json().catch(() => null);

api.get('/ribbons', async (c) => c.json(await ribbons(dayParam(c.req.query('day'), (await resolvePost()).day))));

api.post('/ribbon', async (c) => c.json(await giveRibbon(await bodyOf(c))));

api.get('/town', async (c) => c.json(await town((await resolvePost()).day)));

api.get('/saboteur', async (c) => c.json(await saboteurState(saboteurDay(c.req.query('day')), context.userId)));

api.post('/saboteur', async (c) => c.json(await submitSaboteur(await bodyOf(c))));

api.post('/saboteur/vote', async (c) => c.json(await voteSaboteur(await bodyOf(c))));

api.get('/tip', async (c) => c.json(await tipFor(dayParam(c.req.query('day'), (await resolvePost()).day))));
api.get('/show', async (c) => c.json(await currentShow()));
api.post('/remind', async (c) => c.json<RemindResponse>(await setRemind(((await bodyOf(c)) as Partial<RemindRequest> | null)?.on)));

// Sharp Eye (round 4): the inline card reads the init without the answer, then guesses and reads its own state.
api.get('/init/inline', async (c) => c.json(concealed(await init())));
api.get('/sharp-eye', async (c) => c.json(await sharpEyeState()));
api.post('/sharp-eye', async (c) => c.json(await sharpEyePick(await bodyOf(c))));
api.post('/encore/start', async (c) => c.json(await startEncore()));
api.post('/encore/stage', async (c) => c.json(await stageEncore(await bodyOf(c))));
api.get('/encore/board', async (c) => c.json(await encoreBoard(dayParam(c.req.query('day'), today()))));
