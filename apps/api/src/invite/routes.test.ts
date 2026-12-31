import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildApp } from '../app.js';
import { newestApp } from './routes.js';

const API = 'https://api.example';
const APK = 'https://files.example/swole-13.apk';
const app = (o: { site?: string | null; newest?: () => Promise<string> } = {}) =>
  buildApp({ publicUrl: API, inviteSite: o.site ?? null, newestApp: o.newest ?? (async () => APK) });

test("an invite's page names the person, opens them in the app, gets the app, and gives a chat its card", async (t) => {
  const a = app();
  t.after(() => a.close());
  const res = await a.inject('/u/Swole_Boi?ref=chat');
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /<h1>@swole_boi invited you to Swole<\/h1>/);
  assert.match(res.body, /<meta property="og:title" content="@swole_boi invited you to Swole">/);
  assert.match(res.body, /href="swole:\/\/u\/swole_boi">Open in Swole/);
  assert.match(res.body, /href="\/get">Get the app/);
  assert.match(String(res.headers['content-security-policy']), /default-src 'none'/);
  assert.equal((await a.inject('/u/swole_boi/')).body, res.body);
  assert.equal((await a.inject({ method: 'HEAD', url: '/u/swole_boi' })).statusCode, 200);
  const image = res.body.match(/og:image" content="https:\/\/api\.example([^"]+)"/)![1]!;
  for (const path of [image, res.body.match(/stylesheet" href="([^"]+)"/)![1]!]) assert.equal((await a.inject(path)).statusCode, 200, path);
});

test('a phone the app has no build for is told so, with nothing to press that does nothing', async (t) => {
  const a = app();
  t.after(() => a.close());
  const res = await a.inject({ url: '/u/sam', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X)' } });
  assert.match(res.body, /Swole is on Android for now/);
  assert.doesNotMatch(res.body, /class="button/);
});

test('only a username makes an invite, and nothing in the address reaches the page', async (t) => {
  const a = app();
  t.after(() => a.close());
  for (const name of ['', 'sam/more', 'a'.repeat(300), 'a', '%3Cscript%3Ealert(1)%3C%2Fscript%3E', 'x%22onload%3D', '1abc', 'a'.repeat(21), 'a%0Ab%0Ac']) {
    const res = await a.inject(`/u/${name}`);
    assert.equal(res.statusCode, 404, name);
    assert.match(res.body, /This invite link isn&#39;t complete/);
    assert.doesNotMatch(res.body, /alert|onload|swole:\/\//);
  }
});

test("once links live on Swole's own site, an old one goes on to it for good, and the site itself serves the page", async (t) => {
  const a = app({ site: 'https://swole.example' });
  t.after(() => a.close());
  const old = await a.inject({ url: '/u/sam', headers: { host: 'api.example' } });
  assert.deepEqual([old.statusCode, old.headers.location], [301, 'https://swole.example/u/sam']);
  const here = await a.inject({ url: '/u/sam', headers: { host: 'swole.example' } });
  assert.equal(here.statusCode, 200);
  assert.match(here.body, /content="https:\/\/swole\.example\/web\/logo\.jpg"/);
});

test('Android is told which app these links belong to, and that app claims them', async (t) => {
  const a = app();
  t.after(() => a.close());
  const res = await a.inject('/.well-known/assetlinks.json');
  assert.match(String(res.headers['content-type']), /^application\/json/);
  const [{ relation, target }] = res.json();
  assert.deepEqual(relation, ['delegate_permission/common.handle_all_urls']);
  assert.match(target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  const { android } = JSON.parse(readFileSync(new URL('../../../mobile/app.json', import.meta.url), 'utf8')).expo;
  assert.equal(target.package_name, android.package);
  assert.deepEqual(android.intentFilters.map((f: { autoVerify: boolean; data: { scheme: string; pathPrefix: string }[] }) => [f.autoVerify, f.data[0]!.scheme, f.data[0]!.pathPrefix]), [[true, 'https', '/u/']]);
});

test('Get the app goes to the newest file; when that is unknown the page says so and offers it again', async (t) => {
  const a = app();
  const down = app({ newest: () => Promise.reject(new Error('offline')) });
  t.after(() => Promise.all([a.close(), down.close()]));
  const ok = await a.inject('/get');
  assert.deepEqual([ok.statusCode, ok.headers.location], [302, APK]);
  const no = await down.inject('/get');
  assert.equal(no.statusCode, 502);
  assert.match(no.body, /can&#39;t be downloaded right now/);
  assert.match(no.body, /href="\/get">Try again/);
});

test('the newest build is asked for once in five minutes, however many tap, and a failure is not kept', async () => {
  const release = {
    platform: 'android', build: 13, version: '1.0.0', protocol: 1, publishedAt: '2026-12-31T00:00:00Z',
    apk: { url: APK, size: 1, sha256: 'a'.repeat(64) }, whatsNew: [{ id: 1, date: '2026-12-31', items: ['News'] }],
  };
  let asked = 0;
  let status = 500;
  let now = 0;
  const newest = newestApp('https://releases.example/latest.json', (async () => (asked++, new Response(JSON.stringify(release), { status }))) as typeof fetch, () => now);
  await assert.rejects(newest(), /500/);
  status = 200;
  assert.deepEqual(await Promise.all([newest(), newest(), newest()]), [APK, APK, APK]);
  assert.equal(asked, 2);
  now = 5 * 60_000;
  assert.equal(await newest(), APK);
  assert.equal(asked, 3);
});
