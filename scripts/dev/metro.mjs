// Metro for the dev build. `npm run dev:prod` sets SWOLE_PROD_JS=1: the same dev build then loads
// production JavaScript (no dev checks, minified), which is how to judge real speed without a
// release build. Reload the app after switching.
import { spawn } from 'node:child_process';

const prod = process.env.SWOLE_PROD_JS === '1';
const args = ['expo', 'start', ...(prod ? ['--no-dev', '--minify'] : []), ...process.argv.slice(2)];
if (prod) console.log('Metro: production JavaScript (--no-dev --minify).');
// Timings (lib/perf.ts) stay on in production JavaScript, so dev and prod speed can be compared.
const env = prod ? { ...process.env, EXPO_PUBLIC_PERF: '1' } : process.env;
const child = spawn('npx', args, { stdio: 'inherit', shell: process.platform === 'win32', env });
child.on('exit', (code) => process.exit(code ?? 0));
