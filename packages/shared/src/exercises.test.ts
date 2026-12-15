import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BODY_SHARES,
  CUSTOM_METRICS,
  columnsFromPick,
  customExerciseSchema,
  droppedMetrics,
  exerciseFromCatalogSource,
  exercisePrefSchema,
  newUnitProblem,
  usableUnits,
  mainMuscleGroup,
  pickFromColumns,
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

test('custom columns: any mix of metrics, in a fixed order, and back again', () => {
  const lift = columnsFromPick({ metrics: ['reps', 'load'], body: 'none' });
  assert.deepEqual([lift.metrics, lift.bodyFraction, lift.defaults, lift.categories], [['load', 'reps'], 0, { reps: 10 }, ['strength']]);
  const pullup = columnsFromPick({ metrics: ['reps', 'assistance', 'load'], body: 'full' });
  assert.deepEqual([pullup.metrics, pullup.bodyFraction, pullup.defaults], [['added_load', 'assistance', 'reps'], 1, { added_load: 0, reps: 10 }]);
  assert.deepEqual(pullup.categories, ['strength', 'bodyweight']);
  // Assistance only means something when the body is lifted.
  assert.deepEqual(columnsFromPick({ metrics: ['assistance', 'reps'], body: 'none' }).metrics, ['reps']);
  // ...and the pick says so, so a save can refuse it instead of losing the column.
  assert.deepEqual(droppedMetrics({ metrics: ['assistance', 'reps'], body: 'none' }), ['assistance']);
  assert.deepEqual(droppedMetrics({ metrics: ['assistance', 'reps'], body: 'part' }), []);
  assert.deepEqual(droppedMetrics({ metrics: ['load', 'reps'], body: 'none' }), []);
  const plank = columnsFromPick({ metrics: ['duration'], body: 'none' });
  assert.deepEqual([plank.defaults, plank.categories], [{ duration: 30 }, ['isometric']]);
  const bike = columnsFromPick({ metrics: ['calories', 'duration', 'level', 'distance'], body: 'none' });
  assert.deepEqual([bike.metrics, bike.categories, bike.defaults], [['level', 'distance', 'duration', 'calories'], ['cardio'], {}]);
  assert.deepEqual(columnsFromPick({ metrics: [], body: 'part' }).metrics, []);

  // Every single column and every body share validates as a document and reads back as picked.
  for (const m of CUSTOM_METRICS) {
    for (const b of BODY_SHARES) {
      const cols = columnsFromPick({ metrics: [m, 'reps'], body: b.id });
      const doc = customExerciseSchema.parse({
        id: '22222222-2222-4222-8222-222222222222', name: 'x', ...cols, updatedAt: '2026-12-01T10:00:00.000Z',
      });
      const back = pickFromColumns(doc);
      assert.equal(back.body, b.id);
      assert.deepEqual(back.metrics, CUSTOM_METRICS.filter((x) => (x === m && (x !== 'assistance' || b.fraction > 0)) || x === 'reps'));
    }
  }
  assert.throws(() => customExerciseSchema.parse({ id: 'cat-x', name: 'x', metrics: ['reps'], updatedAt: '2026-12-01T10:00:00.000Z' }));
  assert.throws(() => customExerciseSchema.parse({ id: '22222222-2222-4222-8222-222222222222', name: 'x', metrics: [], updatedAt: '2026-12-01T10:00:00.000Z' }));
});

test('main muscle group is the group of the biggest single muscle', () => {
  // Pull-up: lats lead, though the biceps heads and brachialis add up to more.
  const pullup = [
    { slug: 'latissimus-dorsi', share: 0.35 },
    { slug: 'biceps-long-head', share: 0.18 },
    { slug: 'biceps-short-head', share: 0.12 },
    { slug: 'lower-trapezius', share: 0.1 },
    { slug: 'brachialis', share: 0.08 },
    { slug: 'infraspinatus', share: 0.07 },
    { slug: 'teres-major', share: 0.05 },
    { slug: 'brachioradialis', share: 0.05 },
  ];
  assert.equal(mainMuscleGroup(pullup), 'lats');
  assert.equal(mainMuscleGroup([]), null);
  // Your own exercises store whole groups: each competes as one, and a tie goes to the first pick.
  assert.equal(mainMuscleGroup(sharesFromPick(['chest'], ['triceps', 'shoulders'])), 'chest');
  assert.equal(mainMuscleGroup(sharesFromPick(['chest', 'triceps'], [])), 'chest');
  assert.equal(mainMuscleGroup(sharesFromPick(['quads', 'glutes'], [])), 'quads');
  assert.equal(mainMuscleGroup(sharesFromPick(['chest'], ['lats'])), 'chest');
});

test('custom columns: holds are isometric with or without weight; level is cardio', () => {
  assert.ok(columnsFromPick({ metrics: ['duration'], body: 'full' }).categories.includes('isometric'));
  assert.ok(columnsFromPick({ metrics: ['load', 'duration'], body: 'none' }).categories.includes('isometric'));
  assert.deepEqual(columnsFromPick({ metrics: ['level', 'duration'], body: 'none' }).categories, ['cardio']);
});

test('a saved unit that is no longer offered keeps the row readable and is skipped where units are used', () => {
  const stored = { exerciseId: 'cat-bench', favorite: true, note: 'Wide grip', units: { load: 'stone', distance: 'mi', gone_metric: 'x' }, restSec: 120, updatedAt: '2026-12-15T00:00:00.000Z' };
  const pref = exercisePrefSchema.parse(stored);
  // Nothing is dropped: the favourite, note, rest and every saved unit stay as stored.
  assert.deepEqual(pref, stored);
  assert.deepEqual(usableUnits(pref.units, ['load', 'reps']), {});
  assert.deepEqual(usableUnits({ load: 'lb', distance: 'mi' }, ['load', 'reps']), { load: 'lb' });
  assert.deepEqual(usableUnits({ load: 'lb', distance: 'mi' }, ['distance', 'duration']), { distance: 'mi' });
  // Only a new pick is checked: the old unit can stay beside a new one.
  assert.equal(newUnitProblem({ load: 'stone', distance: 'km' }, pref.units), null);
  assert.deepEqual(newUnitProblem({ load: 'km' }, pref.units), { metric: 'load', unit: 'km' });
  assert.deepEqual(newUnitProblem({ nope: 'kg' }), { metric: 'nope', unit: 'kg' });
});
