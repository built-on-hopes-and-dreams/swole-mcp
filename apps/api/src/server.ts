import { buildApp } from './app.js';
import { env } from './env.js';

const app = buildApp();
// Agent commands, the MCP endpoint and Connected agents write with the server key (ADR 0026).
if (!env.supabaseSecretKey)
  app.log.warn('SUPABASE_SECRET_KEY is not set: /mcp, /v1/commands and /v1/agents will fail. Local: `npm run db:status` prints it as "Secret".');
app.listen({ port: env.port, host: env.host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
