import { buildApp, defaultDeps } from './app.js';
import { env, requireEnv } from './env.js';
import { startWorker } from './jobs/worker.js';
import { supabaseStorageRemover } from './supabase.js';

requireEnv();
const deps = defaultDeps();
const app = buildApp(deps);
const stopWorker = startWorker({ db: deps.db, social: deps.social, push: deps.push, receipts: deps.receipts, storage: supabaseStorageRemover(), log: app.log });
app.addHook('onClose', async () => stopWorker());
app.listen({ port: env.port, host: env.host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
