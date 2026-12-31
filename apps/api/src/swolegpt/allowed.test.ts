// Who may bring a SwoleGPT account over: what the setting may say, and what stops the server (ADR 0117).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Fastify from 'fastify';
import { SWOLEGPT_CLOSED } from '@swole/shared';
import type { SwoleGptImport } from './import.js';
import { swoleGptRoutes } from './routes.js';
import { allowedFrom, isAllowed, isAnyoneAllowed, requireSwoleGpt } from './allowed.js';

const [A, B] = ['3f2b8c1e-5d6a-4b7c-8e9f-0a1b2c3d4e5f', '7a1b2c3d-4e5f-4a6b-9c8d-1e2f3a4b5c6d'] as const;
const OLD = 'https://old.example';

test('nothing is nobody, * is everyone, ids are those alone', () => {
  for (const nobody of ['', '  ']) assert.deepEqual([isAnyoneAllowed(allowedFrom(nobody)), isAllowed(allowedFrom(nobody), A)], [false, false]);
  assert.deepEqual([isAnyoneAllowed(allowedFrom('*')), isAllowed(allowedFrom('*'), A)], [true, true]);
  const both = allowedFrom(` ${A.toUpperCase()}, ${B}\n`);
  assert.deepEqual([isAllowed(both, A), isAllowed(both, B), isAllowed(allowedFrom(A), B)], [true, true, false]);
});

test('anything else is refused, without repeating what is on the list', () => {
  for (const [text, place] of [['someone@example.com', 1], [`${A},`, 2], [`${A},,${B}`, 2], [`${A},*`, 2], [`${A} ${B}`, 1], ['all', 1], [`${A},${B.slice(1)}`, 2], ['"*"', 1]] as const)
    assert.throws(() => allowedFrom(text), (e: Error) => e.message.includes(`entry ${place} of`) && ![A, B, B.slice(1), 'someone'].some((x) => e.message.includes(x)), text);
});

test('the address goes with the list', () => {
  for (const [text, address] of [['', ''], ['', OLD], ['*', OLD], [A, 'http://127.0.0.1:4100']] as const) requireSwoleGpt(text, address);
  assert.throws(() => requireSwoleGpt(A, ''), /SWOLEGPT_URL is not set/);
  for (const address of ['old.example', 'http://old.example', `${OLD}/v1`]) assert.throws(() => requireSwoleGpt('', address), /SWOLEGPT_URL must be/, address);
});

test('the server doesn’t start with a list it can’t read, and says why', () => {
  const env = { ...process.env, PORT: '3999', PUBLIC_URL: 'http://localhost:3999', DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_PUBLISHABLE_KEY: 'x', SUPABASE_SECRET_KEY: 'x', RELEASE_URL: 'http://127.0.0.1:1/latest.json', SWOLEGPT_URL: OLD, SWOLEGPT_ALLOWED: 'someone@example.com' };
  const r = spawnSync(process.execPath, ['--conditions=@swole/source', '--import', 'tsx', new URL('../server.ts', import.meta.url).pathname], { env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SWOLEGPT_ALLOWED: entry 1 of 1 is not an account id/);
  assert.doesNotMatch(r.stderr + r.stdout, /someone@/);
});

test('it ships closed, and the pipeline never sets who may', () => {
  const render = readFileSync(new URL('../../../../render.yaml', import.meta.url), 'utf8');
  assert.doesNotMatch(render, /key: SWOLEGPT_/);
});

test('an undo that ends while they ask leaves them outside, not at the start', async () => {
  const imports = { undoable: async () => true, view: async () => ({ state: 'start', needs: null, timeZone: null, zones: [] }) } as unknown as SwoleGptImport;
  for (const [allowed, status] of [[new Set<string>(), 403], ['everyone', 200]] as const) {
    const app = Fastify();
    app.addHook('onRequest', async (req) => void Object.assign(req, { auth: { claims: { sub: A } } }));
    await app.register(swoleGptRoutes(imports, allowed));
    const res = await app.inject({ method: 'GET', url: '/v1/swolegpt' });
    assert.deepEqual([res.statusCode, res.json().code], [status, status === 403 ? SWOLEGPT_CLOSED : undefined]);
    await app.close();
  }
});
