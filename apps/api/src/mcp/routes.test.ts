// The agent-facing HTTP surface end to end, on a throwaway Postgres with the baseline: the MCP
// endpoint (sign-in challenge, metadata, tools per permission, calls, errors), the command routes,
// the consent approve call, and the app's Connected agents routes. Tokens are signed locally and
// checked by the same verifier the API uses. Skips without Postgres binaries (db/pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type CryptoKey } from 'jose';
import { agentsResponseSchema, commandByName, type AgentScope } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import { pgAccessStore, type AccessStore } from '../agents/store.js';
import { connect, type Db } from '../db/client.js';
import { PG_BIN, startPg, type Pg } from '../db/pg-harness.js';
import { signUp } from '../db/sql-fixtures.js';
import { GatewayError, type Authorization, type Grant, type OAuthGateway } from '../oauth/gateway.js';

const SUPABASE_URL = 'https://example.supabase.co';
const PUBLIC_URL = 'https://api.example.com';
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const BENCH = 'cat-bench-press-powerlifting';
const MCP_HEADERS = { accept: 'application/json, text/event-stream', 'content-type': 'application/json' };

/** A fake of Supabase's OAuth endpoints that records what it was asked. */
function fakeGateway() {
  const calls: string[] = [];
  const pending = new Map<string, Authorization>();
  const grants: Grant[] = [];
  const gateway: OAuthGateway = {
    async authorization(_t, id) {
      calls.push(`authorization ${id}`);
      const a = pending.get(id);
      if (!a) throw new GatewayError(404, 'no such authorization');
      return a;
    },
    async decide(_t, id, action) {
      calls.push(`decide ${id} ${action}`);
      if (id.startsWith('fails-')) throw new GatewayError(502, 'Supabase is down');
      return { redirectUrl: `https://claude.ai/callback?code=${action}-${id}` };
    },
    async grants() {
      calls.push('grants');
      return grants;
    },
    async revoke(_t, clientId) {
      calls.push(`revoke ${clientId}`);
      const i = grants.findIndex((g) => g.client.id === clientId);
      if (i < 0) throw new GatewayError(404, 'no grant');
      grants.splice(i, 1);
    },
  };
  return { gateway, calls, pending, grants };
}

describe('agent HTTP surface', { skip: PG_BIN ? false : 'no Postgres binaries' }, () => {
  let pg: Pg;
  let db: Db;
  let store: AccessStore;
  let key: CryptoKey;
  let jwks: ReturnType<typeof createLocalJWKSet>;
  const gw = fakeGateway();
  let app: ReturnType<typeof buildApp>;
  let accessCalls = 0;

  const sign = (sub: string, clientId?: string) =>
    new SignJWT({ role: 'authenticated', ...(clientId ? { client_id: clientId } : {}) })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setSubject(sub)
      .setIssuer(`${SUPABASE_URL}/auth/v1`)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

  /** One JSON-RPC call to /mcp; answers the parsed JSON-RPC message (JSON or one SSE event). */
  const rpc = async (token: string, method: string, params: object = {}, id = 1) => {
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...MCP_HEADERS, authorization: `Bearer ${token}` }, payload: { jsonrpc: '2.0', id, method, params } });
    const type = String(res.headers['content-type'] ?? '');
    let body: unknown = null;
    if (type.includes('text/event-stream')) {
      const data = res.body.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
      body = data.length ? JSON.parse(data.at(-1)!) : null;
    } else if (res.body) body = JSON.parse(res.body);
    return { status: res.statusCode, headers: res.headers, body: body as { result?: any; error?: any } };
  };
  /** Writes require an idempotency key; calls that aren't about retries get a fresh one. */
  const tool = async (token: string, name: string, args: object) =>
    (await rpc(token, 'tools/call', { name, arguments: 'idempotencyKey' in commandByName(name)!.input.shape && !('idempotencyKey' in args) ? { ...args, idempotencyKey: randomUUID() } : args })).body.result;
  const grant = async (user: string, clientId: string, scopes: AgentScope[]) => {
    await store.setAccess(user, { clientId, clientName: clientId === 'claude' ? 'Claude' : clientId, scopes });
    gw.grants.push({ client: { id: clientId, name: clientId === 'claude' ? 'Claude' : clientId, uri: null, logoUri: null }, scopes: [], grantedAt: '2026-12-14T10:00:00.000Z' });
  };

  before(async () => {
    pg = await startPg();
    pg.sql(signUp(A, B));
    db = connect('', { path: `${pg.host}/.s.PGSQL.5432` });
    const base = pgAccessStore(() => db);
    store = { ...base, access: (u, c) => (accessCalls++, base.access(u, c)) };
    const pair = await generateKeyPair('ES256');
    key = pair.privateKey;
    jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'ES256' }] });
    app = buildApp({
      verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks),
      db: () => db,
      access: store,
      oauth: gw.gateway,
      publicUrl: PUBLIC_URL,
      supabaseUrl: SUPABASE_URL,
      publishableKey: 'sb_publishable_test',
    });
    await app.ready();
  });
  after(async () => {
    await app?.close();
    await db?.end();
    await pg?.stop();
  });

  test('without a token: the challenge points MCP clients at the sign-in metadata', async () => {
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: MCP_HEADERS, payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} } });
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers['www-authenticate'], `Bearer resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"`);
    const bad = await app.inject({ method: 'POST', url: '/mcp', headers: { ...MCP_HEADERS, authorization: 'Bearer nonsense' }, payload: {} });
    assert.equal(bad.statusCode, 401);
    assert.match(String(bad.headers['www-authenticate']), /error="invalid_token"/);

    for (const url of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const meta = await app.inject({ method: 'GET', url });
      assert.equal(meta.statusCode, 200);
      assert.deepEqual(meta.json(), {
        resource: `${PUBLIC_URL}/mcp`,
        authorization_servers: [`${SUPABASE_URL}/auth/v1`],
        bearer_methods_supported: ['header'],
        resource_name: 'Swole',
      });
    }
  });

  test("the app's own session can't use /mcp, and an agent with no permissions on record is asked to sign in again", async () => {
    const own = await rpc(await sign(A), 'initialize');
    assert.equal(own.status, 403);
    const stranger = await rpc(await sign(A, 'never-approved'), 'initialize');
    assert.equal(stranger.status, 401);
    assert.match(String(stranger.headers['www-authenticate']), /error="invalid_token"/);
  });

  test('initialize, then tools/list shows only the tools this agent was given', async () => {
    await grant(A, 'claude', ['read', 'write:workouts']);
    const token = await sign(A, 'claude');
    const init = await rpc(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.status, 200, JSON.stringify(init.body));
    assert.equal(init.body.result.serverInfo.name, 'swole');
    assert.match(init.body.result.instructions, /SI/);

    const list = await rpc(token, 'tools/list', {}, 2);
    const names: string[] = list.body.result.tools.map((t: { name: string }) => t.name);
    assert.ok(names.includes('get_profile') && names.includes('find_exercises') && names.includes('log_workout'), names.join());
    assert.ok(!names.includes('create_template') && !names.includes('create_routine') && !names.includes('create_exercise'), names.join());
    assert.ok(names.includes('undo_change'), 'any write permission lists undo; the runner checks each document it puts back');
    const log = list.body.result.tools.find((t: { name: string }) => t.name === 'log_workout');
    assert.equal(log.inputSchema.type, 'object');
    assert.ok(log.inputSchema.properties.exercises, 'input schema is JSON Schema from zod');
    assert.ok(log.outputSchema?.properties, 'output schema is listed too');
    assert.equal(log.annotations.readOnlyHint, false);
  });

  test('tools/call: a write lands and is logged as the agent; a bad input comes back as a tool error, not written', async () => {
    const token = await sign(A, 'claude');
    const ok = await tool(token, 'log_workout', {
      name: 'Push day',
      startedAt: '2026-12-10T10:00:00Z',
      endedAt: '2026-12-10T11:00:00Z',
      exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 60, reps: 5 } }] }],
    });
    assert.ok(!ok.isError, JSON.stringify(ok));
    assert.equal(ok.structuredContent.workout.name, 'Push day');
    assert.deepEqual(JSON.parse(ok.content[0].text), ok.structuredContent);

    const bad = await tool(token, 'log_workout', { name: 'X', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T09:00:00Z', exercises: [] });
    assert.equal(bad.isError, true);
    const err = JSON.parse(bad.content[0].text);
    assert.equal(err.error, 'invalid', bad.content[0].text);
    assert.ok(err.detail?.issues?.length || err.detail?.path, 'says where the input is wrong');

    const changes = await tool(token, 'list_changes', {});
    assert.ok(!changes.isError, JSON.stringify(changes));
    assert.equal(changes.structuredContent.changes.length, 1);
    assert.equal(changes.structuredContent.changes[0].agent, 'Claude');
    assert.equal(changes.structuredContent.changes[0].command, 'log_workout');
  });

  test("a tool the agent wasn't given can't be called, and permissions changed in the app count on the next call", async () => {
    const token = await sign(A, 'claude');
    const denied = await rpc(token, 'tools/call', { name: 'create_template', arguments: { name: 'Push', exercises: [] } });
    assert.ok(denied.body.error || denied.body.result?.isError, JSON.stringify(denied.body));

    const app_ = await sign(A);
    const patch = await app.inject({ method: 'PATCH', url: '/v1/agents/claude', headers: { authorization: `Bearer ${app_}` }, payload: { scopes: ['write:templates'] } });
    assert.equal(patch.statusCode, 204);
    const names: string[] = (await rpc(token, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name);
    assert.ok(names.includes('create_template') && !names.includes('log_workout'), names.join());
  });

  test('one user never sees another: the same agent signed in for B gets nothing of A', async () => {
    await grant(B, 'claude', ['read']);
    const tokenB = await sign(B, 'claude');
    const list = await tool(tokenB, 'list_workouts', {});
    assert.ok(!list.isError, JSON.stringify(list));
    assert.equal(list.structuredContent.workouts.length, 0);
    const namesB: string[] = (await rpc(tokenB, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name);
    assert.ok(!namesB.includes('undo_change') && !namesB.includes('log_workout'), 'read only lists no writes');
    const changes = await tool(tokenB, 'list_changes', {});
    assert.equal(changes.structuredContent.changes.length, 0);
  });

  test("command routes: agents call theirs and retries replay; the app reads here and writes through sync", async () => {
    const agentA = await sign(A, 'claude'); // write:templates since the last test
    const body = { name: 'Leg day', exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 40, reps: 8 } }] }], idempotencyKey: 'key-leg-day-1' };
    const first = await app.inject({ method: 'POST', url: '/v1/commands/create_template', headers: { authorization: `Bearer ${agentA}` }, payload: body });
    assert.equal(first.statusCode, 200, first.body);
    const again = await app.inject({ method: 'POST', url: '/v1/commands/create_template', headers: { authorization: `Bearer ${agentA}` }, payload: body });
    assert.equal(again.statusCode, 200);
    assert.equal(again.headers['idempotent-replayed'], 'true');
    assert.equal(again.json().template.id, first.json().template.id);

    const own = await sign(A);
    assert.equal((await app.inject({ method: 'POST', url: '/v1/commands/nope', headers: { authorization: `Bearer ${own}` }, payload: {} })).statusCode, 404);
    assert.equal((await app.inject({ method: 'POST', url: '/v1/commands/create_template', payload: body })).statusCode, 401);
    const read = await app.inject({ method: 'POST', url: '/v1/commands/get_profile', headers: { authorization: `Bearer ${own}` }, payload: {} });
    assert.equal(read.statusCode, 200, read.body);
    const appWrite = await app.inject({ method: 'POST', url: '/v1/commands/create_template', headers: { authorization: `Bearer ${own}` }, payload: body });
    assert.equal(appWrite.statusCode, 403, 'the app writes through /v1/sync/push');
    const bad = await app.inject({ method: 'POST', url: '/v1/commands/create_template', headers: { authorization: `Bearer ${agentA}` }, payload: { ...body, idempotencyKey: undefined } });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.json().error, 'invalid');

    const agentTokenB = await sign(B, 'claude'); // read only
    const forbidden = await app.inject({ method: 'POST', url: '/v1/commands/create_template', headers: { authorization: `Bearer ${agentTokenB}` }, payload: { ...body, idempotencyKey: 'key-b-1' } });
    assert.equal(forbidden.statusCode, 403);
    const gone = await app.inject({ method: 'POST', url: '/v1/commands/get_profile', headers: { authorization: `Bearer ${await sign(B, 'other')}` }, payload: {} });
    assert.equal(gone.statusCode, 401);
    assert.equal(gone.json().code, 'agent_disconnected');
  });

  test("agents' tokens can't reach the app's own routes", async () => {
    const token = await sign(A, 'claude');
    for (const url of ['/me', '/v1/sync/pull?clientId=00000000-0000-4000-8000-0000000000c1&cursor=0', '/v1/agents']) {
      const res = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      assert.equal(res.statusCode, 403, url);
      assert.equal(res.json().code, 'agent_token');
    }
  });

  test('consent: permissions are stored before Supabase is told yes; another account or a used request is handled', async () => {
    gw.pending.set('auth-1', { pending: true, id: 'auth-1', client: { id: 'cursor', name: 'Cursor', uri: null, logoUri: null }, redirectUri: 'x', scope: '', userId: A });
    gw.pending.set('auth-2', { pending: true, id: 'auth-2', client: { id: 'cursor', name: 'Cursor', uri: null, logoUri: null }, redirectUri: 'x', scope: '', userId: B });
    gw.pending.set('auth-3', { pending: false, redirectUrl: 'https://claude.ai/callback?code=already' });
    const own = await sign(A);
    const approve = (payload: object, token = own) => app.inject({ method: 'POST', url: '/oauth/approve', headers: { authorization: `Bearer ${token}` }, payload });

    gw.calls.length = 0;
    const res = await approve({ authorizationId: 'auth-1', action: 'approve', scopes: ['write:routines'] });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().redirectUrl, 'https://claude.ai/callback?code=approve-auth-1');
    assert.deepEqual((await store.access(A, 'cursor'))?.scopes, ['read', 'write:routines']);
    assert.deepEqual(gw.calls, ['authorization auth-1', 'decide auth-1 approve']);

    assert.equal((await approve({ authorizationId: 'auth-2', action: 'approve' })).statusCode, 403);
    assert.equal(await store.access(A, 'cursor').then((a) => a?.scopes.length), 2, 'unchanged by the refused call');
    assert.equal((await approve({ authorizationId: 'auth-3', action: 'approve' })).json().redirectUrl, 'https://claude.ai/callback?code=already');
    assert.equal((await approve({ authorizationId: 'missing', action: 'approve' })).statusCode, 404);
    assert.equal((await approve({ authorizationId: 'auth-1', action: 'approve', scopes: ['admin'] })).statusCode, 400);
    assert.equal((await approve({ authorizationId: 'auth-1', action: 'approve' }, await sign(A, 'claude'))).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: '/oauth/approve', payload: {} })).statusCode, 401);

    gw.calls.length = 0;
    gw.pending.set('auth-4', { pending: true, id: 'auth-4', client: { id: 'denied-app', name: 'D', uri: null, logoUri: null }, redirectUri: 'x', scope: '', userId: A });
    assert.equal((await approve({ authorizationId: 'auth-4', action: 'deny' })).statusCode, 200);
    assert.equal(await store.access(A, 'denied-app'), null, 'a denied agent gets no permissions');

    // Supabase fails to record the approval: the permissions saved first are put back.
    gw.pending.set('fails-new', { pending: true, id: 'fails-new', client: { id: 'flaky', name: 'F', uri: null, logoUri: null }, redirectUri: 'x', scope: '', userId: A });
    assert.equal((await approve({ authorizationId: 'fails-new', action: 'approve', scopes: ['write:workouts'] })).statusCode, 502);
    assert.equal(await store.access(A, 'flaky'), null, 'a new agent is left with no permissions');
    gw.pending.set('fails-old', { pending: true, id: 'fails-old', client: { id: 'cursor', name: 'Cursor', uri: null, logoUri: null }, redirectUri: 'x', scope: '', userId: A });
    assert.equal((await approve({ authorizationId: 'fails-old', action: 'approve', scopes: [] })).statusCode, 502);
    assert.deepEqual((await store.access(A, 'cursor'))?.scopes, ['read', 'write:routines'], 'an agent already approved keeps what it had');
  });

  test('the consent page is served with a strict policy, and a sign-in that fell back to the root is handed on', async () => {
    const page = await app.inject({ method: 'GET', url: '/oauth/consent?authorization_id=auth-1' });
    assert.equal(page.statusCode, 200);
    assert.match(String(page.headers['content-type']), /text\/html/);
    assert.match(String(page.headers['content-security-policy']), /frame-ancestors 'none'/);
    assert.match(page.body, /sb_publishable_test/);
    assert.equal((await app.inject({ method: 'GET', url: '/oauth/consent.js' })).statusCode, 200);
    const root = await app.inject({ method: 'GET', url: '/?code=abc' });
    assert.equal(root.statusCode, 302);
    assert.equal(root.headers.location, '/oauth/consent?code=abc');
    assert.equal((await app.inject({ method: 'GET', url: '/' })).statusCode, 404);
  });

  test('Connected agents: lists agents with a grant and their recent changes; disconnect ends access at once', async () => {
    const own = await sign(A);
    const list = await app.inject({ method: 'GET', url: '/v1/agents', headers: { authorization: `Bearer ${own}` } });
    assert.equal(list.statusCode, 200, list.body);
    const { agents } = agentsResponseSchema.parse(list.json());
    // Cursor was approved in the consent test but has no grant in the fake, so it doesn't show.
    assert.deepEqual(agents.map((a) => a.clientId), gw.grants.map((g) => g.client.id));
    assert.ok(agents.every((a) => a.permissionsSet));
    assert.deepEqual(agents[0]!.recentChanges.map((c) => c.command).sort(), ['create_template', 'log_workout'], 'only this agent\'s changes, retries once');

    assert.equal((await app.inject({ method: 'PATCH', url: '/v1/agents/nobody', headers: { authorization: `Bearer ${own}` }, payload: { scopes: [] } })).statusCode, 404);
    assert.equal((await app.inject({ method: 'PATCH', url: '/v1/agents/claude', headers: { authorization: `Bearer ${own}` }, payload: { scopes: ['nope'] } })).statusCode, 400);
    // A write scope is granted only with the read scope it requires (review 1, finding 7).
    const before = (await store.access(A, 'claude'))?.scopes;
    const lacking = await app.inject({ method: 'PATCH', url: '/v1/agents/claude', headers: { authorization: `Bearer ${own}` }, payload: { scopes: ['write:body'] } });
    assert.equal(lacking.statusCode, 400);
    assert.equal(lacking.json().code, 'scope_requires');
    assert.deepEqual((await store.access(A, 'claude'))?.scopes, before, 'nothing changed');

    // Approved at sign-in but its permissions never saved: it shows, with none, and gets nothing
    // until the user picks them here.
    gw.grants.push({ client: { id: 'orphan', name: 'Orphan', uri: null, logoUri: null }, scopes: [], grantedAt: '2026-12-14T12:00:00.000Z' });
    const listed = agentsResponseSchema.parse((await app.inject({ method: 'GET', url: '/v1/agents', headers: { authorization: `Bearer ${own}` } })).json()).agents;
    const orphan = listed.find((a) => a.clientId === 'orphan')!;
    assert.deepEqual([orphan.permissionsSet, orphan.scopes, orphan.name], [false, [], 'Orphan']);
    assert.equal((await rpc(await sign(A, 'orphan'), 'tools/list')).status, 401);
    const set = await app.inject({ method: 'PATCH', url: '/v1/agents/orphan', headers: { authorization: `Bearer ${own}` }, payload: { scopes: ['write:templates'] } });
    assert.equal(set.statusCode, 204);
    assert.deepEqual((await store.access(A, 'orphan'))?.scopes, ['read', 'write:templates']);
    assert.equal((await rpc(await sign(A, 'orphan'), 'tools/list')).status, 200);
    gw.grants.splice(gw.grants.findIndex((g) => g.client.id === 'orphan'), 1);
    await store.removeAccess(A, 'orphan');

    const del = await app.inject({ method: 'DELETE', url: '/v1/agents/claude', headers: { authorization: `Bearer ${own}` } });
    assert.equal(del.statusCode, 204);
    assert.equal(await store.access(A, 'claude'), null);
    const after_ = await rpc(await sign(A, 'claude'), 'tools/list');
    assert.equal(after_.status, 401, 'its token stops working on its next call');
    // Disconnecting one with no grant left still clears its permissions.
    assert.equal((await app.inject({ method: 'DELETE', url: '/v1/agents/cursor', headers: { authorization: `Bearer ${own}` } })).statusCode, 204);
    assert.equal(await store.access(A, 'cursor'), null);
    assert.ok(accessCalls > 0);
  });
});
