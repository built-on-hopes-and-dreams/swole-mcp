// Supabase: migrations (+ seed files), edge functions, idempotent reference-data seed.
// Auth: SUPABASE_ACCESS_TOKEN (CI) or `npx supabase login` (laptop). DB password via env only.
import { existsSync, readdirSync } from 'node:fs';
import { need, rootPkg, run } from './lib.mjs';

need('SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD');

run(`npx supabase link --project-ref ${process.env.SUPABASE_PROJECT_ID}`);
run('npx supabase db push --remote --include-seed --yes');

// Auth settings (redirect URLs, providers, the OAuth server for agents) live in supabase/config.toml.
// Provider secrets come from env. The hosted Site URL is the API's public URL: Supabase's OAuth
// server sends agents' sign-in to Site URL + /oauth/consent, which the API serves (ADR 0026). The CLI
// takes SUPABASE_AUTH_SITE_URL over config.toml's local value ("swole://"); the app always passes
// its own swole:// redirect, so it doesn't use the Site URL.
if (process.env.SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID && process.env.SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET) {
  need('API_PUBLIC_URL');
  const site = process.env.API_PUBLIC_URL.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/]+$/.test(site)) {
    console.error(`API_PUBLIC_URL must be the API's https origin with no path, e.g. https://swole-mcp-api.onrender.com (got ${site}).`);
    process.exit(1);
  }
  run('npx supabase config push --yes', { env: { ...process.env, SUPABASE_AUTH_SITE_URL: site } });
} else {
  console.warn('Skipping `supabase config push`: set SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/_SECRET (docs/features/auth.md).');
}

const fnDir = 'supabase/functions';
const hasFunctions = existsSync(fnDir) && readdirSync(fnDir, { withFileTypes: true }).some((d) => d.isDirectory());
if (hasFunctions) run('npx supabase functions deploy --use-api --yes');
else console.log('No edge functions.');

if (rootPkg.scripts['db:seed']) run('npm run db:seed');
else console.log('No db:seed script yet.');
