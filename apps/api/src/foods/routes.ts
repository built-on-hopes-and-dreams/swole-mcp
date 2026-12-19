import type { FastifyPluginAsync } from 'fastify';
import { CATALOGUE_ACCOUNT, foodReportRequestSchema, type ApiError, type FoodReportResponse } from '@swole/shared';
import type { Db } from '../db/client.js';
import { appActor, begin } from '../db/unit.js';

/**
 * POST /v1/foods/reports (D-13 "Report a value"): the user tells us a value of a food revision looks
 * wrong. Insert-only for the user (app.report_food, security definer, into the server-owned
 * app.food_reports); we review reports and fix the seed. A catalogue food or the user's own; the
 * revision must exist.
 */
export const foodRoutes =
  (db: () => Db): FastifyPluginAsync =>
  async (app) => {
    app.post('/v1/foods/reports', async (req, reply): Promise<FoodReportResponse | void> => {
      const p = foodReportRequestSchema.safeParse(req.body ?? {});
      if (!p.success) return reply.code(400).send({ error: 'bad_request', code: 'invalid', message: p.error.issues[0]?.message ?? 'Invalid report' } satisfies ApiError);
      const user = req.auth.claims.sub;
      const r = p.data;
      const owner = r.foodId.startsWith('f-') ? CATALOGUE_ACCOUNT : user;
      const id = await db().begin(async (sql) => {
        await begin(sql, appActor(user), null);
        const [row] = await sql<{ id: string | null }[]>`
          select app.report_food(${user}::uuid, ${owner}::uuid, ${r.foodId}, ${r.revision}::int, ${r.nutrientId},
                                 ${r.valueSeen}::float8, ${r.valueExpected}::float8, ${r.note}) as id`;
        return row?.id ?? null;
      });
      if (!id) return reply.code(404).send({ error: 'not_found', code: 'not_found', message: 'No such food revision' } satisfies ApiError);
      return reply.code(201).send({ id });
    });
  };
