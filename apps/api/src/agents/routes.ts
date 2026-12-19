import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { AGENT_RECENT_CHANGES, UNNAMED_AGENT, agentChanges, agentUpdateSchema, type ApiError, type ConnectedAgent } from '@swole/shared';
import type { Db } from '../db/client.js';
import { PgTx } from '../db/pg-tx.js';
import { appActor, readUnit } from '../db/unit.js';
import { GatewayError, type OAuthGateway } from '../oauth/gateway.js';
import { ScopeRequiresError, type AccessStore } from './store.js';

/**
 * The app's Connected agents screen (first-party session only; registered in protectedScope).
 * The list joins Supabase's grants (who the user approved) with our permissions per agent.
 * Undo goes through POST /v1/commands/undo_change like any other command.
 */
export const agentRoutes =
  (db: () => Db, store: AccessStore, gateway: OAuthGateway): FastifyPluginAsync =>
  async (app) => {
    app.get('/v1/agents', async (req) => {
      const user = req.auth.claims.sub;
      const [grants, access] = await Promise.all([gateway.grants(req.auth.token), store.accessList(user)]);
      const accessById = new Map(access.map((a) => [a.clientId, a]));
      // Each agent's recent changes, read as the user's app in one snapshot.
      const recent = await readUnit(db(), appActor(user), async (sql) => {
        const tx = new PgTx(sql, user, new Date().toISOString(), randomUUID(), { kind: 'app', id: user, name: 'app', scopes: [] });
        const out = new Map<string, Awaited<ReturnType<typeof agentChanges>>>();
        for (const g of grants) out.set(g.client.id, await agentChanges(tx, { limit: AGENT_RECENT_CHANGES, clientId: g.client.id }));
        return out;
      });
      // Every agent with a grant shows, with or without permissions on record (permissionsSet
      // says which); permissions without a grant are left from a disconnect and don't.
      const agents: ConnectedAgent[] = await Promise.all(
        grants.map(async (g) => {
          const a = accessById.get(g.client.id);
          return {
            clientId: g.client.id,
            name: g.client.name || a?.clientName || UNNAMED_AGENT,
            uri: g.client.uri,
            logoUri: g.client.logoUri,
            scopes: a?.scopes ?? [],
            permissionsSet: a != null,
            connectedAt: g.grantedAt,
            lastUsedAt: a?.lastUsedAt ?? null,
            recentChanges: recent.get(g.client.id) ?? [],
          };
        }),
      );
      return { agents };
    });

    app.patch<{ Params: { clientId: string } }>('/v1/agents/:clientId', async (req, reply) => {
      const body = agentUpdateSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'bad_request', message: body.error.issues[0]?.message ?? 'Bad request' } satisfies ApiError);
      // Only an agent the user approved (it has a grant) can be given permissions.
      const grant = (await gateway.grants(req.auth.token)).find((g) => g.client.id === req.params.clientId);
      if (!grant) return reply.code(404).send({ error: 'not_found', message: 'No such connected agent' } satisfies ApiError);
      const cur = await store.access(req.auth.claims.sub, req.params.clientId);
      try {
        await store.setAccess(req.auth.claims.sub, { clientId: grant.client.id, clientName: grant.client.name || cur?.clientName || '', scopes: body.data.scopes });
      } catch (e) {
        if (e instanceof ScopeRequiresError) return reply.code(400).send({ error: 'bad_request', code: 'scope_requires', message: e.message } satisfies ApiError);
        throw e;
      }
      return reply.code(204).send();
    });

    app.delete<{ Params: { clientId: string } }>('/v1/agents/:clientId', async (req, reply) => {
      // Revoke at Supabase first (ends its refresh tokens); then its permissions, which also stop
      // any access token it still holds on its next call.
      try {
        await gateway.revoke(req.auth.token, req.params.clientId);
      } catch (e) {
        if (!(e instanceof GatewayError && e.status === 404)) throw e;
      }
      await store.removeAccess(req.auth.claims.sub, req.params.clientId);
      return reply.code(204).send();
    });
  };
