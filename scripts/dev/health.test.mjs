import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { apiAddress, healthUrl, logTail, portProblem, readState, waitForApi, writeState } from './health.mjs';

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
/** A fake clock and the API's state as its dev process (api-watcher.mjs, pid 10) writes it. */
function apiWorld() {
  let t = 0;
  const world = { state: { run: 'r1', pid: 10, phase: 'running' }, dead: new Set() };
  return Object.assign(world, {
    now: () => t,
    opts: { run: 'r1', state: 'state', now: () => t, sleep: async (ms) => void (t += ms), read: (path, run) => (path === 'state' && world.state?.run === run ? world.state : null), isAlive: (pid) => !world.dead.has(pid) },
  });
}

test('the API wait has no fixed time: a cold start that takes two minutes (smoke test 2: 25 s alone, more beside a Gradle build) is waited for while the API has not ended', async () => {
  const w = apiWorld();
  const upAt = 120_000;
  const fetch = async () => (w.now() >= upAt ? { ok: true, status: 200 } : refused());
  assert.deepEqual(await waitForApi('http://x/health', { ...w.opts, fetch }), { ready: true, afterMs: upAt });
});

test('the API wait ends the moment the dev process says the server ended by itself (a crash, a taken port), with its exit code and the last answer', async () => {
  const w = apiWorld();
  const fetch = async () => {
    if (w.now() >= 3_000) w.state = { run: 'r1', pid: 10, phase: 'ended', process: 'server', server: 11, code: 1, signal: null };
    return refused();
  };
  const r = await waitForApi('http://x/health', { ...w.opts, fetch });
  assert.equal(r.ready, false);
  assert.match(r.why, /the API server ended \(exit code 1\) before answering \(last: ECONNREFUSED\)/);
  assert.equal(w.now(), 3_000, 'at once, not after a timeout');
});

test('the API wait ends at once when tsx watch ends, and when the dev process is gone without a word (it is never replaced: no grace)', async () => {
  let w = apiWorld();
  w.state = { run: 'r1', pid: 10, phase: 'ended', process: 'tsx watch', code: 2, signal: null };
  assert.match((await waitForApi('http://x/health', { ...w.opts, fetch: refused })).why, /tsx watch\) ended \(exit code 2\)/);
  assert.equal(w.now(), 0);

  w = apiWorld();
  w.dead.add(10);
  const r = await waitForApi('http://x/health', { ...w.opts, fetch: refused });
  assert.match(r.why, /the API's dev process \(scripts\/dev\/api\.mjs, pid 10\) is gone without a word/);
  assert.equal(w.now(), 0, 'at once');
});

test("the API wait reads only this run's state: a previous run's ended API is not this run's failure, and dev's stop ends the wait", async () => {
  const w = apiWorld();
  w.state = { run: 'old', pid: 98, phase: 'ended', process: 'server', server: 99, code: 1, signal: null };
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
