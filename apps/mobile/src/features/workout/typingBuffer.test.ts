/// <reference types="node" />
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createTypingBuffer } from './typingBuffer';

type Doc = Record<string, number>;
const setter = (k: string, v: number) => (d: Doc) => ({ ...d, [k]: v });

test('keeps only the latest edit per field and applies once on commit', () => {
  let doc: Doc = {};
  let applies = 0;
  const b = createTypingBuffer<Doc>({ apply: (run) => (applies++, (doc = run(doc))), idleMs: 500 });
  b.type('reps', setter('reps', 1));
  b.type('reps', setter('reps', 12));
  b.type('kg', setter('kg', 80));
  assert.deepEqual(doc, {}); // nothing applied while typing
  assert.deepEqual(b.preview(doc), { reps: 12, kg: 80 });
  b.commit();
  assert.deepEqual(doc, { reps: 12, kg: 80 });
  assert.equal(applies, 1);
  b.commit(); // nothing pending: no extra update
  assert.equal(applies, 1);
});

test('a pause previews the result for saving but applies nothing', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const doc: Doc = {};
    let saved: Doc | null = null;
    let applies = 0;
    const b = createTypingBuffer<Doc>({ apply: () => applies++, onIdle: (run) => (saved = run(doc)), idleMs: 500 });
    b.type('reps', setter('reps', 1));
    mock.timers.tick(400);
    b.type('reps', setter('reps', 10)); // still typing: the pause restarts
    mock.timers.tick(400);
    assert.equal(saved, null);
    mock.timers.tick(100);
    assert.deepEqual(saved, { reps: 10 });
    assert.equal(applies, 0);
    assert.equal(b.size, 1); // still pending until a commit
  } finally {
    mock.timers.reset();
  }
});
