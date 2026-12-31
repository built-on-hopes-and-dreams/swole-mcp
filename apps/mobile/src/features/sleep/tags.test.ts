import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setByApp, tagChange } from './tags';

const added = (...ids: string[]) => ids.map((tagId) => ({ tagId, state: 'added' as const }));
const removed = (...ids: string[]) => ids.map((tagId) => ({ tagId, state: 'removed' as const }));

test('a tag the app set stays its own, comes off by name, and comes back when ticked again', () => {
  assert.deepEqual(tagChange(['alcohol'], [], ['alcohol', 'stress']), { tags: ['stress'] });
  assert.deepEqual(tagChange(['alcohol', 'stress'], added('stress'), ['stress']), { tags: ['stress'], removeTags: ['alcohol'] });
  assert.deepEqual(tagChange(['stress'], [...added('stress'), ...removed('alcohol')], ['stress', 'alcohol']), { tags: ['stress', 'alcohol'] });
});

test('an automatic tag added by hand survives the next change and is not said to come from the log', () => {
  const stored = added('late_meal');
  assert.deepEqual(tagChange(['late_meal'], stored, ['late_meal', 'travel']), { tags: ['late_meal', 'travel'] });
  assert.deepEqual([...setByApp(['late_meal', 'alcohol'], stored)], ['alcohol']);
});
