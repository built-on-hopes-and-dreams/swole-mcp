import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expoPushSender, type PushMessage } from './push.js';

const message = (to: string): PushMessage => ({ to, title: 'Swole', body: 'Ines cheered you', channelId: 'social', data: { path: '/social/activity' } });

test('a token Expo calls gone is given back; any other refusal is logged by its name alone', async () => {
  const logged: string[] = [];
  const answer = { data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', message: 'about ExponentPushToken[c]', details: { error: 'InvalidCredentials' } }] };
  const send = expoPushSender(async () => new Response(JSON.stringify(answer)), undefined, (m) => logged.push(m));
  assert.deepEqual(await send([message('a'), message('b'), message('c')]), { deadTokens: ['b'] });
  assert.deepEqual(logged, ['Expo refused a push: InvalidCredentials']);
});
