// `npm run dev`: local Supabase (Docker in WSL on Windows) + API + Metro.
// WSL stops a distro ~15 s after its last session ends (`instanceIdleTimeout`,
// https://learn.microsoft.com/en-us/windows/wsl/wsl-config), taking Docker with it. So while dev
// runs we hold one idle WSL session open; closing dev releases it.
//
// Then it checks the API is up: its port must be free before anything starts, and dev waits until it
// answers GET /health for as long as the API has not ended (scripts/dev/health.mjs waitForApi: no
// fixed time, a cold start under load takes what it takes), as the API's dev process says
// (scripts/dev/api-watcher.mjs: a server tsx watch replaces on a saved file is not the end). The
// moment the API's server ends by itself or its tsx watch ends, dev stops everything and prints why
// (the API's own output, kept by the dev process in apps/api/.turbo/dev.log).
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_DIR, API_LOG, DEV_RUN, apiAddress, healthUrl, logTail, portProblem, waitForApi } from './health.mjs';
import { processStopper, restoreTerminal } from './processes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const win = process.platform === 'win32';

const api = apiAddress(join(API_DIR, '.env'));
const busy = await portProblem(api);
if (busy) {
  console.error(`The API can't start: ${busy}. A previous dev run may still be alive: stop it (or the process holding the port), or set PORT in apps/api/.env.`);
  process.exit(1);
}

const keepAlive = win ? spawn('wsl', ['-d', 'Ubuntu', '--', 'sleep', 'infinity'], { stdio: 'ignore' }) : null;

// Idempotent: prints the status table if already running.
const db = spawnSync(process.execPath, [join(root, 'scripts/dev/supabase-local.mjs'), 'start'], { stdio: 'inherit' });
if (db.status !== 0) {
  keepAlive?.kill();
  console.error('Local Supabase failed to start (see above). Docker setup: docs/local-dev.md');
  process.exit(db.status ?? 1);
}

// Apply migrations and seed files this database hasn't had yet (a pulled branch may add both).
// Already-applied ones are skipped, so this is quick and keeps your local data.
const migrate = spawnSync(process.execPath, [join(root, 'scripts/dev/supabase-local.mjs'), 'db', 'push', '--include-seed', '--yes'], { stdio: 'inherit' });
if (migrate.status !== 0) {
  keepAlive?.kill();
  console.error('Applying local migrations failed (see above). To start the local database over: npm run db:reset');
  process.exit(migrate.status ?? 1);
}

// Exercise photos for the local bucket: copied once, then only new ones. The app runs without them,
// so a failure (offline, the local bucket unreachable) only warns.
const images = spawnSync('npm', ['run', 'catalog:images'], { cwd: root, stdio: 'inherit', shell: win });
if (images.status !== 0) console.warn('Exercise photos were not copied to the local bucket (see above); the app shows none until `npm run catalog:images` works.');

// `--prod` (npm run dev:prod): Metro serves production JavaScript to the same dev build (scripts/dev/metro.mjs).
// This run's id reaches the API's processes (turbo passes dev tasks every variable), so dev reads
// only the state they write now, never a previous run's.
const run = randomUUID();
const env = { ...process.env, [DEV_RUN]: run, ...(process.argv.includes('--prod') ? { SWOLE_PROD_JS: '1' } : {}) };
// turbo's own entry run by node (no npx or shell between), with its terminal UI named here, where the
// interactive command is: on Windows turbo's npm wrapper reads the console itself unless `--ui=tui` is
// on its command line (node_modules/turbo/bin/turbo, shouldOwnWindowsCtrlC), and two readers of one
// console split the keys between them.
const turbo = spawn(process.execPath, [join(root, 'node_modules/turbo/bin/turbo'), 'run', 'dev', '--ui=tui'], { cwd: root, stdio: 'inherit', env });
let ending = false;
// Stopping ends turbo, its tasks and what they started (the API server under tsx), on every platform
// (scripts/dev/processes.mjs): Ctrl+C on Windows reaches them through the console (or turbo's UI), so
// dev waits for turbo before it ends the tree; a stop asked for ends it at once.
const stopper = processStopper(turbo);
const interrupt = () => {
  ending = true;
  stopper.interrupt();
  keepAlive?.kill();
};
const terminate = () => {
  ending = true;
  stopper.terminate();
  keepAlive?.kill();
};
process.on('SIGINT', interrupt);
process.on('SIGTERM', terminate);
// The console window closing (Windows), the terminal hanging up (elsewhere).
process.on(win ? 'SIGBREAK' : 'SIGHUP', terminate);
let exited = null;
const turboExit = new Promise((r) => turbo.on('exit', (code) => r((exited = { code }).code)));

const health = healthUrl(api);
const waited = await waitForApi(health, { run, stopped: () => ending || exited !== null });
let why = waited.ready ? null : waited.why;
if (exited && !ending) why = `turbo exited with code ${exited.code} first`;
// Without a terminal turbo prints plain lines (no UI to draw over), so say when the API is up.
if (waited.ready && !process.stdout.isTTY) console.log(`[dev] The API answered ${health} after ${Math.round(waited.afterMs / 1000)} s.`);
if (why && !ending) {
  // Stop everything, give the terminal back (turbo's UI may not get to), then say why.
  ending = true;
  stopper.terminate();
  await turboExit;
  keepAlive?.kill();
  restoreTerminal();
  process.stdout.write('\n');
  const holder = await portProblem(api);
  console.error(
    [
      `The API never answered ${health}: ${why}. So dev stopped.`,
      holder ? `Now: ${holder}.` : `Nothing is listening on port ${api.port}.`,
      `Its output (${API_LOG}):`,
      logTail(API_LOG),
      'Run it alone to see it live: npm run dev:api',
    ].join('\n'),
  );
  process.exit(1);
}
const code = await turboExit;
keepAlive?.kill();
// Ended by force, turbo's UI never gave the console back.
if (stopper.endedHard()) restoreTerminal();
// Nothing dev started may outlive it on the API's port: if something does, say so.
const left = await portProblem(api);
if (left) console.error(`After dev stopped, ${left}: a process dev started may still be running (Windows: find it with netstat -ano | findstr :${api.port}).`);
process.exit(code ?? 0);
