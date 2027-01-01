import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { librarySearchesSchema } from '@swole/shared';
import { SEARCHES, labelled, learnSame, report } from './searches.ts';

const searches = librarySearchesSchema.parse(JSON.parse(readFileSync(SEARCHES, 'utf8')));

test('searches nothing was fitted on: a right exercise first for 85 in 100, among the first three for 93', () => {
  const r = report(searches, 'test');
  assert.ok(r.first / r.of >= 0.85 && r.top3 / r.of >= 0.93, JSON.stringify(r));
});

test('the set that measures shares no search with the set that fits', () => {
  const fit = new Set(labelled('fit').map((s) => s.q.toLowerCase().trim()));
  assert.deepEqual(labelled('test').filter((s) => fit.has(s.q.toLowerCase().trim())), []);
});

test('words that stand for each other are learned from pairs of titles', () => {
  const titles = new Map(['press', 'row', 'curl', 'fly'].map((w) => [w, [`incline dumbbell ${w}`, `incline db ${w}`, `${w} thing`]]));
  const same = learnSame(titles);
  assert.deepEqual(same.db, ['dumbbell']);
  assert.deepEqual(same.dumbbell, ['db']);
  assert.equal(same.press, undefined);
});
