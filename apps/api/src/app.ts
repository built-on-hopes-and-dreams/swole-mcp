import Fastify, { type FastifyPluginAsync } from 'fastify';
import { env } from './env.js';
import { protectedScope } from './auth/plugin.js';
import { supabaseTokenVerifier, type TokenVerifier } from './auth/verify.js';
import { healthRoutes } from './routes/health.js';
import { profileRoutes } from './profile/routes.js';
import { supabaseProfileStore, type ProfileStore } from './profile/store.js';
import { libraryRoutes } from './library/routes.js';
import { supabaseLibraryStore, type LibraryStore } from './library/store.js';

export interface AppDeps {
  verifyToken: TokenVerifier;
  profiles: ProfileStore;
  library: LibraryStore;
}

const defaultDeps = (): AppDeps => ({
  verifyToken: supabaseTokenVerifier(env.supabaseUrl),
  profiles: supabaseProfileStore,
  library: supabaseLibraryStore,
});

export function buildApp(deps: Partial<AppDeps> = {}) {
  const { verifyToken, profiles, library } = { ...defaultDeps(), ...deps };
  const app = Fastify({ logger: true });

  // Public
  app.register(healthRoutes);

  // Protected by default: add new user-facing routes here.
  const userRoutes: FastifyPluginAsync = async (scope) => {
    await scope.register(profileRoutes(profiles));
    await scope.register(libraryRoutes(library));
  };
  app.register(protectedScope(verifyToken, userRoutes));

  return app;
}
