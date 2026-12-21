// The Attributions page's data (X-10): every catalogue food source and Open Food Facts with a
// licence, none of the user's own kinds; every reference set with its documents and value count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOOD_SOURCES } from './diet/vocab.ts';
import { NUTRIENT_REFERENCES, REFERENCE_SETS } from './db/references.gen.ts';
import { FOOD_ATTRIBUTIONS, referenceAttributions } from './attributions.ts';

test('every catalogue source and Open Food Facts, each with a licence; the user’s own data is not a dataset', () => {
  const ids = FOOD_ATTRIBUTIONS.map((a) => a.id);
  for (const s of FOOD_SOURCES) assert.equal(ids.includes(s.id), s.kind === 'catalogue' || s.id === 'off', s.id);
  assert.ok(FOOD_ATTRIBUTIONS.every((a) => a.licence.length > 0 && a.title.length > 0));
  assert.match(FOOD_ATTRIBUTIONS.find((a) => a.id === 'off')!.licence, /ODbL/);
});

test('every reference set, its documents from its own rows, its count', () => {
  const sets = referenceAttributions();
  assert.deepEqual(sets.map((s) => s.set), [...REFERENCE_SETS]);
  for (const s of sets) {
    const rows = NUTRIENT_REFERENCES.filter((r) => r.set === s.set);
    assert.equal(s.values, rows.length);
    assert.deepEqual(new Set(s.sources), new Set(rows.map((r) => r.source)));
  }
});
