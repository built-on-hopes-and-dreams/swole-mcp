// `npm run dev`'s check that the API is up (scripts/dev/dev.mjs): its port is free before anything
// starts, then dev waits until it answers GET /health, for as long as the API has not ended (ADR 0059).
// One process says whether it has: the API's dev process (scripts/dev/api-watcher.mjs, run by
// scripts/dev/api.mjs), the parent of tsx watch. It knows whether tsx watch is alive, and it hears from
// each server tsx watch starts (scripts/dev/server-state.mjs, loaded into it) how that server ended:
// replaced by a restart (a saved file), which is not the end, or by itself (a crash, a taken port).
// It writes one state file, tagged with dev's run id, which dev reads.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/api');
/** Where the API's dev process (scripts/dev/api.mjs) keeps its output. */
export const API_LOG = join(API_DIR, '.turbo', 'dev.log');
/**
 * Whether the API has ended, as its dev process (api-watcher.mjs apiAuthority) says, for dev: `{ run,
 * pid, phase: 'running' }` while tsx watch is alive and its server is starting or running; `{ run, pid,
 * phase: 'gone', server, reason: 'signal' | 'vanished', signal? }` while no server runs and tsx watch
 * will start the next one (being replaced, or killed from outside: not the end, said in the API's
 * output); or `{ run, pid, phase: 'ended', process: 'server' | 'tsx watch', code, signal }` once the
 * server ended by itself or tsx watch exited. `pid` is the dev process's own (it is never replaced).
 */
export const API_STATE = join(API_DIR, '.turbo', 'dev-api.json');
/**
 * Where each server one API dev process starts tells it how it is: `{ pid, phase: 'running' }`, then
 * `{ pid, phase: 'exited', code, signal }` (server-state.mjs). `id` is the dev process's own, new each
 * time it starts, so a server outliving an earlier dev process (orphaned when that one or its tsx watch
 * was killed by force) writes to that one's file, never to this one's: a shared file tagged by run would
 * still let the orphan overwrite this run's report, which ignoring the tag cannot bring back. Private to
 * the dev process, which removes it when tsx watch's output has closed; dev never reads it.
 */
export const serverReportPath = (id) => join(API_DIR, '.turbo', `dev-server-${id}.json`);
/** The environment variable that tells the server (server-state.mjs) where its report goes. */
export const SERVER_REPORT_ENV = 'SWOLE_DEV_SERVER_REPORT';
/** The environment variable that carries dev's run id to the API's dev process (through turbo: dev passes all env). */
export const DEV_RUN = 'SWOLE_DEV_RUN';

/**
 * Writes a state or report file whole. One writer per file at a time; a reader that catches one
 * half-written reads nothing that turn and reads again on the next. Synchronous, so a process's `exit`
 * handler can use it.
 */
export function writeState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state));
}

/** The JSON in `path`, or null (none yet, or mid-write). */
export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** The state in `path` if this run wrote it, else null (none yet, a previous run's, or mid-write). */
export function readState(path, run) {
  const s = readJson(path);
  return s && s.run === run ? s : null;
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

const how = (s) => (s.signal ? `signal ${s.signal}` : `exit code ${s.code}`);

/**
 * Waits until `url` answers 2xx, for as long as the API has not ended: no fixed time, since a cold
 * start under load (tsx compiling the API and @swole/shared while Gradle and Metro build) takes as long
 * as it takes, and a file saved meanwhile only restarts the server. A server `gone` is not an end
 * either (a restart looks the same until the next one reports): the dev process says so in the API's
 * output, where turbo shows it (dev's own terminal belongs to turbo's UI while it waits). Resolves `{ ready: true, afterMs }`,
 * or `{ ready: false, why }` the moment the API's dev process says the API ended (its server by itself,
 * or tsx watch), the dev process is gone without a word (killed by force: it is never replaced, so no
 * wait), or `stopped()` (dev is shutting down, turbo exited). Each turn's /health failure is kept as
 * `last` for the message.
 */
export async function waitForApi(url, { run, state = API_STATE, intervalMs = 500, fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false, read = readState, isAlive = alive }) {
  const start = now();
  let last = 'no answer yet';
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
    const api = read(state, run);
    if (api?.phase === 'ended') {
      return { ready: false, why: api.process === 'server' ? `the API server ended (${how(api)}) before answering (last: ${last})` : `the API's dev process (tsx watch) ended (${how(api)}) (last: ${last})` };
    }
    if (api && !isAlive(api.pid)) return { ready: false, why: `the API's dev process (scripts/dev/api.mjs, pid ${api.pid}) is gone without a word (last: ${last})` };
    await sleep(intervalMs);
  }
}

/** The last `lines` lines of a log file, or a note that there is none. */
export function logTail(path, lines = 40) {
  if (!existsSync(path)) return `(no log at ${path}: the API's dev process never started)`;
  return readFileSync(path, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}
