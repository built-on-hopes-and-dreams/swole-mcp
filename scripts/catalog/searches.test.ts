import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { librarySearchesSchema } from '../../apps/mobile/src/features/exercises/search.ts';
import { SEARCHES, staleSearches } from './searches.ts';

test('an exercise renamed since its searches were written, or new, needs them written', () => {
  const s = librarySearchesSchema.parse(JSON.parse(readFileSync(SEARCHES, 'utf8')));
  assert.deepEqual(staleSearches(s, [{ id: 'cat-plank', name: 'Another name', aliases: [] }, { id: 'new', name: 'New', aliases: [] }]), ['cat-plank', 'new']);
});
