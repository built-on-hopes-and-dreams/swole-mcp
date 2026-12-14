import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_EXERCISE_KINDS,
  customExerciseSchema,
  customKindOf,
  exerciseFromCatalogSource,
  pickFromShares,
  sharesFromPick,
} from './exercises.ts';

test('catalogue source rows map to exercise documents', () => {
  const bench = exerciseFromCatalogSource({
    id: 'cat-bench', name: 'Bench', muscles: [{ slug: 'mid-chest', share: 1 }], categories: ['strength'], equipment: ['barbell'],
    movementPattern: 'horizontal-press', metrics: [{ key: 'weight', kind: 'mass' }, { key: 'reps', kind: 'count' }],
    setTypes: ['warmup', 'main'], defaultSetCount: 3, defaultValues: { weight: 50, reps: 8 },
  });
  assert.deepEqual([bench.metrics, bench.defaults, bench.bodyFraction], [['load', 'reps'], { load: 50, reps: 8 }, 0]);
  const pushup = exerciseFromCatalogSource({
    id: 'cat-pushup', name: 'Push-up', muscles: [], loadFraction: 0.64, categories: [], equipment: ['bodyweight'],
    movementPattern: 'horizontal-press', metrics: [{ key: 'reps', kind: 'count' }, { key: 'incline', kind: 'angle' }],
    setTypes: ['main'], defaultSetCount: 3, defaultValues: { reps: 12 },
  });
  assert.deepEqual([pushup.metrics, pushup.defaults], [['added_load', 'reps'], { added_load: 0, reps: 12 }]);
});

test('muscle pick ↔ shares: primary counts double and shares sum to one', () => {
  const shares = sharesFromPick(['chest', 'triceps'], ['shoulders', 'chest']);
  assert.deepEqual(shares.map((s) => s.slug), ['chest', 'triceps', 'shoulders']);
  assert.equal(Math.round(shares.reduce((s, x) => s + x.share, 0) * 1000), 1000);
  assert.deepEqual(pickFromShares(shares), { primary: ['chest', 'triceps'], secondary: ['shoulders'] });
  assert.deepEqual(sharesFromPick([], []), []);
});

test('every custom exercise kind round-trips and validates', () => {
  for (const k of CUSTOM_EXERCISE_KINDS) {
    const doc = customExerciseSchema.parse({
      id: '22222222-2222-4222-8222-222222222222', name: k.label, metrics: k.metrics, bodyFraction: k.bodyFraction,
      defaults: k.defaults, updatedAt: '2026-12-01T10:00:00.000Z',
    });
    assert.equal(customKindOf(doc), k.id);
  }
  assert.throws(() => customExerciseSchema.parse({ id: 'cat-x', name: 'x', metrics: ['reps'], updatedAt: '2026-12-01T10:00:00.000Z' }));
});
