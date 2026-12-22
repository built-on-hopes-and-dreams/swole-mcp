// A step that must follow work (a close, a rollback, a detach) never hides the work's failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finallyBoth, finallyBothAsync, undoOnFailure, undoOnFailureAsync } from './cleanup';

const work = new Error('the work failed');
const after = new Error('the step after failed');
const fail = (e: Error) => () => {
  throw e;
};

test('finallyBoth: after always runs; either failure is thrown, both as one AggregateError (work first)', async () => {
  const ran: string[] = [];
  assert.equal(finallyBoth(() => 1, () => void ran.push('after'), 'm'), 1);
  assert.throws(() => finallyBoth(fail(work), () => void ran.push('after'), 'm'), work);
  assert.throws(() => finallyBoth(() => 1, fail(after), 'm'), after);
  assert.throws(() => finallyBoth(fail(work), fail(after), 'both failed'), (e: unknown) => e instanceof AggregateError && e.message === 'both failed' && e.errors[0] === work && e.errors[1] === after);
  assert.deepEqual(ran, ['after', 'after']);
  await assert.rejects(finallyBothAsync(() => Promise.reject(work), () => Promise.reject(after), 'both failed'), (e: unknown) => e instanceof AggregateError && e.errors[0] === work && e.errors[1] === after);
  await assert.rejects(finallyBothAsync(() => Promise.resolve(1), () => Promise.reject(after), 'm'), after);
});

test('undoOnFailure: undo runs only when the work failed; both failures as one AggregateError', async () => {
  let undone = 0;
  assert.equal(undoOnFailure(() => 1, () => void undone++, 'm'), 1);
  assert.equal(undone, 0);
  assert.throws(() => undoOnFailure(fail(work), () => void undone++, 'm'), work);
  assert.equal(undone, 1);
  assert.throws(() => undoOnFailure(fail(work), fail(after), 'both'), (e: unknown) => e instanceof AggregateError && e.errors[0] === work && e.errors[1] === after);
  await assert.rejects(undoOnFailureAsync(() => Promise.reject(work), () => Promise.reject(after), 'both'), (e: unknown) => e instanceof AggregateError && e.errors[0] === work);
});
