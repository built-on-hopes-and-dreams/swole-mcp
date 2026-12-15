import { buildApp } from './app.js';
import { env } from './env.js';

const app = buildApp();
// Agent commands, the MCP endpoint, Connected agents (ADR 0026) and friends (ADR 0029) use the server key.
if (!env.supabaseSecretKey)
  app.log.warn('SUPABASE_SECRET_KEY is not set: /mcp, /v1/commands, /v1/agents and /v1/social will fail. Local: `npm run db:status` prints it as "Secret".');
app.listen({ port: env.port, host: env.host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
