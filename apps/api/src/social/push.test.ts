import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expoPushSender, expoReceipts, type PushMessage } from './push.js';

const message = (to: string): PushMessage => ({ to, title: 'Swole', body: 'Ines cheered you', channelId: 'social', data: { path: '/social/activity' } });

test('a token Expo calls gone is given back; any other refusal is logged by its name alone', async () => {
  const logged: string[] = [];
  const answer = { data: [{ status: 'ok', id: 't-a' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', message: 'about ExponentPushToken[c]', details: { error: 'InvalidCredentials' } }] };
  const send = expoPushSender(async () => new Response(JSON.stringify(answer)), undefined, (m) => logged.push(m));
  assert.deepEqual(await send([message('a'), message('b'), message('c')]), { deadTokens: ['b'], tickets: [{ id: 't-a', token: 'a' }] });
  assert.deepEqual(logged, ['Expo refused a push: InvalidCredentials']);
});

test("a missing Firebase key, which Expo tells only in a receipt, is in the log by its name; no token or word of the message is", async () => {
  const logged: string[] = [];
  const answer = { data: { 1: { status: 'ok' }, 2: { status: 'error', message: 'about ExponentPushToken[b]', details: { error: 'InvalidCredentials' } }, 3: { status: 'error', details: { error: 'DeviceNotRegistered' } } } };
  const read = expoReceipts(async () => new Response(JSON.stringify(answer)), undefined, (m) => logged.push(m));
  const ticket = (id: string) => ({ id, token: `ExponentPushToken[${id}]` });
  assert.deepEqual(await read(['1', '2', '3', '4'].map(ticket)), { waiting: [ticket('4')], deadTokens: ['ExponentPushToken[3]'] });
  assert.deepEqual(logged, ["A push did not reach the phone's own service: InvalidCredentials", "1 push reached the phone's own service"]);
});
