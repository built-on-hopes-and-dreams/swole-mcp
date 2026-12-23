// The pipeline's first step: every key is there, and each one works, before anything is touched. It only
// reads. Whether a key may also write can't be seen without writing: docs/ci-cd.md says what to give each.
import postgres from 'postgres';
import { pathToFileURL } from 'node:url';
import { need, out, printOnlyMessages, SECRETS } from './lib.mjs';
import { EAS_CLI, MOBILE } from './mobile.mjs';
import { findService, readEnv, runningCommit, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';
import { checkReads, link, query } from './supabase.mjs';

/** Runs every check, whatever the others say, and throws one error naming all that failed. */
export async function checkAll(checks) {
  const wrong = [];
  for (const [key, check] of Object.entries(checks)) {
    try {
      await check();
    } catch (e) {
      wrong.push(`${key}: ${e.message}`);
    }
  }
  if (wrong.length) throw new Error(`These keys don't work. Nothing was changed. How to make each one: docs/ci-cd.md.\n  ${wrong.join('\n  ')}`);
}

/** Google answers a made-up sign-in code with invalid_client only when the id or secret itself is wrong. */
export async function checkGoogle(id, secret, redirect, fetchFn = fetch) {
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code: 'swole-key-check', client_id: id, client_secret: secret, redirect_uri: redirect }),
  });
  const { error } = await res.json();
  if (error === 'invalid_client' || error === 'unauthorized_client') throw new Error('Google says the client id and secret are not a pair it knows');
  if (error === 'redirect_uri_mismatch') throw new Error(`the Google client doesn't list the redirect address ${redirect}`);
  // Only Google's own words for a wrong key stop a deploy; any other answer says nothing about them.
  if (error !== 'invalid_grant') console.log(`Google sign-in keys: not confirmed (Google answered ${error ?? `HTTP ${res.status}`}).`);
}

async function main() {
  const settings = readSettings();
  need(...Object.keys(SECRETS));
  const env = process.env;
  let pooler;
  await checkAll({
    SUPABASE_ACCESS_TOKEN: async () => {
      // First what the token may read, so all it lacks is named at once.
      await checkReads(settings.ref);
      pooler = await link(settings.ref);
      query('select 1 as ok');
    },
    SUPABASE_DB_PASSWORD: async () => {
      if (!pooler) throw new Error("not checked, because the access token didn't work");
      // As options, not a URL: a password with % in it would be read as an escape.
      const { hostname, port, username } = new URL(pooler);
      const sql = postgres({ host: hostname, port: Number(port), username, password: env.SUPABASE_DB_PASSWORD, database: 'postgres', ssl: 'require', max: 1, prepare: false, connect_timeout: 15 });
      try {
        await sql`select 1`;
      } finally {
        await sql.end({ timeout: 5 });
      }
    },
    'SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID and _SECRET': () =>
      checkGoogle(env.SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID, env.SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET, `${settings.plain.SUPABASE_URL}/auth/v1/callback`),
    RENDER_API_KEY: async () => {
      const render = renderApi(env.RENDER_API_KEY);
      const service = await findService(render, settings.service);
      const live = await runningCommit(render, service.id);
      console.log(`Render's ${settings.service} runs ${live ? `commit ${live.slice(0, 7)}` : 'a commit it does not name'}; deploys by itself on a push: ${service.autoDeployTrigger === 'off' ? 'no' : `yes (${service.autoDeployTrigger}), which the API step turns off`}.`);
      const vars = await readEnv(render, service.id);
      if (!vars.SUPABASE_SECRET_KEY) throw new Error(`the key works, but ${settings.service} has no SUPABASE_SECRET_KEY in Render → Environment`);
    },
    EXPO_TOKEN: () => void out(`${EAS_CLI} build:list --platform android --limit 1 --json --non-interactive`, { cwd: MOBILE }),
  });
  console.log('Every key the deploy needs is set and works.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
