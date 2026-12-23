import type { FastifyPluginAsync } from 'fastify';
import type { HealthResponse } from '@swole/shared';
import type { Db } from '../db/client.js';

/** How long one database answer stands: the route is public, so callers share it and can't make the database work. */
const DATABASE_ANSWER_MS = 5_000;

/**
 * /health: the server runs (Render restarts it on this, so a database outage must not fail it).
 * /health/database: it also reaches its database; the pipeline calls the API live only on this.
 */
export const healthRoutes =
  (db: () => Db): FastifyPluginAsync =>
  async (app) => {
    const ok = (): HealthResponse => ({ status: 'ok', time: new Date().toISOString() });
    app.get('/health', async () => ok());

    let last: { at: number; reached: Promise<boolean> } | null = null;
    app.get('/health/database', async (req, reply) => {
      if (!last || Date.now() - last.at > DATABASE_ANSWER_MS)
        last = {
          at: Date.now(),
          reached: (async () => {
            await db()`select 1`;
            return true;
          })().catch((err: unknown) => {
            req.log.error({ err }, 'the database cannot be reached');
            return false;
          }),
        };
      return (await last.reached) ? ok() : reply.code(503).send({ error: 'unavailable', message: 'The database cannot be reached.' });
    });
  };
