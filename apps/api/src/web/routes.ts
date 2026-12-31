import type { FastifyPluginAsync } from 'fastify';
import { LOGO_JPG } from './logo.js';
import { PAGE_CSS } from './page.js';

export const LOGO_PATH = '/web/logo.jpg';
export const CSS_PATH = '/web/page.css';

/** What the API's pages share: their look and the app's icon. */
export const webRoutes: FastifyPluginAsync = async (app) => {
  app.get(CSS_PATH, async (_req, reply) => reply.type('text/css; charset=utf-8').header('cache-control', 'no-cache').send(PAGE_CSS));
  app.get(LOGO_PATH, async (_req, reply) => reply.type('image/jpeg').header('cache-control', 'public, max-age=86400').send(LOGO_JPG));
};
