import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GONE_GRACE_MS, apiAddress, healthUrl, logTail, portProblem, readState, waitForApi, writeState } from './health.mjs';

const dir = mkdtempSync(join(tmpdir(), 'swole-dev-'));

test("the API's address: the shell's PORT wins over apps/api/.env, as node's --env-file; 3000 on every interface otherwise", () => {
  const file = join(dir, '.env');
  writeFileSync(file, 'PORT=3100\nDATABASE_URL=postgres://x\n');
  assert.deepEqual(apiAddress(file, {}), { port: 3100, host: '0.0.0.0' });
  assert.deepEqual(apiAddress(file, { PORT: '3200' }), { port: 3200, host: '0.0.0.0' });
  assert.deepEqual(apiAddress(join(dir, 'none'), {}), { port: 3000, host: '0.0.0.0' });
  assert.throws(() => apiAddress(join(dir, 'none'), { PORT: 'abc' }), /not a port number/);
});

test('a port another process holds is named before anything starts', async () => {
  const held = createServer();
  await new Promise((r) => held.listen({ port: 0, host: '127.0.0.1' }, r));
  const { port } = held.address();
  assert.match(await portProblem({ port, host: '127.0.0.1' }), /already in use/);
  await new Promise((r) => held.close(r));
  assert.equal(await portProblem({ port, host: '127.0.0.1' }), null);
});

const refused = () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
/** A fake clock and the API's two processes as dev reads them. */
function apiWorld() {
  let t = 0;
  const states = { watcher: { run: 'r1', pid: 10, phase: 'running' }, server: { run: 'r1', pid: 11, phase: 'running' } };
  const dead = new Set();
  return {
    states,
    dead,
    now: () => t,
    opts: { run: 'r1', states: { watcher: 'watcher', server: 'server' }, now: () => t, sleep: async (ms) => void (t += ms), read: (path, run) => (states[path]?.run === run ? states[path] : null), isAlive: (pid) => !dead.has(pid) },
  };
}

test('the API wait has no fixed time: a cold start that takes two minutes (smoke test 2: 25 s alone, more beside a Gradle build) is waited for while its processes live', async () => {
  const w = apiWorld();
  const upAt = 120_000;
  const fetch = async () => (w.now() >= upAt ? { ok: true, status: 200 } : refused());
  assert.deepEqual(await waitForApi('http://x/health', { ...w.opts, fetch }), { ready: true, afterMs: upAt });
});

test('the API wait ends the moment the server exits (a crash, a taken port), with its exit code and the last answer', async () => {
  const w = apiWorld();
  const fetch = async () => {
    if (w.now() >= 3_000) w.states.server = { run: 'r1', pid: 11, phase: 'exited', code: 1 };
    return refused();
  };
  const r = await waitForApi('http://x/health', { ...w.opts, fetch });
  assert.equal(r.ready, false);
  assert.match(r.why, /the API server ended \(exit code 1\) before answering \(last: ECONNREFUSED\)/);
  assert.ok(w.now() < 5_000, 'at once, not after a timeout');
});

test('the API wait ends when tsx watch ends, or when either process is gone without a word past the grace (tsx swaps servers on a save)', async () => {
  let w = apiWorld();
  w.states.watcher = { run: 'r1', pid: 10, phase: 'exited', code: 2 };
  assert.match((await waitForApi('http://x/health', { ...w.opts, fetch: refused })).why, /tsx watch\) ended \(exit code 2\)/);

  w = apiWorld();
  w.dead.add(11);
  const r = await waitForApi('http://x/health', { ...w.opts, fetch: refused });
  assert.match(r.why, /the API server \(pid 11\) is gone without exiting normally/);
  assert.ok(w.now() >= GONE_GRACE_MS, 'a replaced server gets the grace');

  // A server replaced within the grace: the new one answers.
  w = apiWorld();
  w.dead.add(11);
  const fetch = async () => {
    if (w.now() >= 2_000) w.states.server = { run: 'r1', pid: 12, phase: 'running' };
    return w.now() >= 4_000 ? { ok: true, status: 200 } : refused();
  };
  assert.equal((await waitForApi('http://x/health', { ...w.opts, fetch })).ready, true);
});

test("the API wait reads only this run's state: a previous run's exited server is not this run's failure, and dev's stop ends the wait", async () => {
  const w = apiWorld();
  w.states.server = { run: 'old', pid: 99, phase: 'exited', code: 1 };
  w.states.watcher = { run: 'old', pid: 98, phase: 'exited', code: 1 };
  let n = 0;
  const r = await waitForApi('http://x/health', { ...w.opts, fetch: async () => ({ ok: false, status: 503 }), stopped: () => ++n > 4 });
  assert.deepEqual(r, { ready: false, why: 'stopped while waiting (last: it answered HTTP 503)' });
});

test('a state file is read whole or not at all', () => {
  const file = join(dir, 'state.json');
  writeState(file, { run: 'r', pid: 1, phase: 'running' });
  assert.deepEqual(readState(file, 'r'), { run: 'r', pid: 1, phase: 'running' });
  assert.equal(readState(file, 'other'), null);
  writeFileSync(file, '{"run":"r","pi');
  assert.equal(readState(file, 'r'), null, 'mid-write: nothing this turn');
});

test("the log's tail, or a note that the API's process never wrote one", () => {
  const file = join(dir, 'dev.log');
  writeFileSync(file, Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n') + '\n');
  assert.equal(logTail(file, 2), 'line 48\nline 49');
  assert.match(logTail(join(dir, 'none.log')), /never started/);
});

test('the health check asks where the API listens: its own host, or the loopback when it listens on every interface', () => {
  assert.equal(healthUrl({ port: 3000, host: '0.0.0.0' }), 'http://127.0.0.1:3000/health');
  assert.equal(healthUrl({ port: 3000, host: '::' }), 'http://[::1]:3000/health');
  assert.equal(healthUrl({ port: 3000, host: '192.168.1.20' }), 'http://192.168.1.20:3000/health');
  assert.equal(healthUrl({ port: 3001, host: '::1' }), 'http://[::1]:3001/health');
  assert.equal(healthUrl({ port: 3000, host: 'localhost' }), 'http://localhost:3000/health');
});
