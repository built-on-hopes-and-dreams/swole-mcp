// Runs the Supabase CLI against the LOCAL stack. On Windows, Docker lives in WSL Ubuntu
// (scripts/dev/wsl-docker-setup.sh), so the Linux CLI runs there on this same checkout.
//   npm run db:start | db:stop | db:reset | db:status | db:types
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies.supabase.replace(/^[^\d]*/, '');

// `supabase link` (npm run deploy:db) caches the cloud project's service versions in .temp/ and
// `start` reuses them. The cloud's PostgREST tag (e.g. v17.1) has no public image → let the CLI
// use its bundled default instead.
if (args[0] === 'start') rmSync(join(root, 'supabase/.temp/rest-version'), { force: true });

const cliArgs = args;
if (process.platform === 'win32') {
  const wslRoot = execFileSync('wsl', ['-d', 'Ubuntu', '--', 'wslpath', '-a', root.replaceAll('\\', '/')], { encoding: 'utf8' })
    .replace(/\0/g, '').trim();
  const cmd = `cd ~ && npx -y supabase@${version} ${cliArgs.join(' ')} --workdir '${wslRoot}'`;
  execFileSync('wsl', ['-d', 'Ubuntu', '--', 'bash', '-lc', cmd], { stdio: 'inherit' });
} else {
  execFileSync('npx', ['supabase', ...cliArgs], { cwd: root, stdio: 'inherit' });
}
