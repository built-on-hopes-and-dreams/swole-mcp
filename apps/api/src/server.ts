import { buildApp, defaultDeps } from './app.js';
import { env } from './env.js';
import { startWorker } from './jobs/worker.js';
import { supabaseStorageRemover } from './supabase.js';

const deps = defaultDeps();
const app = buildApp(deps);
if (!env.databaseUrl) app.log.warn('DATABASE_URL is not set: every data route will fail. Local: see docs (the swole_api role on the local database).');
if (!env.supabaseSecretKey) app.log.warn('SUPABASE_SECRET_KEY is not set: storage clean-up (old avatars, deleted accounts) will fail.');
const stopWorker = env.databaseUrl
  ? startWorker({ db: deps.db, social: deps.social, push: deps.push, storage: supabaseStorageRemover(), log: app.log })
  : () => {};
app.addHook('onClose', async () => stopWorker());
app.listen({ port: env.port, host: env.host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
