// Loaded into the API server process in development (scripts/dev/api.mjs passes it to tsx watch as
// --import): it tells `npm run dev` that this server process is running, and how it ended, so dev
// waits for the API exactly as long as the server is alive and starting, and stops the moment it
// exits (a crash, a port taken, a bad .env) instead of guessing a time (ADR 0059). Nothing here runs
// outside `npm run dev` / `npm run dev:api`.
import { API_STATE, DEV_RUN, writeState } from './health.mjs';

const run = process.env[DEV_RUN] ?? null;
writeState(API_STATE.server, { run, pid: process.pid, phase: 'running' });
process.on('exit', (code) => writeState(API_STATE.server, { run, pid: process.pid, phase: 'exited', code }));
