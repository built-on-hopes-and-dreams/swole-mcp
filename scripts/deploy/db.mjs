// Supabase: migrations (+ seed files), edge functions, idempotent reference-data seed.
// Auth: SUPABASE_ACCESS_TOKEN (CI) or `npx supabase login` (laptop). DB password via env only.
import { existsSync, readdirSync } from 'node:fs';
import { need, rootPkg, run } from './lib.mjs';

// Everything this step needs, checked before it changes anything. Auth settings (redirect URLs,
// providers, the OAuth server for agents) live in supabase/config.toml and are pushed every time:
// without them agents can't sign in (ADR 0026) and Google sign-in breaks.
need('SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD', 'SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID', 'SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET', 'API_PUBLIC_URL');
// The hosted Site URL is the API's public URL: Supabase's OAuth server sends agents' sign-in to
// Site URL + /oauth/consent, which the API serves. The CLI takes SUPABASE_AUTH_SITE_URL over
// config.toml's local value ("swole://"); the app always passes its own swole:// redirect, so it
// doesn't use the Site URL.
const site = process.env.API_PUBLIC_URL;
let origin = null;
try {
  origin = new URL(site).origin;
} catch {}
// Exactly an https origin: no path, query, fragment, user or trailing slash.
if (!site.startsWith('https://') || origin !== site) {
  console.error(`API_PUBLIC_URL must be the API's https origin with no path or trailing slash, e.g. https://swole-mcp-api.onrender.com (got "${site}").`);
  process.exit(1);
}

run(`npx supabase link --project-ref ${process.env.SUPABASE_PROJECT_ID}`);
run('npx supabase db push --remote --include-seed --yes');
run('npx supabase config push --yes', { env: { ...process.env, SUPABASE_AUTH_SITE_URL: site } });

const fnDir = 'supabase/functions';
const hasFunctions = existsSync(fnDir) && readdirSync(fnDir, { withFileTypes: true }).some((d) => d.isDirectory());
if (hasFunctions) run('npx supabase functions deploy --use-api --yes');
else console.log('No edge functions.');

if (rootPkg.scripts['db:seed']) run('npm run db:seed');
else console.log('No db:seed script yet.');

// Last, so a failed photo copy never holds back the auth settings or functions above: exercise
// photos live in the public exercise-images bucket (the migration makes it). Copies only the ones
// the bucket doesn't have yet; a failure stops here with the list, and re-running copies the rest.
// A photo its source says is gone (404/410, or an empty or oversized file) only warns: that exercise shows no photo.
run('npm run catalog:images -- --remote');
