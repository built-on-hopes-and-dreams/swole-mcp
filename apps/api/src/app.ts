import Fastify, { type FastifyPluginAsync } from 'fastify';
import { INVITE_SITE } from '@swole/shared';
import { env } from './env.js';
import { protectedScope } from './auth/plugin.js';
import { sameProtocol } from './auth/protocol.js';
import { supabaseTokenVerifier, type TokenVerifier } from './auth/verify.js';
import { healthRoutes } from './routes/health.js';
import { profileRoutes } from './profile/routes.js';
import { pgProfileStore, type ProfileStore } from './profile/store.js';
import { principals } from './commands/principal.js';
import { commandRoutes } from './commands/routes.js';
import { mcpRoutes } from './mcp/routes.js';
import { supabaseOAuthGateway, type OAuthGateway } from './oauth/gateway.js';
import { oauthRoutes } from './oauth/routes.js';
import { agentRoutes } from './agents/routes.js';
import { pgAccessStore, type AccessStore } from './agents/store.js';
import { socialRoutes } from './social/routes.js';
import { pgSocialStore, type SocialStore } from './social/store.js';
import { expoPushSender, expoReceipts, type PushSender, type ReceiptReader } from './social/push.js';
import { catalogRoutes } from './catalog/routes.js';
import { foodRoutes } from './foods/routes.js';
import { pgCatalogStore, type CatalogStore } from './catalog/store.js';
import { syncRoutes } from './sync/routes.js';
import { database, type Db } from './db/client.js';
import { accountRoutes, type AccountAdmin } from './account/routes.js';
import { allowedFrom, isAnyoneAllowed, type Allowed } from './swolegpt/allowed.js';
import { swoleGptImport } from './swolegpt/import.js';
import { swoleGptPublicRoutes, swoleGptRoutes } from './swolegpt/routes.js';
import { swoleGptSource, type Source } from './swolegpt/source.js';
import { inviteRoutes, newestApp } from './invite/routes.js';
import { webRoutes } from './web/routes.js';
import { supabaseAccountAdmin } from './supabase.js';

export interface AppDeps {
  verifyToken: TokenVerifier;
  /** The API's Postgres pool (role swole_api, under RLS): every data query. */
  db: () => Db;
  profiles: ProfileStore;
  catalog: CatalogStore;
  access: AccessStore;
  oauth: OAuthGateway;
  social: SocialStore;
  push: PushSender;
  receipts: ReceiptReader;
  /** Supabase Auth admin: account deletion removes the sign-in. */
  accounts: AccountAdmin;
  admins: ReadonlySet<string>;
  /** SwoleGPT, to bring an account over from; null while that is closed. */
  swoleGpt: Source | null;
  /** Who may (ADR 0117). */
  swoleGptAllowed: Allowed;
  /** What the database may grow to with imports, in bytes; left out, what its plan holds (swolegpt/import.ts). */
  swoleGptMost?: number;
  /** Where the newest Android build can be downloaded. */
  newestApp: () => Promise<string>;
  inviteSite: string | null;
  publicUrl: string;
  supabaseUrl: string;
  publishableKey: string;
}

const avatarUrl = (path: string) => `${env.supabaseUrl}/storage/v1/object/public/avatars/${path}`;

export const defaultDeps = (db: () => Db = () => database(env.databaseUrl)): AppDeps => ({
  verifyToken: supabaseTokenVerifier(env.supabaseUrl),
  db,
  profiles: pgProfileStore(db, env.supabaseUrl),
  catalog: pgCatalogStore(db),
  access: pgAccessStore(db),
  oauth: supabaseOAuthGateway(),
  social: pgSocialStore(db, avatarUrl),
  push: expoPushSender(fetch, env.expoAccessToken),
  receipts: expoReceipts(fetch, env.expoAccessToken),
  accounts: supabaseAccountAdmin(),
  admins: env.adminUserIds,
  swoleGpt: env.swoleGptUrl ? swoleGptSource({ address: env.swoleGptUrl, publicUrl: env.publicUrl, fetch }) : null,
  swoleGptAllowed: allowedFrom(env.swoleGptAllowed),
  newestApp: newestApp(env.releaseUrl, fetch),
  inviteSite: INVITE_SITE,
  publicUrl: env.publicUrl,
  supabaseUrl: env.supabaseUrl,
  publishableKey: env.supabasePublishableKey,
});

export function buildApp(deps: Partial<AppDeps> = {}) {
  const base = defaultDeps(deps.db);
  const d = { ...base, ...deps };
  const app = Fastify({ logger: true });
  const resolve = principals(d.access, { onTouchError: (err) => app.log.warn({ err }, "couldn't record when an agent was last used") });
  const report = (err: unknown) => app.log.warn({ err }, 'background write failed');

  // Public
  app.register(healthRoutes(d.db));
  app.register(webRoutes);
  app.register(inviteRoutes({ publicUrl: d.publicUrl, site: d.inviteSite, app: d.newestApp }));
  // Agents: the MCP endpoint checks its own tokens (it must answer the OAuth challenge), and the
  // consent page is where the user signs in to approve one (ADR 0026).
  app.register(mcpRoutes({ verify: d.verifyToken, resolve, db: d.db, publicUrl: d.publicUrl, supabaseUrl: d.supabaseUrl }));
  app.register(oauthRoutes({ verify: d.verifyToken, gateway: d.oauth, store: d.access, supabaseUrl: d.supabaseUrl, publishableKey: d.publishableKey, publicUrl: d.publicUrl }));

  app.register(swoleGptPublicRoutes(isAnyoneAllowed(d.swoleGptAllowed) ? d.swoleGpt : null));

  // Protected by default: add new user-facing routes here. Agents' tokens are refused.
  const userRoutes: FastifyPluginAsync = async (scope) => {
    // Leaving works from any version: an app too old for the rest can still delete its account.
    await scope.register(accountRoutes(d.db, d.accounts));
    await scope.register(appRoutes);
  };
  const appRoutes: FastifyPluginAsync = async (scope) => {
    scope.addHook('onRequest', sameProtocol);
    await scope.register(profileRoutes(d.profiles));
    await scope.register(catalogRoutes(d.catalog));
    await scope.register(foodRoutes(d.db));
    await scope.register(syncRoutes(d.db, { report }));
    await scope.register(agentRoutes(d.db, d.access, d.oauth));
    await scope.register(socialRoutes({ store: d.social, admins: d.admins }));
    await scope.register(swoleGptRoutes(d.swoleGpt && swoleGptImport(d.db, d.swoleGpt, { report: (err) => app.log.error({ err }, 'a SwoleGPT import failed'), most: d.swoleGptMost }), d.swoleGptAllowed));
  };
  app.register(protectedScope(d.verifyToken, userRoutes));

  // Commands: agents (and the app's read-only commands); the runner checks each agent's permissions.
  const commands: FastifyPluginAsync = async (scope) => {
    scope.addHook('onRequest', sameProtocol);
    await scope.register(commandRoutes(d.db, resolve));
  };
  app.register(protectedScope(d.verifyToken, commands, { allowAgents: true }));

  return app;
}
