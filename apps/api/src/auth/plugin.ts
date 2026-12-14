import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { ApiError } from '@swole/shared';
import type { AuthClaims, TokenVerifier } from './verify.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set on every route registered inside `protectedScope`. */
    auth: { claims: AuthClaims; token: string };
  }
}

const unauthorized = (reply: FastifyReply, message: string) =>
  reply.code(401).send({ error: 'unauthorized', message } satisfies ApiError);

/** The request's bearer token, verified, or why there is none. */
export async function bearer(verify: TokenVerifier, req: FastifyRequest): Promise<{ claims: AuthClaims; token: string } | { error: string; missing: boolean }> {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return { error: 'Missing bearer token', missing: true };
  try {
    return { claims: await verify(token), token };
  } catch (err) {
    req.log.info({ err: (err as Error).message }, 'rejected token');
    return { error: 'Invalid or expired token', missing: false };
  }
}

/** A token Supabase's OAuth server issued to an agent (ADR 0026), not the app's own session. */
export const isAgentToken = (claims: AuthClaims) => typeof claims.client_id === 'string' && claims.client_id.length > 0;

/**
 * Everything registered through this scope requires a valid Supabase access token — protected by
 * default via Fastify encapsulation (https://fastify.dev/docs/latest/Reference/Encapsulation/).
 * Public routes (health) are registered outside it.
 *
 * Agents' tokens are refused here unless `allowAgents`: they reach the user's data only through
 * the command routes and /mcp, which check what each agent may do.
 */
export const protectedScope =
  (verify: TokenVerifier, routes: FastifyPluginAsync, o: { allowAgents?: boolean } = {}): FastifyPluginAsync =>
  async (app) => {
    app.decorateRequest('auth', null as unknown as FastifyRequest['auth']);
    app.addHook('onRequest', async (req, reply) => {
      const b = await bearer(verify, req);
      if ('error' in b) return unauthorized(reply, b.error);
      if (!o.allowAgents && isAgentToken(b.claims))
        return reply.code(403).send({ error: 'forbidden', code: 'agent_token', message: 'Agents reach your data through the MCP endpoint only.' } satisfies ApiError);
      req.auth = b;
    });
    await app.register(routes);
  };
