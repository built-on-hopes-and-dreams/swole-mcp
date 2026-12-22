// The marks of deleted accounts (ADR 0058): each mark a new generation, and a mark ends only by its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createForgottenAccounts } from './forgottenAccounts';

const memory = () => {
  const stored = new Map<string, string>();
  return { getItemSync: (key: string) => stored.get(key) ?? null, setItemSync: (key: string, value: string) => void stored.set(key, value) };
};

test('marking an account marked already gives it a new generation; ending the older one leaves the mark', () => {
  const marks = createForgottenAccounts(memory());
  assert.equal(marks.generation('a'), null);
  marks.mark('a');
  const first = marks.generation('a')!;
  marks.mark('a'); // a 401 account_deleted while marked
  const second = marks.generation('a')!;
  assert.notEqual(second, first);
  assert.equal(marks.end('a', first), false);
  assert.deepEqual(marks.list(), ['a']);
  assert.equal(marks.end('a', second), true);
  assert.deepEqual(marks.list(), []);
});

test('a generation is never given twice, also after a mark ends, and the marks live in the store', () => {
  const store = memory();
  const marks = createForgottenAccounts(store);
  marks.mark('a');
  const first = marks.generation('a')!;
  marks.end('a', first);
  marks.mark('b');
  const again = createForgottenAccounts(store); // the next launch reads the same store
  again.mark('a');
  assert.notEqual(again.generation('a'), first, 'what began with the ended mark cannot end the new one');
  assert.equal(again.end('a', first), false);
  assert.deepEqual([...again.list()].sort(), ['a', 'b']);
});
