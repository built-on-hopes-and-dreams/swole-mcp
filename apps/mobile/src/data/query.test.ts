// Read-only commands as live screen data: a query reads once, follows the tables it read, reads again
// when any of them changes (a command here, or rows another writer made), and keeps its answer for
// the next screen that asks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifestyleEngine } from '../../test/lifestyle-kit';
import { createQueryCache, queryKey } from './query';

const NOW = new Date('2026-12-19T16:00:00.000Z');

test('a query follows the tables it read and keeps its answer', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const cache = createQueryCache(engine);
  const input = { day: '2026-12-19' };
  const key = queryKey('get_day', input);
  let calls = 0;
  const stop = cache.subscribe(key, 'get_day', input, () => calls++);
  await engine.settled();
  await new Promise((r) => setTimeout(r, 0));
  const first = cache.get(key).data as { entries: unknown[] };
  assert.ok(first, 'read on subscribe');
  assert.equal(first.entries.length, 0);
  await engine.run('log_food', { at: '2026-12-19T13:05:00+05:30', items: [{ foodId: 'f-in-roti', amount: 80 }] });
  await new Promise((r) => setTimeout(r, 0));
  await engine.settled();
  await new Promise((r) => setTimeout(r, 0));
  const second = cache.get(key).data as { entries: { name: string }[] };
  assert.equal(second.entries.length, 1, 'read again after the command');
  assert.ok(calls >= 2);
  stop();
  // Kept with no screen on it; a change meanwhile is read when a screen asks again.
  await engine.run('log_water', { at: '2026-12-19T15:00:00+05:30', volumeM3: 0.00025 });
  assert.equal((cache.get(key).data as { waterM3: number }).waterM3, 0, 'not read while nobody shows it');
  const again = cache.subscribe(key, 'get_day', input, () => {});
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((cache.get(key).data as { waterM3: number }).waterM3, 0.00025);
  again();
});

test('a refusal is the answer, for the screen to explain', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const cache = createQueryCache(engine);
  const input = { day: '2026-12-19', phase: 'maintain', activityFactor: 1.55 };
  const key = queryKey('calculate_targets', input);
  const stop = cache.subscribe(key, 'calculate_targets', input, () => {});
  await new Promise((r) => setTimeout(r, 5));
  const s = cache.get(key);
  assert.equal(s.data, null);
  assert.equal(s.error?.code, 'invalid');
  assert.match(s.error!.message, /weigh-in/);
  stop();
});
