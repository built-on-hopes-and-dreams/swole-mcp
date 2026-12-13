/// <reference types="node" />
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createTypingBuffer } from './typingBuffer';

type Doc = Record<string, number>;
const setter = (k: string, v: number) => (d: Doc) => ({ ...d, [k]: v });

test('keeps only the latest edit per field and applies once on commit', () => {
  let doc: Doc = {};
  let applies = 0;
  const b = createTypingBuffer<Doc>((fns) => {
    applies++;
    doc = fns.reduce((acc, fn) => fn(acc), doc);
  }, 500);
  b.type('reps', setter('reps', 1));
  b.type('reps', setter('reps', 12));
  b.type('kg', setter('kg', 80));
  assert.deepEqual(doc, {}); // nothing applied while typing
  b.commit();
  assert.deepEqual(doc, { reps: 12, kg: 80 });
  assert.equal(applies, 1);
  b.commit(); // nothing pending: no extra update
  assert.equal(applies, 1);
});

test('commits by itself after typing pauses', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let doc: Doc = {};
    const b = createTypingBuffer<Doc>((fns) => (doc = fns.reduce((acc, fn) => fn(acc), doc)), 500);
    b.type('reps', setter('reps', 1));
    mock.timers.tick(400);
    b.type('reps', setter('reps', 10)); // still typing: the pause restarts
    mock.timers.tick(400);
    assert.deepEqual(doc, {});
    mock.timers.tick(100);
    assert.deepEqual(doc, { reps: 10 });
  } finally {
    mock.timers.reset();
  }
});
