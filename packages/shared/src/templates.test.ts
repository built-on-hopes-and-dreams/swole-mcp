import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT } from './set-types.ts';
import { randomUUID } from 'node:crypto';
import { applyPlan, copyTemplate, templateChanges, templateFromPlan, templateSchema, uniqueTemplateName, workoutFromTemplate, type Template } from './templates.ts';
import { blocksOf, takenOut, withSuperset, withoutExercise, withoutSuperset } from './supersets.ts';
import { headlineStat, WORKOUT_STATS, workoutSchema, type Workout } from './workout.ts';

const now = '2026-12-14T10:00:00.000Z';
const later = '2026-12-14T11:00:00.000Z';
const set = (values: Record<string, number>, restSec: number | null = 90) => ({ id: randomUUID(), type: 'main' as const, values, restSec, note: '', doneAt: null, templateSetId: null, turn: null });

const tpl: Template = {
  id: randomUUID(),
  name: 'Push',
  note: 'Chest day',
  createdAt: now,
  updatedAt: now,
  exercises: [
    { id: randomUUID(), exerciseId: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], setTypes: ['warmup', 'main'], display: {}, note: '', templateExerciseId: null, supersetId: null, progression: null, sets: [set({ load: 60, reps: 8 }), set({ load: 60, reps: 8 })] },
    { id: randomUUID(), exerciseId: 'cat-ohp', name: 'OHP', metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: 'Belt', templateExerciseId: null, supersetId: null, progression: null, sets: [set({ load: 40, reps: 8 })] },
  ],
};

const start = (t: Template) => workoutFromTemplate(t, { id: randomUUID(), now, uuid: randomUUID, templateVersion: '7' });

test('template validates; a started workout links each exercise and set to its plan and validates', () => {
  assert.ok(templateSchema.safeParse(tpl).success);
  const w = start(tpl);
  assert.ok(workoutSchema.safeParse(w).success);
  assert.equal(w.templateId, tpl.id);
  assert.equal(w.templateVersion, '7');
  assert.deepEqual(w.exercises.map((e) => e.templateExerciseId), tpl.exercises.map((e) => e.id));
  assert.deepEqual(w.exercises[0]!.sets.map((s) => s.templateSetId), tpl.exercises[0]!.sets.map((s) => s.id));
  assert.ok(w.exercises.every((e, i) => e.id !== tpl.exercises[i]!.id), 'its own ids: a template can start many workouts');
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
  w.exercises.push({ id: randomUUID(), exerciseId: 'cat-dip', name: 'Dip', metrics: ['reps'], setTypes: ['main'], display: {}, note: '', templateExerciseId: null, supersetId: null, progression: null, sets: [set({ reps: 10 })] });
  const kinds = templateChanges(w, tpl).map((c) => c.kind);
  assert.deepEqual(kinds, ['swapped', 'added', 'note', 'sets', 'values', 'rest']);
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
  const { template: next, links } = applyPlan(withNote, w, { now: later, uuid: randomUUID });
  assert.ok(templateSchema.safeParse(next).success);
  assert.equal(links.exercises.get(w.exercises[0]!.id), withNote.exercises[0]!.id, 'a linked exercise keeps its template row');
  assert.equal(next.updatedAt, later);
  assert.equal(next.exercises[0]!.sets[0]!.values.reps, 10);
  assert.equal(next.exercises[0]!.sets[0]!.note, 'Pause');
  assert.equal(next.exercises[0]!.sets[0]!.doneAt, null);
  assert.deepEqual(templateChanges(w, next), []);
});

test('a superset made or split in a workout keeps its rests right in the template, for an exercise a rule filled in too', () => {
  const w = start(tpl);
  const ids = w.exercises.map((e) => e.id);
  const ruled = { ...w, exercises: w.exercises.map((e, i) => (i === 0 ? { ...e, progression: 'more' as const } : e)) };
  const made = applyPlan(tpl, { ...ruled, exercises: withSuperset(ruled.exercises, { id: 'g', instanceIds: ids }) }, { now: later, uuid: randomUUID }).template;
  assert.deepEqual(blocksOf(made.exercises)[0]!.turns.map((t) => t.set.restSec), [null, 90, 90]);
  assert.deepEqual(made.exercises[0]!.sets.map((s) => s.values), tpl.exercises[0]!.sets.map((s) => s.values), 'its own numbers stay');
  const again = start(made);
  const apart = { ...again, exercises: withoutSuperset(again.exercises, again.exercises[0]!.id).map((e, i) => (i === 0 ? { ...e, progression: 'more' as const } : e)) };
  assert.deepEqual(applyPlan(made, apart, { now: later, uuid: randomUUID }).template.exercises.map((e) => e.sets.map((s) => s.restSec)), [[90, 90], [90]]);
});

test('the exercise a superset rests after leaves: the ones a rule filled in keep a rest after their rounds', () => {
  const three = { ...tpl, exercises: [...tpl.exercises, { ...tpl.exercises[1]!, id: randomUUID(), exerciseId: 'cat-fly', name: 'Fly', sets: [set({ load: 10, reps: 12 })] }] };
  const t3 = { ...three, exercises: withSuperset(three.exercises, { id: randomUUID(), instanceIds: three.exercises.map((e) => e.id) }) };
  const w = start(t3);
  const ruled = w.exercises.map((e, i) => (i < 2 ? { ...e, progression: 'more' as const } : e));
  const rests = (plan: typeof ruled) => blocksOf(applyPlan(t3, { ...w, exercises: plan }, { now: later, uuid: randomUUID }).template.exercises).map((b) => b.turns.map((x) => x.set.restSec));
  assert.deepEqual(rests(withoutExercise(ruled, ruled[2]!.id)), [[null, 90, 90]]);
  assert.deepEqual(rests(takenOut(ruled, ruled[2]!.id)), [[null, 90, 90], [90]]);
});

test('a workout saved as a template links to the new rows', () => {
  const w = start(tpl);
  const { template: made, links } = templateFromPlan(w, { id: randomUUID(), name: '  Mine ', now: later, uuid: randomUUID });
  assert.equal(made.name, 'Mine');
  assert.ok(templateSchema.safeParse(made).success);
  const linked = { ...w, exercises: w.exercises.map((e) => ({ ...e, templateExerciseId: links.exercises.get(e.id)!, sets: e.sets.map((s) => ({ ...s, templateSetId: links.sets.get(s.id)! })) })) };
  assert.deepEqual(templateChanges(linked, made), []);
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
    uuid: randomUUID,
    resolve: (id) => (id === 'cat-bench' ? { name: 'Bench Press', metrics: ['load', 'reps', 'duration'], setTypes: ['main'], defaults: { duration: 30 } } : undefined),
  });
  assert.equal(w.exercises[0]!.name, 'Bench Press');
  assert.deepEqual(w.exercises[0]!.sets[0]!.values, { load: 60, reps: 8, duration: 30 });
  assert.equal(w.exercises[1]!.name, 'OHP');
});

test('headline: a sled push with weight and distance leads with distance', () => {
  const w: Workout = start(tpl);
  w.exercises = [{ id: randomUUID(), exerciseId: 'sled', name: 'Sled', metrics: ['added_load', 'distance'], setTypes: ['main'], display: {}, note: '', templateExerciseId: null, supersetId: null, progression: null, sets: [{ ...set({ added_load: 40, distance: 20 }), doneAt: later }] }];
  const values = Object.fromEntries(WORKOUT_STATS.map((s) => [s.id, s.compute(w, { facts: () => undefined, bodyMassKg: null, counted: COUNTED_BY_DEFAULT })])) as Parameters<typeof headlineStat>[0];
  assert.equal(values.volume, 0);
  assert.equal(values.distance, 20);
  assert.equal(headlineStat(values), 'distance');
});

test('a column the library added since is not a change; a unit switch is', () => {
  const w = workoutFromTemplate(tpl, {
    id: randomUUID(),
    now,
    uuid: randomUUID,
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
