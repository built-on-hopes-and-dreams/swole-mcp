// The API in development (apps/api `npm run dev`): tsx watch over src/server.ts, its output shown as is
// and also kept in apps/api/.turbo/dev.log (started afresh each run), so `npm run dev` can say why the
// API isn't answering: turbo's terminal UI keeps a task's output only on screen, and clears it on exit.
// Each chunk is written to the log at once (writeSync), so a stop by force loses none of it.
// It also tells `npm run dev` what it is doing (health.mjs writeState): running, then how tsx ended;
// the server process tells its own part (server-state.mjs, loaded into it with --import).
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { API_DIR as api, API_LOG, API_STATE, DEV_RUN, writeState } from './health.mjs';
import { processStopper } from './processes.mjs';

const tsxPackage = createRequire(join(api, 'package.json')).resolve('tsx/package.json');
const { bin } = JSON.parse(readFileSync(tsxPackage, 'utf8'));
const tsx = join(dirname(tsxPackage), typeof bin === 'string' ? bin : bin.tsx);
mkdirSync(dirname(API_LOG), { recursive: true });
const log = openSync(API_LOG, 'w');
const run = process.env[DEV_RUN] ?? null;
// --import takes a URL (a bare Windows path, C:\…, reads as a URL scheme).
const serverState = new URL('./server-state.mjs', import.meta.url).href;
// node runs tsx's own entry: no shell or npx between, so a stop reaches it on every platform. No
// stdin: tsx watch reads it for a Return-key rerun, which would make it a second reader of the
// console beside turbo's UI (keys split between them); a saved file reruns it.
const child = spawn(process.execPath, [tsx, 'watch', '--conditions=@swole/source', '--env-file-if-exists=.env', `--import=${serverState}`, 'src/server.ts'], {
  cwd: api,
  stdio: ['ignore', 'pipe', 'pipe'],
});
writeState(API_STATE.watcher, { run, pid: process.pid, phase: 'running' });
child.stdout.on('data', (b) => {
  process.stdout.write(b);
  writeSync(log, b);
});
child.stderr.on('data', (b) => {
  process.stderr.write(b);
  writeSync(log, b);
});
// tsx runs the server as a child of its own: a stop ends both (scripts/dev/processes.mjs; on Windows
// killing tsx's CLI alone leaves the server holding the port). Ctrl+C is passed on as SIGINT elsewhere;
// on Windows the console reaches them itself, and the tree is ended if they don't exit in time.
const stopper = processStopper(child, { interruptSignal: 'SIGINT' });
process.on('SIGINT', () => stopper.interrupt());
process.on('SIGTERM', () => stopper.terminate());
if (process.platform === 'win32') process.on('SIGBREAK', () => stopper.terminate());
// This process ending any other way (an error) ends the tree too.
process.on('exit', () => stopper.terminate());
child.on('exit', (code, signal) => {
  writeSync(log, `\n[dev] tsx watch ended (${signal ?? `exit code ${code}`})\n`);
  closeSync(log);
  writeState(API_STATE.watcher, { run, pid: process.pid, phase: 'exited', code, signal });
  process.exitCode = code ?? 1;
});
