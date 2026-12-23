// `npm run dev`'s check that the API is up (scripts/dev/dev.mjs): its port is free before anything
// starts, then dev waits until it answers GET /health, for as long as its processes are alive and
// starting (ADR 0059). The API's dev process (scripts/dev/api.mjs, tsx watch) and its server
// (scripts/dev/server-state.mjs, loaded into it) each write what they are doing to a state file
// tagged with dev's run id; the moment either ends without the API answering, dev stops and says why.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/api');
/** Where the API's dev process (scripts/dev/api.mjs) keeps its output. */
export const API_LOG = join(API_DIR, '.turbo', 'dev.log');
/** What the API's dev process (tsx watch, under api.mjs) and its server process are doing: see writeState. */
export const API_STATE = { watcher: join(API_DIR, '.turbo', 'dev-watcher.json'), server: join(API_DIR, '.turbo', 'dev-server.json') };
/** The environment variable that carries dev's run id to the API's processes (through turbo: dev passes all env). */
export const DEV_RUN = 'SWOLE_DEV_RUN';

/**
 * A process's state for dev to read: `{ run, pid, phase: 'running' | 'exited', code?, signal? }`. One
 * writer per file (api.mjs the watcher's, the server its own), whole-file writes; a reader that
 * catches one half-written reads nothing that turn and reads again on the next.
 */
export function writeState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state));
}

/** The state in `path` if this run wrote it, else null (none yet, a previous run's, or mid-write). */
export function readState(path, run) {
  try {
    const s = JSON.parse(readFileSync(path, 'utf8'));
    return s && s.run === run ? s : null;
  } catch {
    return null;
  }
}

/** Whether a process with this id exists (signal 0 only checks; EPERM: it exists, owned by another user). */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

/** The API's port and host as its process will see them: the shell's PORT/HOST win over apps/api/.env (as node's --env-file), else 3000 on every interface. */
export function apiAddress(envFile, env = process.env) {
  const file = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const port = Number(env.PORT ?? file.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`The API's PORT is not a port number: ${env.PORT ?? file.PORT}`);
  return { port, host: env.HOST ?? file.HOST ?? '0.0.0.0' };
}

/**
 * Where to ask the API for /health: the host it listens on, unless that is a wildcard (every
 * interface), where its loopback answers (IPv4 for 0.0.0.0, IPv6 for ::). An IPv6 host is bracketed.
 */
export function healthUrl({ port, host }) {
  const target = host === '0.0.0.0' || host === '' ? '127.0.0.1' : host === '::' ? '::1' : host;
  return `http://${target.includes(':') ? `[${target}]` : target}:${port}/health`;
}

/** Null when the port can be listened on now, else why not (EADDRINUSE: another process has it). */
export function portProblem({ port, host }) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (e) => resolve(e.code === 'EADDRINUSE' ? `port ${port} is already in use by another process` : `port ${port} can't be listened on (${e.code ?? e.message})`));
    try {
      server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(null)));
    } catch (e) {
      resolve(`port ${port} can't be listened on (${e.code ?? e.message})`);
    }
  });
}

/** How long a server process may be gone without saying so before dev counts it ended (tsx watch replaces it on a file change). */
export const GONE_GRACE_MS = 5_000;

const ended = (who, s) => `${who} ended (${s.signal ? `signal ${s.signal}` : `exit code ${s.code}`})`;

/**
 * Waits until `url` answers 2xx, for as long as the API's processes of this run are alive: no fixed
 * time, since a cold start under load (tsx compiling the API and @swole/shared while Gradle and Metro
 * build) takes as long as it takes. Resolves `{ ready: true, afterMs }`, or `{ ready: false, why }` the
 * moment the server exits, the watcher (tsx watch) exits, either process is gone without saying so,
 * or `stopped()` (dev is shutting down, turbo exited). Each turn's /health failure is kept as `last`
 * for the message.
 */
export async function waitForApi(url, { run, states = API_STATE, intervalMs = 500, fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false, read = readState, isAlive = alive }) {
  const start = now();
  let last = 'no answer yet';
  const gone = new Map(); // pid -> when it was first seen gone
  const goneFor = (pid) => {
    if (isAlive(pid)) {
      gone.delete(pid);
      return 0;
    }
    if (!gone.has(pid)) gone.set(pid, now());
    return now() - gone.get(pid);
  };
  for (;;) {
    if (stopped()) return { ready: false, why: `stopped while waiting (last: ${last})` };
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.ok) return { ready: true, afterMs: now() - start };
      last = `it answered HTTP ${res.status}`;
    } catch (e) {
      // A connection refused names its code; one accepted but never answered ends at the timeout.
      last = e?.name === 'TimeoutError' ? 'a connection was accepted but /health never answered' : (e?.cause?.code ?? e?.message ?? String(e));
    }
    const server = read(states.server, run);
    if (server?.phase === 'exited') return { ready: false, why: `${ended('the API server', server)} before answering (last: ${last})` };
    if (server && goneFor(server.pid) >= GONE_GRACE_MS) return { ready: false, why: `the API server (pid ${server.pid}) is gone without exiting normally (last: ${last})` };
    const watcher = read(states.watcher, run);
    if (watcher?.phase === 'exited') return { ready: false, why: `${ended("the API's dev process (tsx watch)", watcher)} (last: ${last})` };
    if (watcher && goneFor(watcher.pid) >= GONE_GRACE_MS) return { ready: false, why: `the API's dev process (pid ${watcher.pid}) is gone (last: ${last})` };
    await sleep(intervalMs);
  }
}

/** The last `lines` lines of a log file, or a note that there is none. */
export function logTail(path, lines = 40) {
  if (!existsSync(path)) return `(no log at ${path}: the API's dev process never started)`;
  return readFileSync(path, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}
