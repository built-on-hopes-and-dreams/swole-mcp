import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onlineManager } from '@tanstack/react-query';
import { networkIs, onReconnect } from './connection';

test('the connection is a new one when the phone is back online, and when it moves to another network without a moment offline', () => {
  let times = 0;
  const stop = onReconnect(() => times++);
  const hear = (s: { isConnected: boolean; type: string }) => {
    onlineManager.setOnline(s.isConnected);
    networkIs(s);
  };
  hear({ isConnected: true, type: 'WIFI' });
  hear({ isConnected: true, type: 'WIFI' });
  assert.equal(times, 0, 'the first word of it, and the same network again, are nothing new');
  hear({ isConnected: true, type: 'CELLULAR' });
  assert.equal(times, 1, 'from wifi to mobile data');
  hear({ isConnected: false, type: 'NONE' });
  assert.equal(times, 1);
  hear({ isConnected: true, type: 'WIFI' });
  assert.equal(times, 2, 'back online, told once');
  stop();
  hear({ isConnected: true, type: 'CELLULAR' });
  assert.equal(times, 2);
});
