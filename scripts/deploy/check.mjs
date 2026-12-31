// The pipeline's first step: every key is there, and each one works, before anything is touched. It only
// reads. Whether a key may also write can't be seen without writing: docs/ci-cd.md says what to give each.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { pathToFileURL } from 'node:url';
import { need, out, printOnlyMessages, SECRETS } from './lib.mjs';
import { EAS_CLI, MOBILE } from './mobile.mjs';
import { findService, readEnv, runningCommit, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';
import { checkReads, checkWrites, link } from './supabase.mjs';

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

/**
 * Whether Expo holds this app's Firebase key, without which Google takes no notification for an Android phone. Only a person can put
 * it there (docs/ci-cd.md), and all else works without it, so this says and never stops a deploy.
 */
export async function pushKey(token, { owner, slug, android }, fetchFn = fetch) {
  const query = `query ($app: String!, $id: String!) { app { byFullName(fullName: $app) { androidAppCredentials(filter: { applicationIdentifier: $id, legacyOnly: false }) { googleServiceAccountKeyForFcmV1 { id } } } } }`;
  try {
    const res = await fetchFn('https://api.expo.dev/graphql', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables: { app: `@${owner}/${slug}`, id: android.package } }),
    });
    const { data } = await res.json();
    const kept = data?.app?.byFullName?.androidAppCredentials;
    if (!Array.isArray(kept)) return `Notifications on Android: not confirmed (Expo answered HTTP ${res.status}).`;
    return kept.some((c) => c.googleServiceAccountKeyForFcmV1)
      ? 'Notifications on Android: Expo has the Firebase key.'
      : "Notifications on Android: Expo has NO Firebase key, so none sent by the server reaches a phone. docs/ci-cd.md says how to add it.";
  } catch {
    return 'Notifications on Android: not confirmed (Expo did not answer).';
  }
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
      checkWrites();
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
  console.log(await pushKey(env.EXPO_TOKEN, JSON.parse(readFileSync(join(MOBILE, 'app.json'), 'utf8')).expo));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
