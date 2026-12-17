import { buildApp } from './app.js';
import { env, requireEnv } from './env.js';

requireEnv();
const app = buildApp();
app.listen({ port: env.port, host: env.host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
