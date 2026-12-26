import { test } from 'node:test';
import assert from 'node:assert/strict';
import { muscleAllocationSchema, type MuscleAllocation } from '@swole/shared';
import { effortOf, effortProblem, fitEffort, percentsOf, sharesOf, typeEffort, withMuscles } from './effort';

const BENCH: MuscleAllocation = [
  { slug: 'mid-chest', share: 0.28 }, { slug: 'lower-chest', share: 0.18 }, { slug: 'upper-chest', share: 0.12 }, { slug: 'triceps-lateral-head', share: 0.12 },
  { slug: 'triceps-long-head', share: 0.1 }, { slug: 'triceps-medial-head', share: 0.06 }, { slug: 'front-delt', share: 0.1 }, { slug: 'serratus-anterior', share: 0.04 },
];
const shown = (rows: ReturnType<typeof effortOf>) => rows.map((r, i) => `${r.slug} ${percentsOf(rows)[i]}`);
const valid = (rows: ReturnType<typeof effortOf>) => muscleAllocationSchema.parse(sharesOf(rows));

test('muscles added one by one share the work evenly', () => {
  let rows = withMuscles([], ['chest']);
  assert.deepEqual(shown(rows), ['chest 100']);
  rows = withMuscles(rows, ['chest', 'triceps']);
  assert.deepEqual(shown(rows), ['chest 50', 'triceps 50']);
  rows = withMuscles(rows, ['chest', 'triceps', 'shoulders']);
  assert.deepEqual(percentsOf(rows).sort(), [33, 33, 34]);
  valid(rows);
});

test('a typed percentage holds and the others share the rest in their proportions', () => {
  let rows = withMuscles([], ['chest', 'triceps', 'shoulders']);
  // Key by key, as the keypad reports it.
  rows = typeEffort(typeEffort(rows, 'chest', 6), 'chest', 60);
  assert.deepEqual(shown(rows), ['chest 60', 'triceps 20', 'shoulders 20']);
  rows = typeEffort(rows, 'triceps', 30);
  assert.deepEqual(shown(rows), ['chest 60', 'triceps 30', 'shoulders 10']);
  assert.deepEqual(valid(rows), [{ slug: 'chest', share: 0.6 }, { slug: 'triceps', share: 0.3 }, { slug: 'shoulders', share: 0.1 }]);
  // All typed: the one typed longest ago gives way.
  assert.deepEqual(shown(typeEffort(rows, 'shoulders', 20)), ['chest 50', 'triceps 30', 'shoulders 20']);
  assert.deepEqual(shown(typeEffort(rows, 'chest', null)), ['chest 35', 'triceps 30', 'shoulders 35']);
});

test('two muscles always make 100 together; too much typed is said and can be made to fit', () => {
  let two = withMuscles([], ['chest', 'triceps']);
  two = typeEffort(typeEffort(two, 'chest', 70), 'triceps', 45);
  assert.deepEqual(shown(two), ['chest 55', 'triceps 45']);
  assert.deepEqual(shown(typeEffort(two, 'chest', 150)), ['chest 99', 'triceps 1'], 'the other keeps some');
  assert.equal(typeEffort(two, 'lats', 40).length, 2, 'a row that is gone stays gone');
  let three = withMuscles([], ['chest', 'triceps', 'shoulders']);
  three = typeEffort(typeEffort(three, 'chest', 80), 'triceps', 60);
  assert.equal(effortProblem(three), 'Together they make 141%, not 100%');
  const fit = fitEffort(three);
  assert.equal(effortProblem(fit), null);
  assert.deepEqual(shown(fit), ['chest 57', 'triceps 42', 'shoulders 1']);
  valid(fit);
  assert.equal(effortProblem([]), 'Add at least one muscle');
});

test('a library exercise with many muscles shows its groups and keeps its exact shares', () => {
  const rows = effortOf(BENCH);
  assert.deepEqual(shown(rows), ['chest 62', 'triceps 28', 'front-delt 10']);
  // In the order the store reads them: by share, then name. So saving a new name writes no muscles.
  const stored = [...BENCH].sort((x, y) => y.share - x.share || x.slug.localeCompare(y.slug));
  assert.deepEqual(sharesOf(effortOf(stored)), stored, 'untouched, nothing changes');
  const more = valid(typeEffort(rows, 'chest', 80));
  const chest = more.filter((m) => m.slug.endsWith('chest') || m.slug === 'serratus-anterior');
  assert.ok(Math.abs(chest.reduce((s, m) => s + m.share, 0) - 0.8) < 0.003);
  assert.ok(chest.find((m) => m.slug === 'mid-chest')!.share > chest.find((m) => m.slug === 'upper-chest')!.share * 2, 'inside the group as before');
  valid(withMuscles(typeEffort(rows, 'chest', 80), ['chest', 'triceps', 'front-delt', 'abs']));
});

test('every split of the form can be stored', () => {
  const slugs = ['chest', 'triceps', 'shoulders', 'abs', 'lats', 'quads', 'glutes'] as const;
  for (let n = 1; n <= slugs.length; n++)
    for (const p of [1, 7, 33, 50, 93]) {
      const rows = typeEffort(withMuscles([], slugs.slice(0, n)), 'chest', p);
      if (effortProblem(rows) === null) valid(rows);
      valid(fitEffort(rows));
      assert.equal(effortProblem(fitEffort(rows)), null);
    }
});
