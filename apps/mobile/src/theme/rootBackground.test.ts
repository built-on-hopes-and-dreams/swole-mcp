// Smoke test 2 (ADR 0059): after Back sent the app to the launcher, setBackgroundColorAsync rejected
// ("activity no longer available") and the rejection went unhandled (ThemeProvider dropped it with
// `void`). The colour is now set while the app is active, and a failure is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followRootBackground, type AppStateLike } from './rootBackground';

function appState(currentState: string) {
  const listeners = new Set<(s: string) => void>();
  const s: AppStateLike & { go: (next: string) => void; listeners: Set<(s: string) => void> } = {
    currentState,
    listeners,
    addEventListener: (_type, fn) => {
      listeners.add(fn);
      return { remove: () => void listeners.delete(fn) };
    },
    go: (next) => {
      s.currentState = next;
      for (const fn of [...listeners]) fn(next);
    },
  };
  return s;
}

test('active: the colour is set at once', () => {
  const set: string[] = [];
  followRootBackground('#08090B', { appState: appState('active'), set: async (c) => void set.push(c), report: (e) => assert.fail(String(e)) });
  assert.deepEqual(set, ['#08090B']);
});

test('mounted before the Activity is resumed (relaunch after Back): nothing is set until the app is active, then once', () => {
  const set: string[] = [];
  const s = appState('background');
  followRootBackground('#08090B', { appState: s, set: async (c) => void set.push(c), report: (e) => assert.fail(String(e)) });
  assert.deepEqual(set, []);
  s.go('inactive');
  assert.deepEqual(set, []);
  s.go('active');
  s.go('background');
  s.go('active');
  assert.deepEqual(set, ['#08090B']);
  assert.equal(s.listeners.size, 0);
});

test('unmounted before the app was active: nothing is set and nothing is left listening', () => {
  const s = appState('background');
  const stop = followRootBackground('#08090B', { appState: s, set: async () => assert.fail('set'), report: (e) => assert.fail(String(e)) });
  stop();
  s.go('active');
  assert.equal(s.listeners.size, 0);
});

test('a failure while active is reported, never left as an unhandled rejection', async () => {
  const reported: unknown[] = [];
  const err = new Error('The current activity is no longer available');
  followRootBackground('#08090B', { appState: appState('active'), set: () => Promise.reject(err), report: (e) => reported.push(e) });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(reported, [err]);
});
