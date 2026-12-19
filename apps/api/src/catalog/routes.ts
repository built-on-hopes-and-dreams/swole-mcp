import type { FastifyPluginAsync } from 'fastify';
import { CATALOG_DOMAINS, type ApiError, type CatalogDomain, type CatalogReleaseBody } from '@swole/shared';
import type { CatalogStore } from './store.js';

/**
 * GET /v1/catalog/:domain?since=<rev> (ADR 0051): catalogue rows changed after a release, for the
 * phone's device-wide catalog.db. `since` defaults to 0 (everything).
 */
export const catalogRoutes =
  (store: CatalogStore): FastifyPluginAsync =>
  async (app) => {
    app.get('/v1/catalog/:domain', async (req, reply): Promise<CatalogReleaseBody | void> => {
      const { domain } = req.params as { domain: string };
      if (!(CATALOG_DOMAINS as string[]).includes(domain)) {
        return reply.code(404).send({ error: 'not_found', code: 'not_found', message: `no catalogue ${domain}` } satisfies ApiError);
      }
      const raw = (req.query as { since?: string }).since ?? '0';
      const since = Number(raw);
      if (!/^\d{1,9}$/.test(raw) || !Number.isSafeInteger(since)) {
        return reply.code(400).send({ error: 'bad_request', code: 'invalid', message: 'since must be a catalogue release number' } satisfies ApiError);
      }
      return store.release(req.auth.claims.sub, domain as CatalogDomain, since);
    });
  };
