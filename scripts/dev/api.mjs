// The API in development (apps/api `npm run dev`): tsx watch over src/server.ts, run by the API's dev
// process (scripts/dev/api-watcher.mjs), which shows its output, keeps it in apps/api/.turbo/dev.log,
// and tells `npm run dev` whether the API has ended (ADR 0059).
import { startApiWatcher } from './api-watcher.mjs';
import { API_DIR, API_LOG, DEV_RUN } from './health.mjs';

const { stopper, ended } = startApiWatcher({
  cwd: API_DIR,
  args: ['--conditions=@swole/source', '--env-file-if-exists=.env', 'src/server.ts'],
  run: process.env[DEV_RUN] ?? null,
  log: API_LOG,
});
process.on('SIGINT', () => stopper.interrupt());
process.on('SIGTERM', () => stopper.terminate());
if (process.platform === 'win32') process.on('SIGBREAK', () => stopper.terminate());
// This process ending any other way (an error) ends the tree too.
process.on('exit', () => stopper.terminate());
const { code } = await ended;
process.exitCode = code ?? 1;
