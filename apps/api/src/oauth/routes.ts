import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { consentRequestSchema, type ApiError } from '@swole/shared';
import { bearer, isAgentToken, unchecked } from '../auth/plugin.js';
import type { TokenVerifier } from '../auth/verify.js';
import { ScopeRequiresError, type AccessStore } from '../agents/store.js';
import { GatewayError, type OAuthGateway } from './gateway.js';
import { CONSENT_CSS, CONSENT_JS, consentHtml } from './page.js';

const security = (reply: FastifyReply, supabaseUrl: string) =>
  reply
    .header(
      'content-security-policy',
      `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self' ${supabaseUrl}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    )
    .header('x-frame-options', 'DENY')
    .header('referrer-policy', 'no-referrer')
    .header('cache-control', 'no-store');

/**
 * Agents' sign-in (ADR 0026). Supabase's OAuth server sends the browser to Site URL + /oauth/consent
 * (the API's public URL). The page signs the user in, shows the agent and asks what it may do;
 * POST /oauth/approve stores that choice and gives Supabase the user's answer.
 */
export const oauthRoutes =
  (o: { verify: TokenVerifier; gateway: OAuthGateway; store: AccessStore; supabaseUrl: string; publishableKey: string; publicUrl: string }): FastifyPluginAsync =>
  async (app) => {
    const html = consentHtml({ supabaseUrl: o.supabaseUrl, publishableKey: o.publishableKey, publicUrl: o.publicUrl });
    app.get('/oauth/consent', async (_req, reply) => security(reply, o.supabaseUrl).type('text/html; charset=utf-8').send(html));
    app.get('/oauth/consent.js', async (_req, reply) => reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-cache').send(CONSENT_JS));
    app.get('/oauth/consent.css', async (_req, reply) => reply.type('text/css; charset=utf-8').header('cache-control', 'no-cache').send(CONSENT_CSS));

    // Supabase falls back to Site URL (this API's root) when a sign-in's return address isn't on
    // its allow list: hand the code on to the consent page, which holds the pending request.
    app.get<{ Querystring: Record<string, string> }>('/', async (req, reply) => {
      if (!req.query.code && !req.query.error_description) return reply.code(404).send({ error: 'not_found', message: 'Nothing here' } satisfies ApiError);
      const qs = new URLSearchParams(req.query).toString();
      return reply.redirect(`/oauth/consent?${qs}`, 302);
    });

    app.post('/oauth/approve', async (req, reply) => {
      const b = await bearer(o.verify, req);
      if ('error' in b && b.unchecked) return unchecked(reply);
      if ('error' in b) return reply.code(401).send({ error: 'unauthorized', message: b.error } satisfies ApiError);
      if (isAgentToken(b.claims)) return reply.code(403).send({ error: 'forbidden', message: 'Sign in with your own account to approve an agent.' } satisfies ApiError);
      const body = consentRequestSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'bad_request', message: body.error.issues[0]?.message ?? 'Bad request' } satisfies ApiError);
      const { authorizationId, action, scopes } = body.data;
      try {
        const a = await o.gateway.authorization(b.token, authorizationId);
        if (!a.pending) return { redirectUrl: a.redirectUrl };
        if (a.userId !== b.claims.sub) return reply.code(403).send({ error: 'forbidden', message: 'This request belongs to another account.' } satisfies ApiError);
        // Permissions are stored before Supabase issues a token, so the agent never runs without them.
        if (action !== 'approve') return await o.gateway.decide(b.token, authorizationId, action);
        const had = await o.store.access(b.claims.sub, a.client.id);
        try {
          await o.store.setAccess(b.claims.sub, { clientId: a.client.id, clientName: a.client.name, scopes });
        } catch (e) {
          if (e instanceof ScopeRequiresError) return reply.code(400).send({ error: 'bad_request', code: 'scope_requires', message: e.message } satisfies ApiError);
          throw e;
        }
        try {
          return await o.gateway.decide(b.token, authorizationId, action);
        } catch (e) {
          // Supabase didn't record the approval: put the permissions back as they were, so no
          // agent holds permissions without a grant the user can see in Connected agents.
          try {
            await (had ? o.store.setAccess(b.claims.sub, had) : o.store.removeAccess(b.claims.sub, a.client.id));
          } catch (restoreErr) {
            req.log.error({ err: restoreErr, clientId: a.client.id }, "couldn't put an agent's permissions back after a failed approval");
          }
          throw e;
        }
      } catch (e) {
        if (e instanceof GatewayError) {
          const status = e.status === 404 ? 404 : e.status === 401 || e.status === 403 ? 401 : 502;
          return reply.code(status).send({ error: status === 404 ? 'not_found' : status === 401 ? 'unauthorized' : 'internal', message: e.message } satisfies ApiError);
        }
        throw e;
      }
    });
  };
