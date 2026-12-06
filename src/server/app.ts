import { Hono } from 'hono';
import { ApiError } from './core/errors';
import { api } from './routes/api';
import { internal } from './routes/internal';

/** The whole server. `index.ts` serves it; the tests call it directly with `app.request`. */
export const app = new Hono();

app.route('/api', api);
app.route('/internal', internal);

app.onError((err, c) => {
  if (err instanceof ApiError) return c.json(err.body(), err.status);
  console.error(`unhandled error on ${c.req.method} ${c.req.path}:`, err);
  return c.json({ error: 'server error' }, 500);
});
