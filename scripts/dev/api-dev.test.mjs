// The API under turbo exactly as `npm run dev` starts it (smoke test 2, ADR 0059), with no terminal:
// stdin closed and output to a file, as the laptop session ran it. Real turbo, real api.mjs, real
// tsx watch and server: it comes up and dev's wait sees it; with its port taken, the server's exit is
// seen at once, with the API's own words in its log.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { API_LOG, DEV_RUN, healthUrl, waitForApi } from './health.mjs';
import { processStopper } from './processes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = mkdtempSync(join(tmpdir(), 'swole-api-dev-'));

const freePort = () =>
  new Promise((r) => {
    const s = createServer();
    s.listen({ port: 0, host: '127.0.0.1' }, () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });

/** turbo running the API's dev task, no terminal: stdin closed, stdout and stderr to a file. */
function turboApi(port, run) {
  const outFile = join(dir, `turbo-${run}.txt`);
  const out = openSync(outFile, 'w');
  const turbo = spawn(process.execPath, [join(root, 'node_modules/turbo/bin/turbo'), 'run', 'dev', '--ui=tui', '--filter=@swole/api'], {
    cwd: root,
    stdio: ['ignore', out, out],
    // As on a developer's machine: under GITHUB_ACTIONS turbo holds a task's lines back until it ends, and `dev` never ends.
    env: {
      ...process.env, GITHUB_ACTIONS: undefined, PORT: String(port), HOST: '127.0.0.1', [DEV_RUN]: run,
      // What the API refuses to start without (requireEnv); nothing here is reached.
      PUBLIC_URL: `http://127.0.0.1:${port}`, DATABASE_URL: 'postgres://swole_api:x@127.0.0.1:1/postgres', SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_PUBLISHABLE_KEY: 'x', SUPABASE_SECRET_KEY: 'x', RELEASE_URL: 'http://127.0.0.1:1/latest.json',
      TURBO_TELEMETRY_DISABLED: '1', TURBO_NO_UPDATE_NOTIFIER: '1' },
  });
  closeSync(out);
  let exited = false;
  const gone = new Promise((r) => turbo.on('exit', () => r((exited = true))));
  const stop = async () => {
    if (!exited) processStopper(turbo, { report: () => {} }).terminate();
    await gone;
  };
  return { output: () => readFileSync(outFile, 'utf8'), exited: () => exited, stop };
}

test('no terminal: turbo starts the API, its output comes through, and the wait sees it answer', { timeout: 120_000 }, async (t) => {
  const port = await freePort();
  const run = randomUUID();
  const api = turboApi(port, run);
  t.after(api.stop);
  const r = await waitForApi(healthUrl({ port, host: '127.0.0.1' }), { run, stopped: api.exited });
  assert.equal(r.ready, true, r.why);
  assert.match(api.output(), /Server listening at http:\/\/127\.0\.0\.1:/, "the server's own lines reach turbo's output");
  assert.match(readFileSync(API_LOG, 'utf8'), /Server listening/, 'and its log');
});

test("no terminal, the port taken: the server's exit ends the wait at once, and its log says why", { timeout: 120_000 }, async (t) => {
  const port = await freePort();
  const holder = createServer();
  await new Promise((r) => holder.listen({ port, host: '127.0.0.1' }, r));
  t.after(() => new Promise((r) => holder.close(r)));
  const run = randomUUID();
  const api = turboApi(port, run);
  t.after(api.stop);
  const r = await waitForApi(healthUrl({ port, host: '127.0.0.1' }), { run, stopped: api.exited, fetch: async () => ({ ok: false, status: 404 }) });
  assert.equal(r.ready, false);
  assert.match(r.why, /the API server ended \(exit code 1\) before answering/);
  assert.match(readFileSync(API_LOG, 'utf8'), /EADDRINUSE/);
});
