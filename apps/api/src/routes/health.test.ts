import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import type { Db } from '../db/client.js';

test('GET /health', async () => {
  const app = buildApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'ok');
  await app.close();
});

test('GET /health/database: 200 only when a query answers; many calls share one query; no DATABASE_URL is a 503, and /health still answers', async () => {
  let queries = 0;
  const up = buildApp({ db: () => (async () => (queries++, [{}])) as unknown as Db });
  const all = await Promise.all([1, 2, 3].map(() => up.inject({ method: 'GET', url: '/health/database' })));
  assert.deepEqual(all.map((r) => r.statusCode), [200, 200, 200]);
  assert.equal(queries, 1);
  await up.close();

  const down = buildApp({
    db: () => {
      throw new Error('DATABASE_URL is not set');
    },
  });
  const res = await down.inject({ method: 'GET', url: '/health/database' });
  assert.equal(res.statusCode, 503);
  assert.ok(!res.body.includes('DATABASE_URL'));
  assert.equal((await down.inject({ method: 'GET', url: '/health' })).statusCode, 200);
  await down.close();
});
