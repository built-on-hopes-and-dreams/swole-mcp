// Whether the calling app and this server can work together (ADR 0085).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_PROTOCOL } from '@swole/shared';
import { buildApp } from '../app.js';

test('an older app gets 426, a newer one 503, the same one and a caller that names none go on; deleting an account asks nothing', async () => {
  const app = buildApp({ verifyToken: async () => ({ sub: '00000000-0000-4000-8000-0000000000a1' }) as never });
  const ask = (url: string, protocol?: string, method: 'GET' | 'POST' = 'GET') =>
    app.inject({ method, url, headers: { authorization: 'Bearer t', ...(protocol === undefined ? {} : { 'swole-protocol': protocol }) }, ...(method === 'POST' ? { payload: {} } : {}) });
  // A pull without its client id is a 400 once it is let through.
  for (const [said, status, code] of [[String(SYNC_PROTOCOL - 1), 426, 'upgrade_required'], ['x', 426, 'upgrade_required'], [String(SYNC_PROTOCOL + 1), 503, 'server_behind'], [String(SYNC_PROTOCOL), 400, 'invalid'], [undefined, 400, 'invalid']] as const) {
    const res = await ask('/v1/sync/pull', said);
    assert.equal(res.statusCode, status, `${said}: ${res.body}`);
    assert.equal(res.json().code, code);
  }
  assert.equal((await ask('/v1/commands/get_profile', String(SYNC_PROTOCOL - 1), 'POST')).statusCode, 426, 'commands too');
  assert.notEqual((await ask('/v1/account/delete', String(SYNC_PROTOCOL - 1), 'POST')).statusCode, 426);
  await app.close();
});

test('a build from before the header says its protocol in the body', async () => {
  const app = buildApp({ verifyToken: async () => ({ sub: '00000000-0000-4000-8000-0000000000a1' }) as never });
  const res = await app.inject({ method: 'POST', url: '/v1/sync/push', headers: { authorization: 'Bearer t' }, payload: { protocol: SYNC_PROTOCOL - 1 } });
  assert.equal(res.statusCode, 426);
  await app.close();
});
