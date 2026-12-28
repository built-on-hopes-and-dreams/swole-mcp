// The network coming back while the sign-in has to be renewed (ADR 0072), through the real supabase-js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, type Session } from '@supabase/supabase-js';
import { renewalFetch, renewOnReconnect } from './renewal';
import { verdictFetch } from './verdict';

const KEY = 'swole.auth';
const session = (hours: number, refresh: string): Session => {
  const at = Math.floor(Date.now() / 1000) + hours * 3600;
  const jwt = ['{"alg":"ES256","typ":"JWT"}', JSON.stringify({ sub: 'me', exp: at }), 'signature'].map((p) => Buffer.from(p).toString('base64url')).join('.');
  return { access_token: jwt, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: at, user: { id: 'me', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' } };
};
const renewed = async () => new Response(JSON.stringify(session(1, 'r2')), { status: 200, headers: { 'Content-Type': 'application/json' } });
const noNetwork = () => Promise.reject(new TypeError('Network request failed'));

/** A phone whose sign-in ran out hours ago; `net` is what a request meets now. */
function phone(t: { after: (fn: () => void) => void }, fixed = true) {
  const listeners = new Set<() => void>();
  const onReconnect = (fn: () => void) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  };
  const kept = new Map([[KEY, JSON.stringify(session(-5, 'r1'))]]);
  const p = { net: noNetwork as typeof fetch, asked: 0, listeners, reconnect: () => [...listeners].forEach((fn) => fn()) };
  const send: typeof fetch = (url, init) => (p.asked++, p.net(url, init));
  const auth = new AuthClient({
    url: 'https://project.test',
    fetch: verdictFetch(fixed ? renewalFetch(send, onReconnect) : send),
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) },
    storageKey: KEY,
    autoRefreshToken: false,
    persistSession: true,
    detectSessionInUrl: false,
  });
  if (fixed) t.after(renewOnReconnect(auth, onReconnect));
  return Object.assign(p, { auth });
}
/** Lets supabase-js use up its tries at once: it goes on for up to 30 seconds. */
function hurry(t: { mock: typeof import('node:test').mock }) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  return async <T>(p: Promise<T>): Promise<T> => {
    let over = false;
    void p.then(() => (over = true), () => (over = true));
    for (let i = 0; !over && i < 2000; i++) {
      await new Promise((r) => setImmediate(r));
      t.mock.timers.tick(100);
    }
    return p;
  };
}

for (const fixed of [false, true])
  test(`a renewal that failed offline ${fixed ? 'is made again at once when the network is back' : 'holds for a minute with the network back in supabase-js alone'}`, async (t) => {
    const soon = hurry(t);
    const p = phone(t, fixed);
    assert.equal((await soon(p.auth.getSession())).data.session, null, 'offline');
    p.net = renewed;
    p.asked = 0;
    p.reconnect();
    const { data } = await soon(p.auth.getSession());
    assert.equal(data.session?.refresh_token ?? null, fixed ? 'r2' : null);
    assert.equal(p.asked, fixed ? 1 : 0);
  });

test('a renewal that hangs on the old connection is ended by the new one and made again over it', async (t) => {
  const soon = hurry(t);
  const p = phone(t);
  let signal: AbortSignal | null | undefined;
  p.net = (_url, init) => ((signal = init?.signal), new Promise(() => {}));
  const asked = p.auth.getSession();
  while (!signal) await new Promise((r) => setImmediate(r));
  p.net = renewed;
  p.reconnect();
  assert.equal(signal.aborted, true);
  assert.equal((await soon(asked)).data.session?.refresh_token, 'r2');
});

test('one that hung for longer than supabase-js goes on trying fails, and that failure is not kept', async (t) => {
  const soon = hurry(t);
  const p = phone(t);
  let out = false;
  p.net = () => ((out = true), new Promise(() => {}));
  const asked = p.auth.getSession();
  while (!out) await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(40_000);
  p.net = renewed;
  p.reconnect();
  assert.equal((await soon(asked)).data.session, null);
  assert.equal((await soon(p.auth.getSession())).data.session?.refresh_token, 'r2');
});

test('with no new connection a failure still holds, so a server that is down is not asked over and over', async (t) => {
  const soon = hurry(t);
  const p = phone(t);
  await soon(p.auth.getSession());
  p.asked = 0;
  await soon(p.auth.getSession());
  assert.equal(p.asked, 0);
});

test('only renewals are ended, and nothing stays listening after one', async (t) => {
  const p = phone(t);
  const before = p.listeners.size;
  let ended = false;
  const fetching = renewalFetch((_url, init) => (init?.signal?.addEventListener('abort', () => (ended = true)), renewed()), (fn) => (p.listeners.add(fn), () => void p.listeners.delete(fn)));
  await fetching('https://project.test/auth/v1/token?grant_type=password');
  await fetching('https://project.test/auth/v1/token?grant_type=refresh_token');
  assert.equal(p.listeners.size, before);
  p.reconnect();
  assert.equal(ended, false);
});
