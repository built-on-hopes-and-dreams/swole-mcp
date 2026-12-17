// Who a token acts for, without a database: the store is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_SCOPES, UNNAMED_AGENT } from '@swole/shared';
import type { AuthClaims } from '../auth/verify.js';
import { principals } from './principal.js';
import type { CommandStore } from './store.js';

const claims = (client_id?: string) => ({ sub: 'u1', ...(client_id ? { client_id } : {}) }) as AuthClaims;

function stub(o: { access?: boolean; touchFails?: boolean; name?: string } = {}) {
  const touches: string[] = [];
  const store = {
    async access(_u: string, clientId: string) {
      return o.access === false ? null : { clientId, clientName: o.name ?? 'Claude', scopes: ['write:templates'], grantedAt: '', lastUsedAt: null };
    },
    async touchAccess(_u: string, _c: string, at: string) {
      touches.push(at);
      if (o.touchFails) throw new Error('db down');
    },
  } as unknown as CommandStore;
  return { store, touches };
}

const settle = () => new Promise((r) => setImmediate(r));

test('the app has every permission; an agent has what it was granted, always with read', async () => {
  const { store } = stub();
  const who = principals(store);
  assert.deepEqual((await who(claims()))!.scopes, AGENT_SCOPES);
  assert.deepEqual((await who(claims('c1')))!.scopes, ['read', 'write:templates']);
  assert.equal(await principals(stub({ access: false }).store)(claims('c1')), null);
});

test('an agent registered without a name acts as "Unnamed agent" everywhere its work is named', async () => {
  assert.equal((await principals(stub().store)(claims('c1')))!.clientName, 'Claude');
  assert.equal((await principals(stub({ name: '' }).store)(claims('c1')))!.clientName, UNNAMED_AGENT);
});

test('a failed "last used" write never fails the call, is reported, and is tried again on the next call', async () => {
  const { store, touches } = stub({ touchFails: true });
  const errors: unknown[] = [];
  let now = 1_000_000;
  const who = principals(store, { clock: () => now, onTouchError: (e) => errors.push(e) });
  assert.ok(await who(claims('c1')));
  await settle();
  assert.equal(errors.length, 1);
  now += 1000;
  assert.ok(await who(claims('c1')));
  await settle();
  assert.equal(touches.length, 2, 'retried, since the first write failed');
  assert.equal(errors.length, 2);
});

test('"last used" is written at most once a minute per agent', async () => {
  const { store, touches } = stub();
  let now = 1_000_000;
  const who = principals(store, { clock: () => now });
  await who(claims('c1'));
  now += 30_000;
  await who(claims('c1'));
  now += 31_000;
  await who(claims('c1'));
  await settle();
  assert.equal(touches.length, 2);
});
