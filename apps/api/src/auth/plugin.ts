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

/**
 * Everything registered through this scope requires a valid Supabase access token — protected by
 * default via Fastify encapsulation (https://fastify.dev/docs/latest/Reference/Encapsulation/).
 * Public routes (health) are registered outside it.
 */
export const protectedScope =
  (verify: TokenVerifier, routes: FastifyPluginAsync): FastifyPluginAsync =>
  async (app) => {
    app.decorateRequest('auth', null as unknown as FastifyRequest['auth']);
    app.addHook('onRequest', async (req, reply) => {
      const [scheme, token] = (req.headers.authorization ?? '').split(' ');
      if (scheme !== 'Bearer' || !token) return unauthorized(reply, 'Missing bearer token');
      try {
        req.auth = { claims: await verify(token), token };
      } catch (err) {
        req.log.info({ err: (err as Error).message }, 'rejected token');
        return unauthorized(reply, 'Invalid or expired token');
      }
    });
    await app.register(routes);
  };
