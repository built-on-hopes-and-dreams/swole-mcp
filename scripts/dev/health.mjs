// `npm run dev`'s check that the API is up (scripts/dev/dev.mjs): its port is free before anything
// starts, and it answers GET /health soon after; otherwise dev stops and says why.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/api');
/** Where the API's dev process (scripts/dev/api.mjs) keeps its output. */
export const API_LOG = join(API_DIR, '.turbo', 'dev.log');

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

/**
 * Polls `url` until it answers 2xx, up to `timeoutMs`; resolves null then, else the reason (the last
 * failure). `stopped()` ends the wait early (dev is shutting down).
 */
export async function waitForHealth(url, { timeoutMs, intervalMs = 500, fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false }) {
  const until = now() + timeoutMs;
  let last = 'no answer yet';
  while (now() < until && !stopped()) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, Math.min(2_000, until - now()))) });
      if (res.ok) return null;
      last = `it answered HTTP ${res.status}`;
    } catch (e) {
      // A connection refused names its code; one accepted but never answered ends at the timeout.
      last = e?.name === 'TimeoutError' ? 'a connection was accepted but /health never answered' : (e?.cause?.code ?? e?.message ?? String(e));
    }
    await sleep(intervalMs);
  }
  return last;
}

/** The last `lines` lines of a log file, or a note that there is none. */
export function logTail(path, lines = 40) {
  if (!existsSync(path)) return `(no log at ${path}: the API's dev process never started)`;
  return readFileSync(path, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}
