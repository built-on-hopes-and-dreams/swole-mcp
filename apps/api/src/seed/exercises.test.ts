import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isMuscleSlug } from '@swole/shared';

const catalog = JSON.parse(
  readFileSync(new URL('../../../../data/exercises/exercises.json', import.meta.url), 'utf8'),
) as { exerciseCount: number; exercises: { id: string; muscles: { slug: string; share: number }[] }[] };

test('exercise catalog is consistent with the muscle taxonomy', () => {
  assert.equal(catalog.exercises.length, catalog.exerciseCount);
  const ids = new Set<string>();
  for (const ex of catalog.exercises) {
    assert.ok(!ids.has(ex.id), `duplicate id ${ex.id}`);
    ids.add(ex.id);
    for (const m of ex.muscles) assert.ok(isMuscleSlug(m.slug), `${ex.id}: unknown muscle ${m.slug}`);
    const sum = ex.muscles.reduce((s, m) => s + m.share, 0);
    assert.ok(Math.abs(sum - 1) < 0.01, `${ex.id}: shares sum to ${sum}`);
  }
});
