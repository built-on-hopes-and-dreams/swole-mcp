// Supabase Auth's OAuth answers as its server writes them (Go `omitempty`: an empty string is left out
// of the JSON), read by the real gateway over a stand-in fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNNAMED_AGENT } from '@swole/shared';
import { GatewayError, supabaseOAuthGateway } from './gateway.js';

const answering = (body: unknown) => supabaseOAuthGateway('http://auth.test', 'key', async () => new Response(JSON.stringify(body), { status: 200 }));
const refused = (e: unknown) => e instanceof GatewayError && e.status === 502;
const pending = { authorization_id: 'a1', redirect_uri: 'http://localhost/cb', client: { id: 'c1' }, user: { id: 'u1' } };

test('an agent registered without a name, website, logo or scope can sign in: absent means empty', async () => {
  assert.deepEqual(await answering(pending).authorization('t', 'a1'), {
    pending: true, id: 'a1', client: { id: 'c1', name: UNNAMED_AGENT, uri: null, logoUri: null }, redirectUri: 'http://localhost/cb', scope: '', userId: 'u1',
  });
});

test('what the server does send is shown as sent', async () => {
  const a = await answering({ ...pending, scope: 'email', client: { id: 'c1', name: 'Claude', uri: 'https://claude.ai', logo_uri: 'https://claude.ai/logo.png' } }).authorization('t', 'a1');
  assert.ok(a.pending);
  assert.deepEqual([a.client, a.scope], [{ id: 'c1', name: 'Claude', uri: 'https://claude.ai', logoUri: 'https://claude.ai/logo.png' }, 'email']);
});

test('one agent without a website does not stop the list of connected agents', async () => {
  const at = '2026-12-23T10:00:00Z';
  const g = await answering([{ client: { id: 'c1', name: 'Cursor' }, scopes: ['email'], granted_at: at }, { client: { id: 'c2', name: 'Claude', uri: 'https://claude.ai' }, scopes: [], granted_at: at }]).grants('t');
  assert.deepEqual(g.map((x) => [x.client.name, x.client.uri]), [['Cursor', null], ['Claude', 'https://claude.ai']]);
});

test('an answer without its client id, redirect or grant fields, or with a field that is not text, is a 502', async () => {
  await assert.rejects(answering({ ...pending, client: {} }).authorization('t', 'a1'), refused);
  await assert.rejects(answering({ ...pending, redirect_uri: undefined }).authorization('t', 'a1'), refused);
  await assert.rejects(answering({ ...pending, scope: 4 }).authorization('t', 'a1'), refused);
  await assert.rejects(answering({ ...pending, client: { id: 'c1', uri: 4 } }).authorization('t', 'a1'), refused);
  await assert.rejects(answering([{ client: { id: 'c1' }, scopes: ['email'] }]).grants('t'), refused);
});
