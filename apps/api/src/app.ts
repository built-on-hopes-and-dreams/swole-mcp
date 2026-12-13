import Fastify, { type FastifyPluginAsync } from 'fastify';
import { env } from './env.js';
import { protectedScope } from './auth/plugin.js';
import { supabaseTokenVerifier, type TokenVerifier } from './auth/verify.js';
import { healthRoutes } from './routes/health.js';
import { profileRoutes } from './profile/routes.js';
import { supabaseProfileStore, type ProfileStore } from './profile/store.js';

export interface AppDeps {
  verifyToken: TokenVerifier;
  profiles: ProfileStore;
}

const defaultDeps = (): AppDeps => ({
  verifyToken: supabaseTokenVerifier(env.supabaseUrl),
  profiles: supabaseProfileStore,
});

export function buildApp(deps: Partial<AppDeps> = {}) {
  const { verifyToken, profiles } = { ...defaultDeps(), ...deps };
  const app = Fastify({ logger: true });

  // Public
  app.register(healthRoutes);

  // Protected by default: add new user-facing routes here.
  const userRoutes: FastifyPluginAsync = async (scope) => {
    await scope.register(profileRoutes(profiles));
  };
  app.register(protectedScope(verifyToken, userRoutes));

  return app;
}
