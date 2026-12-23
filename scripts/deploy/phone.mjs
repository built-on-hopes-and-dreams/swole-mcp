// The first deploy of the relational schema from a phone (phone.sh, in Google Cloud Shell): asks for
// four secrets, checks all of them and everything else that can fail, and only then changes anything.
//   1. Database: the cutover (cutover.mjs), after the word WIPE is typed.
//   2. API: Render gets the new DATABASE_URL and this branch, then builds this exact commit.
//   3. App: an EAS cloud build, to install from expo.dev. Then any exercise photos the bucket lacks.
// Secrets are typed here, live in this process only and are never printed or stored; the API's own
// DATABASE_URL is kept beside the backup, as the cutover always does. A run that was cut off is just
// run again: each part looks at what is already there.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { copyPhotos, cutover } from './cutover.mjs';
import { out } from './lib.mjs';
import { buildApp, easEnv, easOut } from './mobile.mjs';

const SUPABASE_REF = 'sjkksxssjrkdbgrjtots';
const SERVICE = 'swole-mcp-api';
const APP_ENV = ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'];
const BUILDS_PAGE = 'https://expo.dev/accounts/swole-mcp/projects/swole-mcp/builds';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Asks one question; a secret isn't shown as it is typed or pasted. */
function ask(question, { secret = false } = {}) {
  if (secret) process.stdout.write(question);
  const rl = createInterface({ input: process.stdin, output: secret ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout, terminal: true });
  return new Promise((resolve, reject) => {
    rl.on('SIGINT', () => (rl.close(), reject(new Error('Stopped.'))));
    // readline redraws its own line, so a shown question has to be its prompt.
    rl.question(secret ? '' : question, (a) => {
      rl.close();
      if (secret) process.stdout.write('\n');
      resolve(a.trim());
    });
  });
}

/** Asks for a secret until `check` accepts it (it returns what is wrong, or null). */
async function askUntil(question, check) {
  for (;;) {
    const v = await ask(question, { secret: true });
    const wrong = v ? await check(v) : 'Nothing was pasted.';
    if (!wrong) return v;
    console.log(`  ${wrong} Try again.`);
  }
}

/** Render's REST API (https://api-docs.render.com). */
export function renderApi(key, fetchFn = fetch) {
  return async (method, path, body) => {
    const res = await fetchFn(`https://api.render.com/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`Render ${method} ${path}: HTTP ${res.status}${path.includes('/env-vars') ? '' : ` ${text.slice(0, 300)}`}`), { status: res.status });
    return text ? JSON.parse(text) : null;
  };
}

/** The API's service, checked: it exists once and has the key it needs beside DATABASE_URL. */
export async function findService(render) {
  const found = (await render('GET', `/services?name=${SERVICE}&limit=20`)).map((x) => x.service).filter((s) => s.name === SERVICE);
  if (found.length !== 1) throw new Error(`Render shows ${found.length} services named ${SERVICE} for this key, not one.`);
  const vars = (await render('GET', `/services/${found[0].id}/env-vars?limit=100`)).map((x) => x.envVar);
  if (!vars.find((v) => v.key === 'SUPABASE_SECRET_KEY')?.value) throw new Error(`SUPABASE_SECRET_KEY isn't set in Render → ${SERVICE} → Environment. Add it, then run this again.`);
  return found[0];
}

const FAILED = ['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated'];

/** Points the service at `branch`, sets DATABASE_URL and deploys `commit`; resolves once it is live. */
export async function deployApi(render, service, { branch, commit, databaseUrl, pollMs = 10_000, log = console.log }) {
  await render('PUT', `/services/${service.id}/env-vars/DATABASE_URL`, { value: databaseUrl });
  if (service.branch !== branch) await render('PATCH', `/services/${service.id}`, { branch });
  const started = await render('POST', `/services/${service.id}/deploys`, { commitId: commit });
  // A 202 (queued behind another deploy) names none: the newest deploy of this commit is it.
  const newest = async () => (await render('GET', `/services/${service.id}/deploys?limit=20`)).map((x) => x.deploy).find((d) => d.commit?.id === commit);
  let last = null;
  for (;;) {
    const d = started?.id ? await render('GET', `/services/${service.id}/deploys/${started.id}`) : await newest();
    if (d && d.status !== last) log(`  API: ${(last = d.status).replaceAll('_', ' ')}`);
    if (d?.status === 'live') return;
    if (d && FAILED.includes(d.status)) throw new Error(`Render's deploy ended as ${d.status}. Its log: https://dashboard.render.com/web/${service.id}. Then run this again.`);
    await sleep(pollMs);
  }
}

async function main() {
  const branch = out('git rev-parse --abbrev-ref HEAD');
  const commit = out('git rev-parse HEAD');
  console.log(`\nSwole: deploying ${commit.slice(0, 7)} (${branch}).\nPaste each of these and press Enter. Nothing shows as you paste. Nothing changes until all are checked.\n`);

  process.env.SUPABASE_PROJECT_ID = SUPABASE_REF;
  process.env.SUPABASE_ACCESS_TOKEN = await askUntil('1 of 4. Supabase access token: ', async (v) => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_REF}`, { headers: { authorization: `Bearer ${v}` } });
    return res.ok ? null : `Supabase refused it (HTTP ${res.status}).`;
  });
  process.env.SUPABASE_DB_PASSWORD = await askUntil('2 of 4. Supabase database password: ', async () => null);
  let service;
  let render;
  await askUntil('3 of 4. Render API key: ', async (v) => {
    render = renderApi(v);
    try {
      service = await findService(render);
      return null;
    } catch (e) {
      if (e.status === 401) return 'Render refused it.';
      throw e;
    }
  });
  await askUntil('4 of 4. Expo access token: ', async (v) => {
    process.env.EXPO_TOKEN = v;
    try {
      easOut('whoami');
      return null;
    } catch {
      return 'Expo refused it.';
    }
  });
  const appEnv = easEnv('preview', 'project') + easEnv('preview', 'account');
  const missing = APP_ENV.filter((k) => !appEnv.includes(k));
  if (missing.length) throw new Error(`Expo's preview environment has no ${missing.join(', ')} (docs/ci-cd.md). Nothing was changed.`);
  console.log('\nAll four work.');

  const databaseUrl = await cutover({
    confirm: async () => {
      console.log("\nThe backup is saved. The next step deletes the old app's workouts, templates, routines and profiles from the live database. Sign-in accounts stay.");
      if ((await ask('Type WIPE to go on, or anything else to stop: ')) !== 'WIPE') throw new Error('Stopped. Nothing was deleted.');
    },
  });

  console.log('\nDatabase done. Deploying the API on Render (a few minutes).');
  await deployApi(render, service, { branch, commit, databaseUrl });
  const health = await fetch(`${service.serviceDetails.url}/health`);
  if (!health.ok) throw new Error(`The API is live but ${service.serviceDetails.url}/health answers HTTP ${health.status}.`);
  console.log('API live.\n\nStarting the app build on Expo.');

  buildApp();
  console.log(`\nThe app is building. When it finishes, open this on your phone and install it:\n${BUILDS_PAGE}`);

  try {
    copyPhotos();
  } catch {
    throw new Error('Everything is deployed except some exercise photos (listed above).');
  }
  console.log(`\nAll done. Install the app from:\n${BUILDS_PAGE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`\n${e.message}\nRun the same line again to carry on.`);
    process.exit(1);
  });
}
