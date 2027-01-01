import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, type ChatMessage, type Exercise } from '@swole/shared';
import type { LibraryExercise } from './library';
import { askCustomExercise, nearestSameKind, type Assistant } from './assistant';
import type { Embedder, MeaningIndex } from './meaning';

const lib = (id: string, over: Partial<Exercise> = {}, custom = false): LibraryExercise => ({
  ...exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over }),
  custom,
  deleted: false,
  changedAt: null,
});
const answering = (raw: string): Assistant & { asked: ChatMessage[][] } => {
  const asked: ChatMessage[][] = [];
  return { model: 'fake', asked, generate: async (m) => (asked.push(m), raw) };
};
/** An index that scores by a fixed table, whatever the query. */
const indexOf = (scores: Record<string, number>): MeaningIndex => ({ size: Object.keys(scores).length, scores: () => new Map(Object.entries(scores)) });
const embedder: Embedder = { model: 'm', embed: async () => new Float32Array(384) };

test('nearest same kind: same pattern, all the equipment, best meaning, catalogue only', () => {
  const items = [
    lib('db-bench', { movementPattern: 'horizontal-press', equipment: ['dumbbell', 'bench'] }),
    lib('bb-bench', { movementPattern: 'horizontal-press', equipment: ['barbell', 'bench'] }),
    lib('db-fly', { movementPattern: 'chest-fly', equipment: ['dumbbell', 'bench'] }),
    lib('mine', { movementPattern: 'horizontal-press', equipment: ['dumbbell'] }, true),
  ];
  const index = indexOf({ 'db-bench': 0.6, 'bb-bench': 0.9, 'db-fly': 0.95, mine: 0.99 });
  assert.equal(nearestSameKind(items, index, [], 'horizontal-press', ['dumbbell'])?.id, 'db-bench');
  assert.equal(nearestSameKind(items, index, [], 'horizontal-press', [])?.id, 'bb-bench');
  assert.equal(nearestSameKind(items, index, [], 'vertical-pull', []), undefined);
});

test('form fill: the model gives kind and logs; muscles are copied from the nearest exercise', async () => {
  const near = lib('db-bench', { movementPattern: 'horizontal-press', equipment: ['dumbbell'], muscles: [{ slug: 'chest', share: 0.7 }, { slug: 'triceps', share: 0.3 }] });
  const a = answering(JSON.stringify({ equipment: ['dumbbell'], categories: ['strength'], movementPattern: 'horizontal-press', metrics: ['load', 'reps'] }));
  const s = await askCustomExercise(a, 'Floor DB press', { items: [near], index: indexOf({ 'db-bench': 0.8 }), embedder });
  assert.equal(s?.muscles?.from.id, 'db-bench');
  assert.deepEqual(s?.muscles?.shares, near.muscles);
  assert.deepEqual(s?.metrics, ['load', 'reps']);
  // No embedder or no match: the kind is still suggested, the muscles are left to the user.
  assert.equal((await askCustomExercise(a, 'x', { items: [near], index: indexOf({}), embedder: null }))?.muscles, null);
  assert.equal(await askCustomExercise(answering('{}'), 'x', { items: [], index: indexOf({}), embedder }), null);
});

test('the form job hands over fields as they are written', async () => {
  const full = '{"equipment": ["dumbbell"], "categories": ["strength"], "movementPattern": "squat", "metrics": ["load", "reps"]}';
  const streaming: Assistant = {
    model: 'fake',
    generate: async (_m, _s, _signal, onText) => {
      for (let i = 1; i <= full.length; i++) onText?.(full.slice(0, i));
      return full;
    },
  };
  const seen: string[][] = [];
  const s = await askCustomExercise(streaming, 'Goblet squat', { items: [], index: { size: 0, scores: () => new Map() }, embedder: null }, undefined, (f) =>
    seen.push(Object.keys(f)),
  );
  assert.deepEqual(seen, [['equipment'], ['equipment', 'categories'], ['equipment', 'categories', 'movementPattern'], ['equipment', 'categories', 'movementPattern', 'metrics']]);
  assert.equal(s?.movementPattern, 'squat');
});
