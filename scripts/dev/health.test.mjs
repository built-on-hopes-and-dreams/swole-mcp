import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { apiAddress, healthUrl, logTail, portProblem, waitForHealth } from './health.mjs';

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

test('the health wait: answers once /health does, gives the last failure when it never does, and ends when told', async () => {
  let t = 0;
  const clock = { now: () => t, sleep: async (ms) => void (t += ms) };
  let calls = 0;
  const upOnThird = async () => (++calls < 3 ? Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })) : { ok: true, status: 200 });
  assert.equal(await waitForHealth('http://x/health', { timeoutMs: 10_000, fetch: upOnThird, ...clock }), null);
  t = 0;
  assert.equal(await waitForHealth('http://x/health', { timeoutMs: 2_000, fetch: async () => ({ ok: false, status: 503 }), ...clock }), 'it answered HTTP 503');
  t = 0;
  assert.equal(await waitForHealth('http://x/health', { timeoutMs: 2_000, fetch: () => Promise.reject(Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } })), ...clock }), 'ECONNREFUSED');
  t = 0;
  const silent = () => Promise.reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError', code: 23 }));
  assert.equal(await waitForHealth('http://x/health', { timeoutMs: 2_000, fetch: silent, ...clock }), 'a connection was accepted but /health never answered');
  t = 0;
  let n = 0;
  assert.equal(await waitForHealth('http://x/health', { timeoutMs: 60_000, fetch: async () => ({ ok: false, status: 500 }), stopped: () => ++n > 2, ...clock }), 'it answered HTTP 500');
  assert.ok(t < 60_000, 'ended when told, not at the timeout');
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
