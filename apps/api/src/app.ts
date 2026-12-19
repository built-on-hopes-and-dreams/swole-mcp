import Fastify, { type FastifyPluginAsync } from 'fastify';
import { env } from './env.js';
import { protectedScope } from './auth/plugin.js';
import { supabaseTokenVerifier, type TokenVerifier } from './auth/verify.js';
import { healthRoutes } from './routes/health.js';
import { profileRoutes } from './profile/routes.js';
import { supabaseProfileStore, type ProfileStore } from './profile/store.js';
import { libraryRoutes } from './library/routes.js';
import { supabaseLibraryStore, type LibraryStore } from './library/store.js';
import { supabaseCommandStore, type CommandStore } from './commands/store.js';
import { principals } from './commands/principal.js';
import { commandRoutes } from './commands/routes.js';
import { mcpRoutes } from './mcp/routes.js';
import { supabaseOAuthGateway, type OAuthGateway } from './oauth/gateway.js';
import { oauthRoutes } from './oauth/routes.js';
import { agentRoutes } from './agents/routes.js';
import { afterWorkoutsPushed, socialRoutes } from './social/routes.js';
import { supabaseSocialStore, type SocialStore } from './social/store.js';
import { expoPushSender, type PushSender } from './social/push.js';
import { catalogRoutes } from './catalog/routes.js';
import { pgCatalogStore, type CatalogStore } from './catalog/store.js';
import { database } from './db/client.js';

export interface AppDeps {
  verifyToken: TokenVerifier;
  profiles: ProfileStore;
  library: LibraryStore;
  catalog: CatalogStore;
  commands: CommandStore;
  oauth: OAuthGateway;
  social: SocialStore;
  push: PushSender;
  admins: ReadonlySet<string>;
  publicUrl: string;
  supabaseUrl: string;
  publishableKey: string;
}

const defaultDeps = (): AppDeps => ({
  verifyToken: supabaseTokenVerifier(env.supabaseUrl),
  profiles: supabaseProfileStore,
  library: supabaseLibraryStore,
  catalog: pgCatalogStore(() => database(env.databaseUrl)),
  commands: supabaseCommandStore(),
  oauth: supabaseOAuthGateway(),
  social: supabaseSocialStore(supabaseProfileStore.avatarUrl),
  push: expoPushSender(fetch, env.expoAccessToken),
  admins: env.adminUserIds,
  publicUrl: env.publicUrl,
  supabaseUrl: env.supabaseUrl,
  publishableKey: env.supabasePublishableKey,
});

export function buildApp(deps: Partial<AppDeps> = {}) {
  const d = { ...defaultDeps(), ...deps };
  const app = Fastify({ logger: true });
  const resolve = principals(d.commands, { onTouchError: (err) => app.log.warn({ err }, "couldn't record when an agent was last used") });

  // Public
  app.register(healthRoutes);
  // Agents: the MCP endpoint checks its own tokens (it must answer the OAuth challenge), and the
  // consent page is where the user signs in to approve one (ADR 0026).
  app.register(mcpRoutes({ verify: d.verifyToken, resolve, store: d.commands, publicUrl: d.publicUrl, supabaseUrl: d.supabaseUrl }));
  app.register(
    oauthRoutes({ verify: d.verifyToken, gateway: d.oauth, store: d.commands, supabaseUrl: d.supabaseUrl, publishableKey: d.publishableKey, publicUrl: d.publicUrl }),
  );

  // Protected by default: add new user-facing routes here. Agents' tokens are refused.
  const userRoutes: FastifyPluginAsync = async (scope) => {
    await scope.register(profileRoutes(d.profiles));
    await scope.register(catalogRoutes(d.catalog));
    await scope.register(libraryRoutes(d.library, { afterWorkouts: afterWorkoutsPushed(d.social, d.push) }));
    await scope.register(agentRoutes(d.commands, d.oauth));
    await scope.register(socialRoutes({ store: d.social, push: d.push, admins: d.admins }));
  };
  app.register(protectedScope(d.verifyToken, userRoutes));

  // Commands: the app and agents alike; the runner checks each agent's permissions.
  app.register(protectedScope(d.verifyToken, commandRoutes(d.commands, resolve), { allowAgents: true }));

  return app;
}
