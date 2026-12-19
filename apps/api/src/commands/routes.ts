import type { FastifyPluginAsync } from 'fastify';
import { commandByName, type ApiError } from '@swole/shared';
import type { Db } from '../db/client.js';
import type { ResolvePrincipal } from './principal.js';
import { runCommand } from './runner.js';

/**
 * POST /v1/commands/<name>: the same commands as the MCP tools, for agents over HTTP, and the app's
 * read-only commands (list_changes). Body = the command's input; 2xx body = its output; errors use
 * `commandErrorSchema`. A retried agent call that already committed answers with
 * `Idempotent-Replayed: true`. The app's writes go through POST /v1/sync/push.
 */
export const commandRoutes =
  (db: () => Db, resolve: ResolvePrincipal): FastifyPluginAsync =>
  async (app) => {
    app.post<{ Params: { name: string } }>('/v1/commands/:name', async (req, reply) => {
      const def = commandByName(req.params.name);
      if (!def) return reply.code(404).send({ error: 'not_found', message: `No command called ${req.params.name}` } satisfies ApiError);
      const principal = await resolve(req.auth.claims);
      if (!principal) return reply.code(401).send({ error: 'unauthorized', code: 'agent_disconnected', message: 'This agent is no longer connected. Connect it again.' } satisfies ApiError);
      const r = await runCommand(db(), def, principal, req.body ?? {}, { report: (err) => req.log.error({ err, command: def.name }, 'command failed') });
      if (!r.ok) return reply.code(r.status).send(r.body);
      if (r.replayed) reply.header('idempotent-replayed', 'true');
      return reply.send(r.output);
    });
  };
