// The database step: a backup while the old app is still in place (backup.mjs), migrations and seeds,
// auth settings, edge functions. Every part looks at what is there, so running it again is safe.
import { existsSync, readdirSync } from 'node:fs';
import { backUpIfDue } from './backup.mjs';
import { need, printOnlyMessages, run } from './lib.mjs';
import { findService, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';
import { link, push } from './supabase.mjs';

// Everything this step needs, checked before it changes anything.
printOnlyMessages();
need('SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD', 'SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID', 'SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET', 'RENDER_API_KEY');
const settings = readSettings();
const service = await findService(renderApi(process.env.RENDER_API_KEY), settings.service);

await link(settings.ref);
backUpIfDue();
push();

// Auth settings (redirect URLs, providers, the OAuth server for agents) live in supabase/config.toml
// and are pushed every time: without them agents can't sign in (ADR 0026) and Google sign-in breaks.
// The hosted Site URL is the API's public URL: Supabase's OAuth server sends agents' sign-in to
// Site URL + /oauth/consent, which the API serves. The CLI takes SUPABASE_AUTH_SITE_URL over
// config.toml's local value ("swole://"); the app always passes its own swole:// redirect.
run('npx supabase config push --yes', { env: { ...process.env, SUPABASE_AUTH_SITE_URL: service.url } });

const fnDir = 'supabase/functions';
if (existsSync(fnDir) && readdirSync(fnDir, { withFileTypes: true }).some((d) => d.isDirectory())) run('npx supabase functions deploy --use-api --yes');
else console.log('No edge functions.');
