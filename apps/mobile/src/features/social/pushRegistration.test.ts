import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPushRegistration } from './pushRegistration';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
/** A server that, like the real one, takes a token only for a phone a sync has registered. */
function world() {
  const w = {
    token: 'ExponentPushToken[me]' as string | null,
    online: true,
    known: new Set<string>(),
    held: new Map<string, string | null>(),
    calls: 0,
    logged: 0,
    reconnect: () => [...listeners].forEach((fn) => fn()),
    slow: null as Promise<void> | null,
  };
  const listeners = new Set<() => void>();
  const pushes = createPushRegistration({
    token: async () => w.token,
    send: async (id, token) => {
      w.calls++;
      await w.slow;
      if (!w.online) throw new Error('offline');
      if (!w.known.has(id)) throw new Error('404 not_found');
      w.held.set(id, token);
    },
    onReconnect: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    log: () => w.logged++,
  });
  const phone = (deviceId: string) => ({ deviceId, sync: async () => void (w.online && w.known.add(deviceId)) });
  return { w, pushes, phone, listeners };
}

test('a phone new to the server is registered by its first sync before the token goes', async () => {
  const { w, pushes, phone } = world();
  pushes.start(phone('d'));
  await settle();
  assert.equal(w.held.get('d'), 'ExponentPushToken[me]');
  assert.equal(w.logged, 0);
});

test('opened with no connection: the token goes when it is back, and only once', async () => {
  const { w, pushes, phone } = world();
  w.online = false;
  pushes.start(phone('d'));
  await settle();
  assert.equal(w.held.size, 0);
  w.online = true;
  w.reconnect();
  await settle();
  assert.equal(w.held.get('d'), 'ExponentPushToken[me]');
  const calls = w.calls;
  w.reconnect();
  await settle();
  assert.equal(w.calls, calls);
});

test('notifications allowed later: the token goes then', async () => {
  const { w, pushes, phone } = world();
  w.token = null;
  pushes.start(phone('d'));
  await settle();
  assert.equal(w.calls, 0);
  w.token = 'ExponentPushToken[late]';
  await pushes.send();
  assert.equal(w.held.get('d'), 'ExponentPushToken[late]');
});

test('a sign-out forgets the phone, also when its token was still on the way', async () => {
  const { w, pushes, phone, listeners } = world();
  let go = () => {};
  w.slow = new Promise((r) => (go = r));
  const stop = pushes.start(phone('d'));
  await settle();
  assert.equal(w.calls, 1);
  const out = pushes.forget();
  go();
  await out;
  assert.equal(w.held.get('d'), null);
  stop();
  w.reconnect();
  await settle();
  assert.equal(w.held.get('d'), null, 'and nothing sends it again');
  assert.equal(listeners.size, 0);
});

test('the next user on the phone gets their own', async () => {
  const { w, pushes, phone } = world();
  const stop = pushes.start(phone('d'));
  await settle();
  await pushes.forget();
  stop();
  pushes.start(phone('d'));
  await settle();
  assert.equal(w.held.get('d'), 'ExponentPushToken[me]');
});
