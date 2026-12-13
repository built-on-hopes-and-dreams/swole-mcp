// `npm run dev`: local Supabase (Docker in WSL on Windows) + API + Metro.
// WSL stops a distro ~15 s after its last session ends (`instanceIdleTimeout`,
// https://learn.microsoft.com/en-us/windows/wsl/wsl-config), taking Docker with it. So while dev
// runs we hold one idle WSL session open; closing dev releases it.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const win = process.platform === 'win32';

const keepAlive = win ? spawn('wsl', ['-d', 'Ubuntu', '--', 'sleep', 'infinity'], { stdio: 'ignore' }) : null;

// Idempotent: prints the status table if already running.
const db = spawnSync(process.execPath, [join(root, 'scripts/dev/supabase-local.mjs'), 'start'], { stdio: 'inherit' });
if (db.status !== 0) {
  keepAlive?.kill();
  console.error('Local Supabase failed to start (see above). Docker setup: docs/local-dev.md');
  process.exit(db.status ?? 1);
}

// `--prod` (npm run dev:prod): Metro serves production JavaScript to the same dev build (scripts/dev/metro.mjs).
const env = { ...process.env, ...(process.argv.includes('--prod') ? { SWOLE_PROD_JS: '1' } : {}) };
const turbo = spawn('npx', ['turbo', 'run', 'dev'], { cwd: root, stdio: 'inherit', shell: win, env });
const stop = () => { turbo.kill(); keepAlive?.kill(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
turbo.on('exit', (code) => { keepAlive?.kill(); process.exit(code ?? 0); });
