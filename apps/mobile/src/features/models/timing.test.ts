import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_RUNS, createTimingStore, formatMs, median, timed, timingLine } from './timing';

test('median takes the middle value, or the mean of the two middle values', () => {
  assert.equal(median([]), null);
  assert.equal(median([30, 10, 20]), 20);
  assert.equal(median([40, 10, 30, 20]), 25);
});

test('milliseconds read as ms under a second, then as seconds', () => {
  assert.equal(formatMs(38.4), '38 ms');
  assert.equal(formatMs(999.4), '999 ms');
  assert.equal(formatMs(2340), '2.3 s');
});

test('no line before the model has loaded', () => {
  assert.equal(timingLine('meaning', { loadMs: null, runs: [{ ms: 10 }] }), null);
});

test('meaning: load time, then the middle embedding time of the runs kept', () => {
  assert.equal(timingLine('meaning', { loadMs: 1200, runs: [] }), 'Loaded in 1.2 s, nothing embedded yet.');
  assert.equal(
    timingLine('meaning', { loadMs: 850, runs: [{ ms: 40 }, { ms: 31 }, { ms: 52 }] }),
    'Loaded in 850 ms, one embedding takes 40 ms (middle of the last 3; a search makes one).',
  );
});

test('assistant: answer time, first token and the token rate after it', () => {
  assert.equal(timingLine('assistant', { loadMs: 4100, runs: [] }), 'Loaded in 4.1 s, no answers timed yet.');
  // 21 tokens over 2.4 s with the first at 0.4 s: 20 more tokens in 2 s.
  const runs = [
    { ms: 2400, firstTokenMs: 400, tokens: 21 },
    { ms: 2400, firstTokenMs: 400, tokens: 21 },
  ];
  assert.equal(
    timingLine('assistant', { loadMs: 4100, runs }),
    'Loaded in 4.1 s, an answer takes 2.4 s (middle of the last 2), first token after 400 ms, 10.0 tokens a second.',
  );
  // An answer of one token, or none, gives no rate.
  assert.equal(
    timingLine('assistant', { loadMs: 4100, runs: [{ ms: 500, firstTokenMs: 480, tokens: 1 }, { ms: 300, tokens: 0 }] }),
    'Loaded in 4.1 s, an answer takes 400 ms (middle of the last 2), first token after 480 ms.',
  );
});

test('the store keeps the newest runs per model and tells listeners', () => {
  const store = createTimingStore();
  let told = 0;
  const off = store.subscribe(() => (told += 1));
  store.recordLoad('meaning', 900);
  for (let i = 1; i <= KEEP_RUNS + 5; i++) store.recordRun('meaning', { ms: i });
  assert.equal(store.get('meaning').loadMs, 900);
  assert.equal(store.get('meaning').runs.length, KEEP_RUNS);
  assert.equal(store.get('meaning').runs[0].ms, 6);
  assert.deepEqual(store.get('assistant'), { loadMs: null, runs: [] });
  assert.equal(told, KEEP_RUNS + 6);
  // A new load keeps the runs; the same object comes back until something changes (useSyncExternalStore).
  store.recordLoad('meaning', 700);
  assert.equal(store.get('meaning').runs.length, KEEP_RUNS);
  assert.equal(store.get('meaning'), store.get('meaning'));
  // Removing the files clears that model's times, once.
  store.clear('meaning');
  store.clear('meaning');
  assert.deepEqual(store.get('meaning'), { loadMs: null, runs: [] });
  assert.equal(told, KEEP_RUNS + 8);
  off();
  store.recordRun('meaning', { ms: 1 });
  assert.equal(told, KEEP_RUNS + 8);
});

test('timed reports the time only when the work succeeds', async () => {
  const seen: number[] = [];
  assert.equal(await timed(async () => 'v', (ms) => seen.push(ms)), 'v');
  assert.equal(seen.length, 1);
  assert.ok(seen[0] >= 0);
  await assert.rejects(timed(async () => Promise.reject(new Error('no')), (ms) => seen.push(ms)));
  assert.equal(seen.length, 1);
});
