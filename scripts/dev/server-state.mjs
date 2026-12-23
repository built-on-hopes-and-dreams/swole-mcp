// Loaded into each API server process in development (scripts/dev/api-watcher.mjs passes it to tsx
// watch as --import): it tells the API's dev process, through the report file the dev process names
// (SWOLE_DEV_SERVER_REPORT), that this server is running and how it ended, so the dev process can say
// whether the API has ended or is only being restarted (ADR 0059). Nothing here runs outside
// `npm run dev` / `npm run dev:api`.
//
// How it ended: tsx's preflight (tsx/dist/preflight.cjs) ends the server on SIGINT and SIGTERM, when
// nothing else handles them, with exit code 128 + the signal's number; that is how tsx watch's restart
// (SIGTERM, on a saved file) and a stop (Ctrl+C) end it, and this `exit` handler runs. The API itself
// exits only with its own code (src/server.ts: 1 when it can't listen) and handles neither signal; if
// it ever does, it must end with 128 + the signal's number too, or a restart reads as its end.
// Ended without its exit handler (SIGKILL, an out-of-memory abort, a native crash, a SIGTERM before
// tsx's preflight has set its handler; on Windows tsx watch's kill is TerminateProcess), it writes
// nothing: its report stays `running`, and the dev process sees that its pid is gone.
import { constants } from 'node:os';
import { SERVER_REPORT_ENV, writeState } from './health.mjs';

const report = process.env[SERVER_REPORT_ENV];
if (!report) throw new Error(`${SERVER_REPORT_ENV} is not set: server-state.mjs is loaded by scripts/dev/api-watcher.mjs, which sets it`);
const bySignal = new Map(['SIGINT', 'SIGTERM'].map((name) => [128 + constants.signals[name], name]));
writeState(report, { pid: process.pid, phase: 'running' });
process.on('exit', (code) => writeState(report, { pid: process.pid, phase: 'exited', code, signal: bySignal.get(code) ?? null }));
