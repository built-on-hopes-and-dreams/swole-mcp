// Metro for the dev build. `npm run dev:prod` sets SWOLE_PROD_JS=1: the same dev build then loads
// production JavaScript (no dev checks, minified), which is how to judge real speed without a
// release build. Reload the app after switching.
import { spawn } from 'node:child_process';

const prod = process.env.SWOLE_PROD_JS === '1';
const args = ['expo', 'start', ...(prod ? ['--no-dev', '--minify'] : []), ...process.argv.slice(2)];
if (prod) console.log('Metro: production JavaScript (--no-dev --minify).');
const child = spawn('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
