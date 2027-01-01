import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { apiDatabaseUrl, scramVerifier } from '../deploy/api-login.mjs';
import { checkAll, checkGoogle, pushKey } from '../deploy/check.mjs';
import { SECRETS, apiChangedSince, need } from '../deploy/lib.mjs';
import { progress } from '../deploy/app-build.mjs';
import { appConfig, appEnv, usable } from '../deploy/mobile.mjs';
import { LATEST, REPO, describe, notes, protocolIn, released } from '../deploy/release.mjs';
import { line } from '../deploy/recent-saves.mjs';
import { importSettings } from '../deploy/swolegpt-import.mjs';
import { applySettings, checkInvites, deploy, findService, liveCommit, reachesDatabase, renderApi, runningCommit } from '../deploy/render.mjs';
import { readSettings } from '../deploy/settings.mjs';
import { READS, checkReads, checkWrites, sessionPooler } from '../deploy/supabase.mjs';

const quiet = () => {};
/** Render, as far as the scripts use it: every call is kept, `answer` gives each reply. */
function fakeRender(answer) {
  const calls = [];
  return { calls, render: async (method, path, body) => (calls.push([method, path, body]), answer(method, path, body)) };
}
const env = (o) => Object.entries(o).map(([key, value]) => ({ envVar: { key, value } }));
const service = { id: 'srv-1', branch: 'main', autoDeployTrigger: 'off' };

test('render.yaml is the one place the service, its branch and the Supabase project are named', () => {
  const s = readSettings();
  assert.deepEqual([s.service, s.branch, s.autoDeployTrigger], ['swole-mcp', 'main', 'off']);
  assert.equal(s.plain.SUPABASE_URL, `https://${s.ref}.supabase.co`);
  assert.throws(() => readSettings('services: []'));
  assert.throws(() => readSettings('services: [{ name: a, envVars: [{ key: SUPABASE_URL, value: "https://a.b" }, { key: X }] }]'), /value or sync/);
  assert.equal(s.plain.RELEASE_URL, LATEST, 'an invite downloads what the app reads');
  assert.deepEqual(appEnv(s, 'https://api.example'), { EXPO_PUBLIC_API_BASE_URL: 'https://api.example', EXPO_PUBLIC_SUPABASE_URL: s.plain.SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: s.plain.SUPABASE_PUBLISHABLE_KEY, EXPO_PUBLIC_RELEASE_URL: LATEST });
});

test('Render already as render.yaml says: nothing is written, and nothing asks for a deploy', async () => {
  const { calls, render } = fakeRender(() => env({ A: '1' }));
  assert.equal(await applySettings(render, service, service, { A: '1' }, quiet), false);
  assert.deepEqual(calls.map(([m]) => m), ['GET']);
});

test('only what differs is written, and a changed variable asks for a deploy; names are logged, values never', async () => {
  const { calls, render } = fakeRender((m) => (m === 'GET' ? env({ A: '1', B: 'old' }) : null));
  const logs = [];
  assert.equal(await applySettings(render, { ...service, branch: 'x' }, service, { A: '1', B: 'secret-b', C: 'secret-c' }, (l) => logs.push(l)), true);
  assert.deepEqual(calls.filter(([m]) => m !== 'GET'), [
    ['PATCH', '/services/srv-1', { branch: 'main' }],
    ['PUT', '/services/srv-1/env-vars/B', { value: 'secret-b' }],
    ['PUT', '/services/srv-1/env-vars/C', { value: 'secret-c' }],
  ]);
  assert.ok(!logs.join().includes('secret-'));
});

test('a deploy is of the exact commit and waits until it is live', async () => {
  const states = ['build_in_progress', 'update_in_progress', 'live'];
  const { calls, render } = fakeRender((m, path) => (m === 'POST' ? { id: 'dep-1' } : path.includes('?') ? [] : { status: states.shift() }));
  await deploy(render, 'srv-1', 'abc', { pollMs: 0, log: quiet });
  assert.deepEqual(calls.find(([m]) => m === 'POST'), ['POST', '/services/srv-1/deploys', { commitId: 'abc' }]);
  assert.equal(states.length, 0);
});

test('a deploy Render only queued (202, no body) is found by its commit; one that fails or never ends stops the run', async () => {
  const own = { deploy: { id: 'dep-render', commit: { id: 'abc' }, status: 'live' } }; // Render's own deploy of the push, before the variables
  const of = (status) => {
    let asked = false;
    return fakeRender((m) => (m === 'POST' ? ((asked = true), null) : [...(asked && status ? [{ deploy: { id: 'dep-2', commit: { id: 'abc' }, status } }] : []), own])).render;
  };
  await deploy(of('live'), 'srv-1', 'abc', { pollMs: 0, log: quiet });
  await assert.rejects(deploy(of(null), 'srv-1', 'abc', { pollMs: 1, limitMs: 3, log: quiet }), /still queued/, "Render's own deploy is not taken for ours");
  await assert.rejects(deploy(of('build_failed'), 'srv-1', 'abc', { pollMs: 0, log: quiet }), /build_failed/);
  await assert.rejects(deploy(of('queued'), 'srv-1', 'abc', { pollMs: 1, limitMs: 3, log: quiet }), /still queued/);
});

test('the service must exist once, at an https address', async () => {
  const of = (...services) => fakeRender(() => services.map((s) => ({ service: s }))).render;
  const s = { id: 'srv-1', name: 'api', branch: 'main', autoDeployTrigger: 'off', serviceDetails: { url: 'https://api.onrender.com' } };
  assert.deepEqual(await findService(of(s, { ...s, id: 'srv-2', name: 'api-old' }), 'api'), { ...service, url: 'https://api.onrender.com' });
  await assert.rejects(findService(of(), 'api'), /0 services/);
  await assert.rejects(findService(of({ ...s, serviceDetails: { url: 'http://x' } }), 'api'), /not an https/);
  const newest = (status) => liveCommit(fakeRender(() => [{ deploy: { status, commit: { id: 'abc' } } }]).render, 'srv-1');
  assert.equal(await newest('live'), 'abc');
  assert.equal(await newest('build_failed'), null, 'its variables never reached the API: deploy again');
  assert.equal(await liveCommit(fakeRender(() => []).render, 'srv-1'), null);
  const history = fakeRender(() => [{ deploy: { status: 'build_in_progress', commit: { id: 'new' } } }, { deploy: { status: 'live', commit: { id: 'old' } } }]).render;
  assert.equal(await runningCommit(history, 'srv-1'), 'old', 'what answers while a newer one is built');
});

test('an error about a variable never repeats what Render answered, and no error holds the key', async () => {
  const render = renderApi('rnd_secret', async () => new Response('{"message":"bad value hunter2"}', { status: 400 }));
  await assert.rejects(render('PUT', '/services/s/env-vars/DATABASE_URL', { value: 'hunter2' }), (e) => !/hunter2|rnd_secret/.test(e.message));
});

test('the API is built again unless nothing it is made of changed since the live commit', () => {
  for (const base of [null, undefined, 'main', '0'.repeat(40)]) assert.equal(apiChangedSince(base), true, String(base));
});

test("the API's DATABASE_URL is swole_api on the transaction pooler, and its verifier follows PostgreSQL's format", () => {
  assert.equal(apiDatabaseUrl('postgresql://postgres.abcd@aws-0-ap-south-1.pooler.supabase.com:5432/postgres', 'abcd', 'p_w-1'), 'postgresql://swole_api.abcd:p_w-1@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require');
  const salt = Buffer.alloc(16, 7);
  const salted = pbkdf2Sync('secret', salt, 4096, 32, 'sha256');
  const stored = createHash('sha256').update(createHmac('sha256', salted).update('Client Key').digest()).digest('base64');
  assert.equal(scramVerifier('secret', salt), `SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored}:${createHmac('sha256', salted).update('Server Key').digest('base64')}`);
});

test('a build on its way or finished counts, a failed or cancelled one does not', () => {
  const b = (status) => ({ status });
  assert.deepEqual(usable(['ERRORED', 'canceled', 'PENDING_CANCEL', 'IN_QUEUE', 'FINISHED'].map(b)), [b('IN_QUEUE'), b('FINISHED')]);
});

test('missing keys are named all at once', () => {
  const before = { ...process.env };
  for (const k of Object.keys(SECRETS)) delete process.env[k];
  try {
    assert.throws(() => need(...Object.keys(SECRETS)), (e) => Object.keys(SECRETS).every((k) => e.message.includes(k)));
    Object.assign(process.env, { RENDER_API_KEY: 'rnd_a\nb', SUPABASE_DB_PASSWORD: 'two words%41' });
    assert.throws(() => need('RENDER_API_KEY'), (e) => /RENDER_API_KEY has a space/.test(e.message) && !e.message.includes('rnd_a'));
    need('SUPABASE_DB_PASSWORD');
  } finally {
    for (const k of Object.keys(SECRETS)) delete process.env[k];
    Object.assign(process.env, before);
  }
});

test('every key that fails is named in one error, the ones after it checked too', async () => {
  const ran = [];
  const bad = (why) => () => (ran.push(why), Promise.reject(new Error(why)));
  await assert.rejects(checkAll({ A: bad('no a'), B: () => ran.push('b'), C: bad('no c') }), /A: no a\n  C: no c/);
  assert.deepEqual(ran, ['no a', 'b', 'no c']);
  await checkAll({ A: () => {} });
});

test("Google's keys: a pair it knows is told by its complaint about the made-up code, not about the client", async () => {
  const says = (error) => checkGoogle('id', 'secret', 'https://x/cb', async () => new Response(JSON.stringify({ error }), { status: 400 }));
  await says('invalid_grant');
  await assert.rejects(says('invalid_client'), /not a pair/);
  await assert.rejects(says('redirect_uri_mismatch'), /https:\/\/x\/cb/);
  await says('server_error'); // says nothing about the keys, so it stops nothing
});

test('the Firebase key at Expo: there, missing or not known, said and never a reason to stop', async () => {
  const app = { owner: 'o', slug: 's', android: { package: 'com.x' } };
  const { owner, slug, android } = appConfig();
  assert.ok(owner && slug && android.package, 'the step reads the app it asks Expo about');
  const says = (body, status = 200) => pushKey('t', app, async () => new Response(JSON.stringify(body), { status }));
  const kept = (...of) => ({ data: { app: { byFullName: { androidAppCredentials: of } } } });
  assert.match(await says(kept({ googleServiceAccountKeyForFcmV1: { id: '1' } })), /has the Firebase key/);
  assert.match(await says(kept({ googleServiceAccountKeyForFcmV1: null })), /has NO Firebase key/);
  assert.match(await says(kept()), /has NO Firebase key/);
  assert.match(await says({ errors: [{ message: 'no' }] }, 403), /not confirmed \(Expo answered HTTP 403\)/);
  assert.match(await pushKey('t', app, async () => Promise.reject(new Error('down'))), /not confirmed/);
});

test('the workflows are safe in a public repo: keys only on main, only the keys the scripts name, pinned actions, a read-only token', () => {
  const read = (f) => readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), 'utf8');
  const ci = read('ci.yml');
  const text = read('deploy.yml');
  assert.ok(!/secrets\./.test(ci) && !/pull_request_target/.test(ci + text), 'nothing a pull request runs gets a key');
  const d = parse(text);
  assert.deepEqual(d.on.push.branches, ['main']);
  for (const j of Object.values(d.jobs)) assert.equal(j.if, "github.ref == 'refs/heads/main'");
  assert.equal(d.jobs.deploy.environment, 'preview');
  for (const w of [parse(ci), d]) assert.deepEqual(w.permissions, { contents: 'read' });
  for (const [, uses] of (ci + text).matchAll(/uses: (\S+)/g)) assert.match(uses, /^(\.\/|.+@[0-9a-f]{40}$)/, uses);
  assert.deepEqual([...new Set([...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort(), Object.keys(SECRETS).sort());
  assert.deepEqual(d.jobs.deploy.steps.map((x) => x.run).filter((r) => r?.startsWith('npm run deploy:')).map((r) => r.slice(15)), ['check', 'app-settings', 'db', 'api', 'mobile', 'photos'], 'the app settings before the server changes');
  assert.ok(!('env' in d) && !('env' in d.jobs.deploy), 'keys are given step by step, never to npm ci');
});

test('every permission a Supabase token lacks is named at once, with nothing else Supabase answered', async () => {
  const answers = (refused) => async (url) => {
    const path = String(url).split('/projects/abcd')[1].slice(1);
    return refused.includes(path) ? new Response(JSON.stringify({ message: 'Forbidden', secret: 'hunter2' }), { status: 403 }) : new Response('{"jwt_secret":"hunter2"}');
  };
  await checkReads('abcd', answers([]));
  const logs = [];
  await checkReads('abcd', async () => new Response('down', { status: 503 }), (l) => logs.push(l));
  assert.equal(logs.length, Object.keys(READS).length, 'Supabase being down is not the token lacking something');
  await assert.rejects(checkReads('abcd', answers(['config/database/pooler', 'config/auth'])), (e) => /missing: Auth config: .*403 \(Forbidden\); Connection pooling: /.test(e.message) && !e.message.includes('hunter2'));
});

test('a token that may only read the database is told apart by a query that changes nothing', () => {
  checkWrites(() => [{ writes: true }]);
  for (const rows of [[{ writes: false }], []]) assert.throws(() => checkWrites(() => rows), /Read and write/);
});

test("the session pooler's URL is the main database's, with no password in it", () => {
  const at = (host) => `postgresql://postgres.abcd:[YOUR-PASSWORD]@${host}:6543/postgres`;
  assert.equal(sessionPooler([{ database_type: 'READ_REPLICA', connection_string: at('replica') }, { database_type: 'PRIMARY', connection_string: at('aws-0-ap-south-1.pooler.supabase.com') }]), 'postgresql://postgres.abcd@aws-0-ap-south-1.pooler.supabase.com:5432/postgres');
  assert.throws(() => sessionPooler([]), /no connection pooler/);
});

test('the API counts as live only once it reaches its database', async () => {
  const answers = (...codes) => async () => new Response('', { status: codes.length > 1 ? codes.shift() : codes[0] });
  assert.equal(await reachesDatabase('https://x', { fetchFn: answers(404) }), false, 'a version too old to say');
  assert.equal(await reachesDatabase('https://x', { tries: 3, waitMs: 0, fetchFn: answers(503, 200) }), true);
  assert.equal(await reachesDatabase('https://x', { tries: 2, waitMs: 0, fetchFn: async () => Promise.reject(new Error('down')) }), false);
});

test('a deploy looks at an invite as a friend gets it: the page, its picture for chats, and a real app file', async () => {
  const site = (over = {}) => async (url, init) => {
    const { pathname } = new URL(url);
    if (over[pathname]) return over[pathname]();
    if (pathname === '/u/a_friend') return new Response('<meta property="og:title" content="@a_friend invited you to Swole"><meta property="og:image" content="https://x/web/logo.jpg">');
    if (pathname === '/get') return new Response(null, { headers: { 'content-length': init.method === 'HEAD' ? '156000000' : '0' } });
    if (pathname === '/.well-known/assetlinks.json') return Response.json([{ target: { package_name: 'com.swolemcp.app' } }]);
    return new Response('jpg', { headers: { 'content-type': 'image/jpeg' } });
  };
  assert.match(await checkInvites('https://x', { fetchFn: site() }), /image\/jpeg.*156 MB/);
  await assert.rejects(checkInvites('https://x', { fetchFn: site({ '/web/logo.jpg': () => new Response('', { status: 404 }) }) }), /logo\.jpg answers HTTP 404/);
  await assert.rejects(checkInvites('https://x', { fetchFn: site({ '/get': () => new Response(null, { headers: { 'content-length': '120' } }) }) }), /120 bytes/);
  await assert.rejects(checkInvites('https://x', { fetchFn: site({ '/u/a_friend': () => new Response('<h1>hi</h1>') }) }), /no title/);
  await assert.rejects(checkInvites('https://x', { fetchFn: site({ '/.well-known/assetlinks.json': () => Response.json([]) }) }), /which app opens them/);
});

test('the recent-saves check runs by hand on main alone, with the database keys only, and prints names, never a value', () => {
  const w = parse(readFileSync(new URL('../../.github/workflows/recent-saves.yml', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(w.on), ['workflow_dispatch']);
  assert.deepEqual(w.permissions, { contents: 'read' });
  const { read } = w.jobs;
  assert.equal(read.if, "github.ref == 'refs/heads/main'");
  for (const s of read.steps) if (s.uses) assert.match(s.uses, /@[0-9a-f]{40}$/);
  assert.deepEqual(read.steps.flatMap((s) => Object.keys(s.env ?? {})), ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD']);
  const at = new Date('2026-12-23T15:20:00.123Z');
  assert.equal(
    line({ command: 'update_profile', status: 'rejected', numbered: false, issued_at: at, committed_at: at, code: 'integrity', reason: null, constraint: 'Failing row (68, x@y.z)' }),
    '2026-12-23T15:20:00  issued 2026-12-23T15:20:00  update_profile  rejected  no change number  code=integrity  constraint=?',
  );
});

test('opening the SwoleGPT import: by hand on main alone, by username, and neither a name nor an id or address is ever said', async () => {
  const text = readFileSync(new URL('../../.github/workflows/swolegpt-import.yml', import.meta.url), 'utf8');
  const w = parse(text);
  assert.deepEqual(Object.keys(w.on), ['workflow_dispatch']);
  assert.deepEqual(w.permissions, { contents: 'read' });
  // In the deploy's group it could push out a deploy that waits.
  assert.notEqual(w.concurrency.group, 'deploy');
  assert.equal(w.jobs.set.if, "github.ref == 'refs/heads/main'");
  for (const s of w.jobs.set.steps) if (s.uses) assert.match(s.uses, /@[0-9a-f]{40}$/);
  assert.deepEqual(w.jobs.set.steps.flatMap((s) => Object.keys(s.env ?? {})), ['RENDER_API_KEY', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD']);
  assert.doesNotMatch(text, /\$\{\{\s*(inputs|github\.event)/, 'what is typed would show in the public log');

  const ids = { ana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002' };
  const idsOf = async (names) => new Map(names.filter((n) => ids[n]).map((n) => [n, ids[n]]));
  const set = (who, address, current = {}) => importSettings({ who, address }, current, idsOf);
  const SWOLEGPT_URL = 'https://api.example.com';
  const open = { SWOLEGPT_URL, SWOLEGPT_ALLOWED: ids.ana };
  assert.deepEqual(await set('@Ana, ben,ana', `${SWOLEGPT_URL}/`), { SWOLEGPT_URL, SWOLEGPT_ALLOWED: `${ids.ana},${ids.ben}` });
  assert.deepEqual(await set('everyone', '', open), { SWOLEGPT_URL, SWOLEGPT_ALLOWED: '*' });
  // Closed again, its address stays: an undo needs it.
  assert.deepEqual(await set('nobody', '', open), { SWOLEGPT_URL, SWOLEGPT_ALLOWED: '' });
  assert.deepEqual(await set('nobody', ''), { SWOLEGPT_ALLOWED: '' });
  await assert.rejects(set('ana,zoe', SWOLEGPT_URL), (e) => /Name 2 of 2/.test(e.message) && !e.message.includes('zoe'));
  await assert.rejects(set('ana', ''), /give it once/);
  await assert.rejects(set('ana', 'http://api.example.com'), /https/);
  await assert.rejects(set('ana', `${SWOLEGPT_URL}/v1`), /nothing after it/);
  await assert.rejects(set('ana,', SWOLEGPT_URL), /Name 2 of 2/);
  await assert.rejects(set(' ', SWOLEGPT_URL), /Say who/);
});

test('following an app build: it ends when the build does, says why a failed one failed, and its workflow holds one key, on main only', () => {
  const row = { id: 'b1', appBuildVersion: '10', gitCommitHash: 'e075c5a4accb', status: 'IN_PROGRESS' };
  assert.deepEqual(progress(row, 'https://expo.dev/p'), { said: 'build 10 of e075c5a: IN PROGRESS. https://expo.dev/p/builds/b1', over: false, failed: false });
  assert.deepEqual([progress({ ...row, status: 'FINISHED' }, '').over, progress({ ...row, status: 'finished' }, '').failed], [true, false]);
  const broke = progress({ ...row, status: 'ERRORED', error: { message: 'Gradle failed' } }, '');
  assert.ok(broke.over && broke.failed && broke.said.endsWith('Gradle failed'));
  const w = parse(readFileSync(new URL('../../.github/workflows/app-build.yml', import.meta.url), 'utf8'));
  assert.deepEqual(w.permissions, { contents: 'read' });
  assert.match(w.jobs.follow.if, /^github\.ref == 'refs\/heads\/main' && /);
  assert.deepEqual(w.jobs.follow.steps.flatMap((s) => Object.keys(s.env ?? {})), ['EXPO_TOKEN', 'GH_TOKEN']);
  assert.deepEqual(w.jobs.follow.permissions, { contents: 'write' });
});

test('a release says what the build is, with the news and the protocol of its own commit; the address phones ask is the newest one', () => {
  const news = JSON.stringify([{ id: 2, date: '2026-12-28', items: ['One', 'Two'] }, { id: 1, date: '2026-12-27', items: ['Zero'] }]);
  const sync = readFileSync(new URL('../../packages/shared/src/sync.ts', import.meta.url), 'utf8');
  const r = describe({ build: { appBuildVersion: '13', appVersion: '1.0.0' }, news, sync, apk: { size: 5, sha256: 'a'.repeat(64) }, now: new Date(0) });
  assert.deepEqual([r.build, r.version, r.protocol, r.apk.url], [13, '1.0.0', protocolIn(sync), `https://github.com/${REPO}/releases/download/app-build-13/swole-13.apk`]);
  assert.equal(notes(r), '- One\n- Two');
  assert.equal(LATEST, `https://github.com/${REPO}/releases/latest/download/latest.json`);
  assert.throws(() => describe({ build: { appBuildVersion: null }, news, sync, apk: {} }), /no build number/);
  assert.throws(() => protocolIn(''), /names no SYNC_PROTOCOL/);
  const asked = [];
  const gh = (rows) => (args) => (asked.push(args), JSON.stringify(rows));
  assert.equal(released('app-build-13', gh([{ tagName: 'app-build-13', isDraft: false }])), true);
  assert.equal(released('app-build-13', gh([{ tagName: 'app-build-12', isDraft: false }, { tagName: 'app-build-13', isDraft: true }])), false);
  assert.equal(asked.at(-1), 'release delete app-build-13 --yes', "a cut-off run's draft goes");
});
