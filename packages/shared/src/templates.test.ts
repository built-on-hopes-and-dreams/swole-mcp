import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applyPlan, copyTemplate, templateChanges, templateFromPlan, templateSchema, uniqueTemplateName, workoutFromTemplate, type Template } from './templates.ts';
import { headlineStat, WORKOUT_STATS, workoutSchema, type Workout } from './workout.ts';

const now = '2026-12-14T10:00:00.000Z';
const later = '2026-12-14T11:00:00.000Z';
const set = (values: Record<string, number>, restSec: number | null = 90) => ({ id: randomUUID(), type: 'main' as const, values, restSec, note: '', doneAt: null });

const tpl: Template = {
  id: randomUUID(),
  name: 'Push',
  note: 'Chest day',
  createdAt: now,
  updatedAt: now,
  exercises: [
    { id: randomUUID(), exerciseId: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], setTypes: ['warmup', 'main'], display: {}, note: '', sets: [set({ load: 60, reps: 8 }), set({ load: 60, reps: 8 })] },
    { id: randomUUID(), exerciseId: 'cat-ohp', name: 'OHP', metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: 'Belt', sets: [set({ load: 40, reps: 8 })] },
  ],
};

const start = (t: Template) => workoutFromTemplate(t, { id: randomUUID(), now });

test('template validates; a started workout keeps its ids and validates', () => {
  assert.ok(templateSchema.safeParse(tpl).success);
  const w = start(tpl);
  assert.ok(workoutSchema.safeParse(w).success);
  assert.equal(w.templateId, tpl.id);
  assert.equal(w.templateUpdatedAt, tpl.updatedAt);
  assert.deepEqual(w.exercises.map((e) => e.id), tpl.exercises.map((e) => e.id));
  assert.deepEqual(w.exercises[0]!.sets.map((s) => s.id), tpl.exercises[0]!.sets.map((s) => s.id));
});

test('a workout done exactly as planned, or with sets skipped, changes nothing', () => {
  const w = start(tpl);
  w.exercises[0]!.sets[0]!.doneAt = later; // the other set skipped
  assert.deepEqual(templateChanges(w, tpl), []);
});

test('changes: more weight, an extra set, a swap, a removal, a new exercise, a new rest, a reorder', () => {
  const w = start(tpl);
  const bench = w.exercises[0]!;
  bench.sets.forEach((s) => (s.values.load = 62.5));
  bench.sets.push(set({ load: 62.5, reps: 8 }));
  bench.sets[0]!.restSec = 120;
  bench.note = 'Pause first rep';
  w.exercises[1] = { ...w.exercises[1]!, exerciseId: 'cat-db-press', name: 'DB press' };
  w.exercises.push({ id: randomUUID(), exerciseId: 'cat-dip', name: 'Dip', metrics: ['reps'], setTypes: ['main'], display: {}, note: '', sets: [set({ reps: 10 })] });
  const kinds = templateChanges(w, tpl).map((c) => c.kind);
  assert.deepEqual(kinds, ['swapped', 'added', 'sets', 'values', 'rest', 'note']);
  const values = templateChanges(w, tpl).find((c) => c.kind === 'values');
  assert.deepEqual(values && values.kind === 'values' ? [values.metric, values.from, values.to] : null, ['load', [60, 60], [62.5, 62.5]]);

  const moved = start(tpl);
  moved.exercises.reverse();
  assert.deepEqual(templateChanges(moved, tpl).map((c) => c.kind), ['order']);

  const removed = start(tpl);
  removed.exercises.pop();
  assert.deepEqual(templateChanges(removed, tpl), [{ kind: 'removed', exercise: 'OHP' }]);
});

test('applying the plan rewrites the template and then shows no changes; set notes stay the template’s', () => {
  const withNote: Template = structuredClone(tpl);
  withNote.exercises[0]!.sets[0]!.note = 'Pause';
  const w = start(withNote);
  w.exercises[0]!.sets[0]!.values.reps = 10;
  w.exercises[0]!.sets[0]!.note = 'Felt easy';
  w.exercises[0]!.sets[0]!.doneAt = later;
  const next = applyPlan(withNote, w, later);
  assert.ok(templateSchema.safeParse(next).success);
  assert.equal(next.updatedAt, later);
  assert.equal(next.exercises[0]!.sets[0]!.values.reps, 10);
  assert.equal(next.exercises[0]!.sets[0]!.note, 'Pause');
  assert.equal(next.exercises[0]!.sets[0]!.doneAt, null);
  assert.deepEqual(templateChanges(w, next), []);
});

test('a blank workout saved as a template links by the same ids', () => {
  const w = start(tpl);
  const made = templateFromPlan(w, { id: randomUUID(), name: '  Mine ', now: later });
  assert.equal(made.name, 'Mine');
  assert.ok(templateSchema.safeParse(made).success);
  assert.deepEqual(templateChanges(w, made), []);
});

test('copies get fresh ids; names stay unique', () => {
  const copy = copyTemplate(tpl, { id: randomUUID(), name: 'Push 2', now: later, uuid: randomUUID });
  assert.notEqual(copy.exercises[0]!.id, tpl.exercises[0]!.id);
  assert.notEqual(copy.exercises[0]!.sets[0]!.id, tpl.exercises[0]!.sets[0]!.id);
  const list = [{ id: 'a', name: 'Push' }, { id: 'b', name: 'push 2' }];
  assert.equal(uniqueTemplateName('push', list), 'push 3');
  assert.equal(uniqueTemplateName('Push', list, 'a'), 'Push');
  assert.equal(uniqueTemplateName('Pull', list), 'Pull');
  assert.equal(uniqueTemplateName('  ', list), 'Template');
});

test('starting follows the exercise’s current columns', () => {
  const w = workoutFromTemplate(tpl, {
    id: randomUUID(),
    now,
    resolve: (id) => (id === 'cat-bench' ? { name: 'Bench Press', metrics: ['load', 'reps', 'duration'], setTypes: ['main'], defaults: { duration: 30 } } : undefined),
  });
  assert.equal(w.exercises[0]!.name, 'Bench Press');
  assert.deepEqual(w.exercises[0]!.sets[0]!.values, { load: 60, reps: 8, duration: 30 });
  assert.equal(w.exercises[1]!.name, 'OHP');
});

test('headline: a sled push with weight and distance leads with distance', () => {
  const w: Workout = start(tpl);
  w.exercises = [{ id: randomUUID(), exerciseId: 'sled', name: 'Sled', metrics: ['added_load', 'distance'], setTypes: ['main'], display: {}, note: '', sets: [{ ...set({ added_load: 40, distance: 20 }), doneAt: later }] }];
  const values = Object.fromEntries(WORKOUT_STATS.map((s) => [s.id, s.compute(w, { facts: () => undefined, bodyMassKg: null })])) as Parameters<typeof headlineStat>[0];
  assert.equal(values.volume, 0);
  assert.equal(values.distance, 20);
  assert.equal(headlineStat(values), 'distance');
});

test('a column the library added since is not a change; a unit switch is', () => {
  const w = workoutFromTemplate(tpl, {
    id: randomUUID(),
    now,
    resolve: (id) => (id === 'cat-bench' ? { name: 'Bench', metrics: ['load', 'reps', 'level'], setTypes: ['warmup', 'main'], defaults: { level: 8 } } : undefined),
  });
  assert.deepEqual(templateChanges(w, tpl), []);
  w.exercises[1]!.display = { load: 'lb' };
  assert.deepEqual(templateChanges(w, tpl), [{ kind: 'unit', exercise: 'OHP', metric: 'load', from: null, to: 'lb' }]);
});

test('a long name keeps all its letters until it needs a number', () => {
  const long = 'x'.repeat(80);
  assert.equal(uniqueTemplateName(long, []), long);
  const next = uniqueTemplateName(long, [{ id: 'a', name: long }]);
  assert.ok(next.length <= 80 && next.endsWith(' 2'));
});
