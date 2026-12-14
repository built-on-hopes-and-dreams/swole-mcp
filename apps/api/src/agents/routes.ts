import type { FastifyPluginAsync } from 'fastify';
import { AGENT_RECENT_CHANGES, agentUpdateSchema, changeSummary, type ApiError, type ConnectedAgent } from '@swole/shared';
import type { CommandStore } from '../commands/store.js';
import { GatewayError, type OAuthGateway } from '../oauth/gateway.js';

/**
 * The app's Connected agents screen (first-party session only; registered in protectedScope).
 * The list joins Supabase's grants (who the user approved) with our permissions per agent.
 * Undo goes through POST /v1/commands/undo_change like any other command.
 */
export const agentRoutes =
  (store: CommandStore, gateway: OAuthGateway): FastifyPluginAsync =>
  async (app) => {
    app.get('/v1/agents', async (req) => {
      const user = req.auth.claims.sub;
      const [grants, access] = await Promise.all([gateway.grants(req.auth.token), store.accessList(user)]);
      const byId = new Map(grants.map((g) => [g.client.id, g]));
      const agents: ConnectedAgent[] = [];
      // An agent shows while it has a grant; permissions without one are left from a disconnect.
      for (const a of access) {
        const g = byId.get(a.clientId);
        if (!g) continue;
        const changes = await store.changes(user, { limit: AGENT_RECENT_CHANGES, clientId: a.clientId });
        agents.push({
          clientId: a.clientId,
          name: g.client.name || a.clientName,
          uri: g.client.uri,
          logoUri: g.client.logoUri,
          scopes: a.scopes,
          connectedAt: g.grantedAt ?? a.createdAt,
          lastUsedAt: a.lastUsedAt,
          recentChanges: changes.map(changeSummary),
        });
      }
      return { agents };
    });

    app.patch<{ Params: { clientId: string } }>('/v1/agents/:clientId', async (req, reply) => {
      const body = agentUpdateSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'bad_request', message: body.error.issues[0]?.message ?? 'Bad request' } satisfies ApiError);
      const cur = await store.access(req.auth.claims.sub, req.params.clientId);
      if (!cur) return reply.code(404).send({ error: 'not_found', message: 'No such connected agent' } satisfies ApiError);
      await store.setAccess(req.auth.claims.sub, { clientId: cur.clientId, clientName: cur.clientName, scopes: body.data.scopes });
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
