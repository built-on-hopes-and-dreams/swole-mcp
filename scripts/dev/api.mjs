// The API in development (apps/api `npm run dev`): tsx watch over src/server.ts, its output shown as is
// and also kept in apps/api/.turbo/dev.log (started afresh each run), so `npm run dev` can say why the
// API isn't answering: turbo's terminal UI keeps a task's output only on screen, and clears it on exit.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { API_DIR as api, API_LOG } from './health.mjs';

const tsxPackage = createRequire(join(api, 'package.json')).resolve('tsx/package.json');
const { bin } = JSON.parse(readFileSync(tsxPackage, 'utf8'));
const tsx = join(dirname(tsxPackage), typeof bin === 'string' ? bin : bin.tsx);
mkdirSync(dirname(API_LOG), { recursive: true });
const log = createWriteStream(API_LOG, { flags: 'w' });
// node runs tsx's own entry: no shell or npx between, so a stop reaches it on every platform.
const child = spawn(process.execPath, [tsx, 'watch', '--conditions=@swole/source', '--env-file-if-exists=.env', 'src/server.ts'], {
  cwd: api,
  stdio: ['inherit', 'pipe', 'pipe'],
});
child.stdout.on('data', (b) => {
  process.stdout.write(b);
  log.write(b);
});
child.stderr.on('data', (b) => {
  process.stderr.write(b);
  log.write(b);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => {
  log.end(`\n[dev] tsx watch ended (${signal ?? `exit code ${code}`})\n`);
  process.exitCode = code ?? 1;
});
