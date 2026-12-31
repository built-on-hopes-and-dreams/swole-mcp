import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  CommandError,
  SWOLEGPT_APP_LINK,
  SWOLEGPT_CLOSED,
  SWOLEGPT_RETURN_PATH,
  swoleGptFinishSchema,
  swoleGptMealsSchema,
  swoleGptSaveSchema,
  swoleGptStartSchema,
  type ApiError,
  type SwoleGptAccess,
} from '@swole/shared';
import { z } from 'zod';
import { STATUS_OF_ERROR, bodyOf } from '../commands/runner.js';
import { isAllowed, type Allowed } from './allowed.js';
import type { SwoleGptImport } from './import.js';
import { SourceError, type Source } from './source.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** A door of the import that someone who isn't let in can still use, to take back what they brought over. */
    forUndo?: true;
  }
}

/** To whoever the import isn't open to, every one of its doors says the same. */
const refuse = (reply: FastifyReply) => reply.code(403).send({ error: 'forbidden', code: SWOLEGPT_CLOSED, message: 'Bringing records over from SwoleGPT isn’t open yet.' } satisfies ApiError);

const bad = (reply: FastifyReply, e: z.ZodError) => reply.code(400).send({ error: 'bad_request', code: 'invalid', message: e.issues[0]?.message ?? 'Invalid request' } satisfies ApiError);

/** What SwoleGPT's sign-in and the browser need, with no one signed in to Swole. */
export const swoleGptPublicRoutes =
  (source: Source | null): FastifyPluginAsync =>
  async (app) => {
    if (!source) app.addHook('onRequest', async (_req, reply) => refuse(reply));
    app.get('/swolegpt/client.json', async (_req, reply) => reply.type('application/json').header('cache-control', 'public, max-age=300').send(source!.client));
    // Back from the browser: the app gets the code. Only the person who began can use it (it is told by the state, on their sign-in).
    app.get<{ Querystring: Record<string, string> }>(`/${SWOLEGPT_RETURN_PATH}`, { logLevel: 'silent' }, async (req, reply) => {
      const back = new URLSearchParams(Object.entries(req.query).filter(([k, v]) => ['state', 'code', 'error'].includes(k) && typeof v === 'string'));
      return reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').redirect(`${SWOLEGPT_APP_LINK}?${back}`, 302);
    });
  };

/**
 * The app's import screens (registered in the person's own scope). Who may is decided here for every door at once, so a
 * new one is shut until it says otherwise (ADR 0117): those let in use all of them; someone taken off the list keeps
 * the two that show and undo what they brought over, while there is any.
 */
export const swoleGptRoutes =
  (imports: SwoleGptImport | null, allowed: Allowed): FastifyPluginAsync =>
  async (app) => {
    const accessOf = async (person: string): Promise<SwoleGptAccess> => {
      if (!imports) return 'none';
      if (isAllowed(allowed, person)) return 'open';
      return (await imports.undoable(person)) ? 'undo' : 'none';
    };
    app.get('/v1/swolegpt/access', async (req) => ({ access: await accessOf(req.auth.claims.sub) }));
    await app.register(doors(imports!, accessOf));
  };

const doors =
  (it: SwoleGptImport, accessOf: (person: string) => Promise<SwoleGptAccess>): FastifyPluginAsync =>
  async (app) => {
    app.addHook('onRequest', async (req: FastifyRequest, reply) => {
      const access = await accessOf(req.auth.claims.sub);
      if (access === 'none' || (access === 'undo' && !req.routeOptions.config.forUndo)) return refuse(reply);
    });
    app.setErrorHandler((e, req, reply) => {
      if (e instanceof CommandError) return reply.code(STATUS_OF_ERROR[e.code]).send(bodyOf(e));
      if (e instanceof SourceError) {
        req.log.warn({ err: e }, 'swolegpt');
        // Not Swole's own fault: SwoleGPT didn't give what this needs, and the message says what to do.
        return reply.code(424).send({ error: 'unavailable', code: 'swolegpt', message: e.message } satisfies ApiError);
      }
      throw e;
    });

    app.get('/v1/swolegpt', { config: { forUndo: true } }, async (req, reply) => {
      const open = (await accessOf(req.auth.claims.sub)) === 'open';
      const view = await it.view(req.auth.claims.sub, open);
      // The last undo ended since the gate let them by: there is nothing left for them here.
      return !open && view.state === 'start' ? refuse(reply) : view;
    });
    app.post('/v1/swolegpt/start', async (req, reply) => {
      const p = swoleGptStartSchema.safeParse(req.body);
      return p.success ? it.start(req.auth.claims.sub, p.data.timeZone) : bad(reply, p.error);
    });
    app.post('/v1/swolegpt/finish', async (req, reply) => {
      const p = swoleGptFinishSchema.safeParse(req.body);
      if (!p.success) return bad(reply, p.error);
      await it.finish(req.auth.claims.sub, p.data.state, p.data.code);
      return it.view(req.auth.claims.sub, true);
    });
    app.put('/v1/swolegpt/meals', async (req, reply) => {
      const p = swoleGptMealsSchema.safeParse(req.body);
      if (!p.success) return bad(reply, p.error);
      await it.meals(req.auth.claims.sub, p.data.meals);
      return it.view(req.auth.claims.sub, true);
    });
    const page = z.object({ rule: z.string().min(1).max(100), from: z.coerce.number().int().min(0).default(0) });
    app.get('/v1/swolegpt/changes', async (req, reply) => {
      const p = page.safeParse(req.query);
      return p.success ? it.changes(req.auth.claims.sub, p.data.rule, p.data.from) : bad(reply, p.error);
    });
    // Saving and undoing go on after the answer: the app asks for the view until it is over.
    app.post('/v1/swolegpt/save', async (req, reply) => {
      const p = swoleGptSaveSchema.safeParse(req.body);
      if (!p.success) return bad(reply, p.error);
      await it.save(req.auth.claims.sub, p.data);
      return reply.code(202).send({ state: 'saving' });
    });
    app.post('/v1/swolegpt/undo', { config: { forUndo: true } }, async (req, reply) => {
      await it.undo(req.auth.claims.sub);
      return reply.code(202).send({ state: 'saving' });
    });
    app.delete('/v1/swolegpt', async (req) => {
      await it.cancel(req.auth.claims.sub);
      return it.view(req.auth.claims.sub, true);
    });
  };
