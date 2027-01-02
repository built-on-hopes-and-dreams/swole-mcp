// How well search does on the sets that nothing is trained or fitted on (ADR 0118): a change that makes it worse fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fittedOn, report } from './fit.ts';
import { measuredSearches, plainSearch } from './judged.ts';

const LEAST = {
  exercises: { names: { first: 0.93, top3: 0.96 }, meaning: { first: 0.78, top3: 0.88 } },
  foods: { names: { first: 0.9, top3: 0.95 }, meaning: { first: 0.55, top3: 0.72 } },
} as const;
for (const library of ['exercises', 'foods'] as const)
  test(`${library}: names and meanings nobody tuned on are still found`, () => {
    const r = report(library);
    for (const set of ['names', 'meaning'] as const) {
      const [got, least] = [r[set]!, LEAST[library][set]];
      assert.ok(got.first / got.of >= least.first && got.top3 / got.of >= least.top3, `${set}: ${JSON.stringify(got)}`);
      assert.ok(got.broke5 <= 0.05, `${set}: ${got.broke5} of the first five break what was asked`);
    }
  });

test('no search that measures is one that fits, and the training leaves the same ones out', () => {
  for (const library of ['exercises', 'foods'] as const) {
    const measured = measuredSearches(library);
    for (const [set, all] of Object.entries(fittedOn(library))) if (set !== 'slips') assert.deepEqual(all.filter((x) => measured.has(plainSearch(x.q))).map((x) => x.q), [], `${library} ${set}`);
  }
  const train = readFileSync('scripts/search/train.py', 'utf8');
  for (const held of ['intent-test.json', 'intent-test-2.json', 'data/exercises/searches/test.json', 'data/foods/searches-test.json']) assert.ok(train.includes(held), held);
});
