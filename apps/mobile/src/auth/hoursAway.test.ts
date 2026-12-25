// Coming back after hours (ADR 0072), through the real supabase-js: the access token ran out long ago, so the
// first thing that happens is a renewal. Only the sign-in server's own refusal may sign out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, createClient, type Session } from '@supabase/supabase-js';
import { SIGNED_IN_KEY, SecureStoreUnreadable, createSessionStore, type SecureSlot } from './sessionStore';
import { endsSession, verdictFetch } from './verdict';

const KEY = 'swole.auth';
const ME = '00000000-0000-4000-8000-0000000000a1';
const jwt = (exp: number) => ['{"alg":"ES256","typ":"JWT"}', JSON.stringify({ sub: ME, exp }), 'signature'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const session = (hours: number, refresh: string): Session => {
  const at = Math.floor(Date.now() / 1000) + hours * 3600;
  return { access_token: jwt(at), refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: at, user: { id: ME, email: 'me@swole.test', app_metadata: { provider: 'google' }, user_metadata: {}, aud: 'authenticated', created_at: '' } };
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } });
const page = (status: number) => new Response('<html>Just a moment...</html>', { status, headers: { 'Content-Type': 'text/html' } });

/**
 * A phone whose secure store the test can break: `lose` keys are answered as gone and deleted, as expo-secure-store
 * does when Android says so; `broken` throws for everything; `after` tells the test how often the app has waited.
 */
function phone() {
  const secure = new Map<string, string>();
  const plain = new Map<string, string>();
  const p = { secure, plain, losing: new Set<string>(), broken: false, unreadable: new Set<string>(), noWrite: new Set<string>(), waits: 0, onWait: (_n: number) => {}, store };
  const slot = (k: string): SecureSlot => ({
    get: () => {
      if (p.broken || p.unreadable.has(k)) throw new Error('KeyStoreException');
      if (p.losing.has(k) || p.losing.has('*')) secure.delete(k);
      return secure.get(k) ?? null;
    },
    set: (v) => {
      if (p.broken || p.noWrite.has(k)) throw new Error('KeyStoreException');
      secure.set(k, v);
    },
    remove: async () => {
      if (p.noWrite.has(k)) throw new Error('could not delete');
      secure.delete(k);
    },
  });
  function store() {
    return createSessionStore({
      key: KEY,
      slots: [slot(KEY), slot('copy')],
      probe: slot('probe'),
      other: slot,
      plain: { getItemSync: (k) => plain.get(k) ?? null, setItemSync: (k, v) => void plain.set(k, v) },
      sleep: async () => p.onWait(++p.waits),
      warn: () => {},
    });
  }
  return p;
}
const kept = (p: ReturnType<typeof phone>) => [p.secure.get(KEY), p.secure.get('copy')].map((r) => (r ? (JSON.parse(r) as Session).refresh_token : null));

/** Opens the app on a phone, with the sign-in server's answers to renewals in turn; the last one repeats. */
function open(p: ReturnType<typeof phone>, answers: (() => Response)[], wrap = verdictFetch) {
  const events: string[] = [];
  const used: string[] = [];
  const storage = p.store();
  const client = createClient('https://project.test', 'key', {
    global: {
      fetch: wrap(async (_url, init) => {
        used.push((JSON.parse(String(init!.body)) as { refresh_token: string }).refresh_token);
        return (answers.length > 1 ? answers.shift()! : answers[0]!)();
      }),
    },
    auth: { storage, storageKey: KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' },
  });
  client.auth.onAuthStateChange((e) => void events.push(e));
  return { client, events, used, storage };
}
/** supabase-js's auth client by itself: the whole client listens to it from the start, and a store that throws leaves that listener's first event an unhandled rejection. */
function alone(p: ReturnType<typeof phone>, answers: (() => Response)[]) {
  const storage = p.store();
  const send = verdictFetch(async () => (answers.length > 1 ? answers.shift()! : answers[0]!)());
  return { storage, client: { auth: new AuthClient({ url: 'https://project.test', fetch: send, storage, storageKey: KEY, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }) } };
}
const away = (hours = -5) => {
  const p = phone();
  p.store().setItem(KEY, JSON.stringify(session(hours, 'r1')));
  return p;
};

const NO_ANSWER: [string, () => Response][] = [
  ['a rate limit', () => json(429, { code: 'over_request_rate_limit', message: 'Request rate limit reached' })],
  ['two renewals at once', () => json(409, { code: 'conflict', message: 'Too many concurrent token refresh requests on the same session or refresh token' })],
  ['a success that is nothing of the sort', () => json(200, { ok: true })],
  ["a proxy's page", () => page(403)],
  ["a proxy's own 400", () => json(400, { message: 'bad gateway config' })],
  ['a server that is not there yet', () => page(404)],
];
for (const [name, answer] of NO_ANSWER)
  test(`${name} in place of a renewal keeps the sign-in, and the next try renews it`, async () => {
    const p = away();
    // supabase-js tries a 503 again by itself: the first answers fail, then the server is back.
    const { client, events, storage } = open(p, [answer, answer, () => json(200, session(1, 'r2'))]);
    const { data, error } = await client.auth.getSession();
    assert.equal(error, null);
    assert.equal(data.session?.refresh_token, 'r2');
    assert.ok(!events.includes('SIGNED_OUT'));
    assert.equal(storage.signedIn()?.id, ME);
  });

test('the same answers straight to supabase-js delete the session: what the app did before', async () => {
  const { client, events } = open(away(), [NO_ANSWER[1]![1]], (f) => f);
  assert.equal((await client.auth.getSession()).data.session, null);
  assert.ok(events.includes('SIGNED_OUT'));
});

const REFUSALS: [string, () => Response][] = [
  ['as supabase-js is answered', () => json(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' })],
  ['the older shape', () => json(400, { code: 400, error_code: 'session_expired', msg: 'Invalid Refresh Token: Session Expired' })],
  ['a token used twice', () => json(400, { code: 'refresh_token_already_used', message: 'Invalid Refresh Token: Already Used' })],
];
for (const [name, answer] of REFUSALS)
  test(`the sign-in server refusing in its own words ends the session at once (${name})`, async () => {
    const p = away();
    const { client, events, storage, used } = open(p, [answer]);
    const { data, error } = await client.auth.getSession();
    assert.equal(data.session, null);
    assert.ok(events.includes('SIGNED_OUT') || endsSession(error));
    assert.equal(storage.signedIn(), null);
    assert.equal(p.secure.size, 0);
    assert.equal(used.length, 1);
  });

const nothing = [() => assert.fail('nothing to renew')];
test('the secure store losing the session signs nobody out', async () => {
  const p = away(1);
  p.losing.add(KEY); // what expo-secure-store does when Android says the key is gone
  const { client, events, storage } = open(p, nothing);
  assert.equal(storage.signedIn()?.id, ME, 'the first frame knows');
  assert.equal((await client.auth.getSession()).data.session?.refresh_token, 'r1');
  p.losing.clear();
  await storage.getItem(KEY);
  assert.deepEqual(kept(p), ['r1', 'r1'], 'back in both places');
  assert.ok(!events.includes('SIGNED_OUT'));
});

test('a secure store that loses everything for a while is not asked for the copy until it works', async () => {
  const p = away(1);
  p.losing.add('*');
  p.onWait = (n) => void (n === 3 && p.losing.clear());
  const { client } = open(p, nothing);
  assert.equal((await client.auth.getSession()).data.session?.refresh_token, 'r1');
  assert.deepEqual(kept(p), ['r1', 'r1']);
});

test("a secure store that can't be read is an error that keeps everything, not a session gone", async () => {
  const p = away(1);
  p.broken = true;
  const { client, storage } = alone(p, nothing);
  assert.equal(storage.signedIn()?.id, ME);
  await assert.rejects(client.auth.getSession(), SecureStoreUnreadable);
  assert.deepEqual([storage.signedIn()?.id, p.secure.size > 0], [ME, true]);
  p.broken = false;
  assert.equal((await client.auth.getSession()).data.session?.refresh_token, 'r1');
});

test('a renewal that can be saved nowhere keeps the session before it, and so does putting a copy back', async () => {
  const p = away();
  p.noWrite.add(KEY).add('copy');
  const { client } = alone(p, [() => json(200, session(1, 'r2'))]);
  await assert.rejects(client.auth.getSession());
  assert.deepEqual(kept(p), ['r1', 'r1']);
  p.noWrite.clear();
  assert.equal((await alone(p, [() => json(200, session(1, 'r2'))]).client.auth.getSession()).data.session?.refresh_token, 'r2');

  const q = phone(); // updated from the version before, on a day the store takes nothing
  q.secure.set(KEY, JSON.stringify(session(1, 'r1')));
  q.noWrite.add(KEY).add('copy');
  assert.equal(q.store().signedIn()?.id, ME);
  assert.deepEqual(kept(q), ['r1', null]);
});

test('one place that can never be read again leaves the other in use; neither readable is a session gone', async () => {
  const p = away(1);
  p.unreadable.add(KEY);
  assert.equal(JSON.parse((await p.store().getItem(KEY))!).refresh_token, 'r1');
  p.unreadable.add('copy');
  assert.equal(await p.store().getItem(KEY), null);
});

test('a copy that missed a renewal never comes back over the newer one, nor another account over this one', async () => {
  const p = away(1);
  p.noWrite.add('copy');
  p.store().setItem(KEY, JSON.stringify(session(2, 'r2')));
  assert.deepEqual(kept(p), ['r2', 'r1']);
  let empty = true;
  const get = p.secure.get.bind(p.secure);
  p.secure.get = (k) => (k === KEY && empty ? ((empty = false), undefined) : get(k)); // one empty read
  assert.equal(JSON.parse((await p.store().getItem(KEY))!).refresh_token, 'r2');

  const q = phone();
  const theirs = session(9, 'theirs');
  q.secure.set('copy', JSON.stringify({ ...theirs, user: { ...theirs.user, id: 'someone-else' } }));
  q.noWrite.add('copy');
  q.store().setItem(KEY, JSON.stringify(session(1, 'mine')));
  q.losing.add(KEY);
  assert.equal(await q.store().getItem(KEY), null);
  assert.equal(q.store().signedIn()?.id, ME);
});

test('a sign-out holds even when a copy could not be removed; the next sign-in is a new one', async () => {
  const p = away(1);
  p.noWrite.add(KEY);
  const store = p.store();
  await store.removeItem(KEY);
  assert.deepEqual(kept(p), ['r1', null]);
  assert.equal(p.store().signedIn(), null);
  assert.equal(await p.store().getItem(KEY), null);
  p.noWrite.clear();
  store.setItem(KEY, JSON.stringify(session(1, 'r9')));
  assert.equal(p.store().signedIn()?.id, ME);
  assert.deepEqual(kept(p), ['r9', 'r9']);
});

test('plain storage that fails holds up neither the tokens nor the opening of the app', () => {
  const p = phone();
  p.plain.set = () => {
    throw new Error('disk full');
  };
  p.store().setItem(KEY, JSON.stringify(session(1, 'r1')));
  assert.deepEqual(kept(p), ['r1', 'r1']);
  assert.equal(p.store().signedIn()?.id, ME);

  const q = phone(); // signed out before the disk filled up
  q.plain.set(SIGNED_IN_KEY, 'out');
  q.plain.set = p.plain.set;
  const store = q.store();
  store.setItem(KEY, JSON.stringify(session(1, 'r1')));
  assert.equal(store.signedIn()?.id, ME);
  assert.ok(store.getItem(KEY));
});

test('a phone signed in by the version before keeps its sign-in and gets its second copy', () => {
  const p = phone();
  p.secure.set(KEY, JSON.stringify(session(1, 'r1')));
  assert.equal(p.store().signedIn()?.id, ME);
  assert.ok(p.secure.get('copy') && p.plain.get(SIGNED_IN_KEY));
});
