// `npm run dev`: local Supabase (Docker in WSL on Windows) + API + Metro.
// WSL stops a distro ~15 s after its last session ends (`instanceIdleTimeout`,
// https://learn.microsoft.com/en-us/windows/wsl/wsl-config), taking Docker with it. So while dev
// runs we hold one idle WSL session open; closing dev releases it.
//
// Then it checks the API is up: its port must be free before anything starts, and it must answer
// GET /health within API_START_MS of turbo starting; otherwise dev stops everything and prints why
// (the API's own output, kept by scripts/dev/api.mjs in apps/api/.turbo/dev.log).
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_DIR, API_LOG, apiAddress, logTail, portProblem, waitForHealth } from './health.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const win = process.platform === 'win32';
/** How long the API has to answer /health once turbo starts (tsx compiles on the first run). */
const API_START_MS = 60_000;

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
const env = { ...process.env, ...(process.argv.includes('--prod') ? { SWOLE_PROD_JS: '1' } : {}) };
// turbo's own entry run by node (no npx or shell between), with its terminal UI named here, where the
// interactive command is: on Windows turbo's npm wrapper reads the console itself unless `--ui=tui` is
// on its command line (node_modules/turbo/bin/turbo, shouldOwnWindowsCtrlC), and two readers of one
// console split the keys between them.
const turbo = spawn(process.execPath, [join(root, 'node_modules/turbo/bin/turbo'), 'run', 'dev', '--ui=tui'], { cwd: root, stdio: 'inherit', env });
let ending = false;
// SIGTERM: turbo's wrapper hands it to turbo, which stops its tasks (a SIGINT it leaves to the terminal's process group).
const stop = () => {
  ending = true;
  turbo.kill('SIGTERM');
  keepAlive?.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
let exited = null;
const turboExit = new Promise((r) => turbo.on('exit', (code) => r((exited = { code }).code)));

const health = `http://127.0.0.1:${api.port}/health`;
let why = await waitForHealth(health, { timeoutMs: API_START_MS, stopped: () => ending || exited !== null });
if (exited && !ending) why = `turbo exited with code ${exited.code} first`;
if (why && !ending) {
  // Stop everything, give the terminal back (turbo's UI may not get to), then say why.
  ending = true;
  if (win) spawnSync('taskkill', ['/pid', String(turbo.pid), '/T', '/F'], { stdio: 'ignore' });
  else turbo.kill('SIGTERM');
  await turboExit;
  keepAlive?.kill();
  process.stdout.write('\x1b[?1049l\x1b[?25h\n');
  const holder = await portProblem(api);
  console.error(
    [
      `The API did not answer ${health} within ${API_START_MS / 1000} s (last: ${why}), so dev stopped.`,
      holder ? `Now: ${holder}.` : `Nothing is listening on port ${api.port}: the API exited or never got that far.`,
      `Its output (${API_LOG}):`,
      logTail(API_LOG),
      'Run it alone to see it live: npm run dev:api',
    ].join('\n'),
  );
  process.exit(1);
}
const code = await turboExit;
keepAlive?.kill();
process.exit(code ?? 0);
