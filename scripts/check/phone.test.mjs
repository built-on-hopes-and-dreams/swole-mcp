import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usable } from '../deploy/mobile.mjs';
import { deployApi, findService, renderApi } from '../deploy/phone.mjs';

/** Render, as far as the script uses it: every call is kept, `answer` gives each reply. */
function fakeRender(answer) {
  const calls = [];
  const render = async (method, path, body) => {
    calls.push([method, path, body]);
    return answer(method, path, body);
  };
  return { calls, render };
}
const service = { id: 'srv-1', name: 'swole-mcp-api', branch: 'main' };
const go = { branch: 'claude/phone-build', commit: 'abc', databaseUrl: 'postgresql://x', pollMs: 0, log: () => {} };

test('the API gets its database first, then the branch, then a deploy of the exact commit, and waits until it is live', async () => {
  const states = ['build_in_progress', 'update_in_progress', 'live'];
  const { calls, render } = fakeRender((m, p) => (m === 'POST' ? { id: 'dep-1' } : p.endsWith('/deploys/dep-1') ? { status: states.shift() } : null));
  await deployApi(render, service, go);
  assert.deepEqual(calls.slice(0, 3), [
    ['PUT', '/services/srv-1/env-vars/DATABASE_URL', { value: 'postgresql://x' }],
    ['PATCH', '/services/srv-1', { branch: 'claude/phone-build' }],
    ['POST', '/services/srv-1/deploys', { commitId: 'abc' }],
  ]);
  assert.equal(states.length, 0);
});

test('a deploy Render only queued (202, no body) is found by its commit; a failed one stops the run', async () => {
  const { calls, render } = fakeRender((m, p) => (p.includes('/deploys?') ? [{ deploy: { commit: { id: 'old' }, status: 'live' } }, { deploy: { commit: { id: 'abc' }, status: 'build_failed' } }] : null));
  await assert.rejects(deployApi(render, { ...service, branch: go.branch }, go), /build_failed/);
  assert.ok(!calls.some(([m]) => m === 'PATCH'), 'already on the branch');
});

test('the service must exist once and hold its secret key', async () => {
  const of = (services, vars) => fakeRender((_m, p) => (p.includes('env-vars') ? vars : services)).render;
  const key = [{ envVar: { key: 'SUPABASE_SECRET_KEY', value: 's' } }];
  assert.equal((await findService(of([{ service }, { service: { ...service, id: 'srv-2', name: 'swole-mcp-api-old' } }], key))).id, 'srv-1');
  await assert.rejects(findService(of([], key)), /0 services/);
  await assert.rejects(findService(of([{ service }], [])), /SUPABASE_SECRET_KEY/);
});

test('a refused key is told apart from other errors, and the key is never in the message', async () => {
  const render = renderApi('rnd_secret', async () => new Response('{"message":"unauthorized"}', { status: 401 }));
  await assert.rejects(render('GET', '/services'), (e) => e.status === 401 && !e.message.includes('rnd_secret'));
});

test('a build on its way or finished counts, a failed or cancelled one does not', () => {
  const b = (status) => ({ status });
  assert.deepEqual(usable(['ERRORED', 'canceled', 'PENDING_CANCEL', 'IN_QUEUE', 'FINISHED'].map(b)), [b('IN_QUEUE'), b('FINISHED')]);
});
