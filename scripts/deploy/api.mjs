// The API step: Render's service is made what render.yaml says, its variables included, then builds
// and runs this exact commit, if the API or its settings changed, or the last deploy failed. Resolves once it answers.
import { apiChangedSince, head, need, printOnlyMessages } from './lib.mjs';
import { workingDatabaseUrl } from './api-login.mjs';
import { applySettings, deploy, findService, liveCommit, readEnv, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';
import { link } from './supabase.mjs';

printOnlyMessages();
need('RENDER_API_KEY', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD');
const settings = readSettings();
const render = renderApi(process.env.RENDER_API_KEY);
const service = await findService(render, settings.service);
const current = await readEnv(render, service.id);

/** How each variable render.yaml only names gets its value. */
const SOURCES = {
  DATABASE_URL: () => workingDatabaseUrl({ current: current.DATABASE_URL, poolerUrl: link(settings.ref), ref: settings.ref }),
  PUBLIC_URL: () => service.url,
  SUPABASE_SECRET_KEY: () => {
    if (!current.SUPABASE_SECRET_KEY) throw new Error(`SUPABASE_SECRET_KEY isn't set on Render's ${settings.service}. Add it there once (Supabase → API Keys).`);
    return current.SUPABASE_SECRET_KEY;
  },
};
const wanted = { ...settings.plain };
for (const key of settings.secret) {
  if (!SOURCES[key]) throw new Error(`render.yaml names ${key}, but api.mjs doesn't say where its value comes from.`);
  wanted[key] = await SOURCES[key]();
}

const changed = await applySettings(render, service, settings, wanted);
const commit = head();
const live = await liveCommit(render, service.id);
if (changed || apiChangedSince(live)) await deploy(render, service.id, commit);
else console.log(`The API hasn't changed since ${live.slice(0, 7)}, which is live.`);

const health = await fetch(`${service.url}${settings.healthCheckPath}`, { signal: AbortSignal.timeout(90_000) });
if (!health.ok) throw new Error(`The API answers HTTP ${health.status} at ${settings.healthCheckPath}.`);
console.log('The API is live and answers.');
