import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema, summarizeExercise, type Exercise, type Workout } from '@swole/shared';
import { testEngine } from '../../../test/node-sqlite';
import { applyRelease, bundledExerciseRelease, type BundledExercises } from '../../data/catalog';
import type { Engine } from '../../data/engine';
import { finishedWorkouts } from '../workout/read';
import { createExerciseLibrary, type CustomExerciseInput, type ExerciseLibrary } from './library';
import { readExerciseStats, refreshExerciseStats } from './stats';

const ME = '00000000-0000-4000-8000-000000000001';
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const tick = () => new Date((clock += 60_000)).toISOString();

const ex = (id: string, over: Partial<Exercise> = {}): Exercise =>
  exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over });
const STARTER = [ex('cat-bench'), ex('cat-pullup', { metrics: ['added_load', 'reps'], bodyFraction: 1 }), ex('cat-plank', { metrics: ['duration'] })];

function setup(exercises: Exercise[] = STARTER, retired: Exercise[] = []) {
  const { engine } = testEngine(ME, { catalog: [bundledExerciseRelease({ version: 1, exercises, retired }, null)] });
  const library = createExerciseLibrary(engine, { now: tick });
  return { engine, library };
}

/** A catalogue release after install: `exercises` changed or added, `retired` left the catalogue. */
function release(engine: Engine, rev: number, exercises: Exercise[], retired: Exercise[] = []) {
  applyRelease(engine.sql, { ...bundledExerciseRelease({ version: rev, exercises, retired }, null), since: rev - 1 });
}

/** Logs a finished workout as the app does (log_workout). */
async function logWorkout(engine: Engine, items: { exerciseId: string; sets: Record<string, number>[] }[], bodyMassKg: number | null = null): Promise<Workout> {
  const startedAt = tick();
  const endedAt = tick();
  const r = await engine.run<{ workout: { id: string } }>('log_workout', {
    name: 'W',
    startedAt,
    endedAt,
    bodyMassKg,
    exercises: items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets.map((values) => ({ values, doneAt: endedAt })) })),
  });
  return engine.aggregate('workout', { id: r.output.workout.id })!.value;
}

/** What a from-scratch rebuild gives: the truth the cache must always equal. */
function fullRebuild(engine: Engine, library: ExerciseLibrary, bodyMassKg: number | null) {
  const ws = finishedWorkouts(engine);
  const ids = new Set(ws.flatMap((w) => w.exercises.map((e) => e.exerciseId)));
  const out = new Map<string, ReturnType<typeof summarizeExercise>>();
  for (const id of ids) {
    const e = library.get(id);
    const s = summarizeExercise(id, ws.filter((w) => w.exercises.some((x) => x.exerciseId === id)), e && { metrics: e.metrics, bodyFraction: e.bodyFraction }, bodyMassKg, library.counted());
    if (s.sessions > 0) out.set(id, s);
  }
  return out;
}
const assertFresh = (engine: Engine, library: ExerciseLibrary, bodyMassKg: number | null, label: string) =>
  assert.deepEqual(readExerciseStats(engine, library, bodyMassKg), fullRebuild(engine, library, bodyMassKg), label);
const pending = (engine: Engine) => engine.sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((r) => r.command);

test('library merges the catalogue, later releases and own exercises', async () => {
  const { engine, library } = setup();
  assert.deepEqual(library.all().map((e) => e.id), ['cat-bench', 'cat-plank', 'cat-pullup']);
  release(engine, 2, [ex('cat-bench', { name: 'Bench press' }), ex('cat-new')], [ex('cat-plank', { metrics: ['duration'] })]);
  assert.equal(engine.catalogRev('exercises'), 2);
  const mine = await library.saveCustom({ name: 'Cable fly', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: ['cable'], description: '' });
  assert.deepEqual(library.all().map((e) => e.name), ['Bench press', 'Cable fly', 'cat-new', 'cat-pullup']);
  assert.equal(library.get('cat-plank')?.deleted, true, 'retired exercise still resolves for history');
  assert.equal(library.get(mine.id)?.custom, true);
  await library.deleteCustom(mine.id);
  assert.equal(library.all().some((e) => e.id === mine.id), false);
  assert.equal(library.get(mine.id)?.name, 'Cable fly');
  assert.equal(library.get(mine.id)?.deleted, true);
  await library.setFavorite('cat-bench', true);
  assert.equal(library.prefs().get('cat-bench')?.favorite, true);
  assert.deepEqual(pending(engine), ['create_exercise', 'delete_exercise', 'set_exercise_preference']);
});

test('exercises retired from the catalogue stay known, as deleted', () => {
  const { library } = setup([ex('cat-bench')], [ex('cat-old', { name: 'Old press' })]);
  assert.equal(library.get('cat-old')?.name, 'Old press');
  assert.equal(library.get('cat-old')?.deleted, true);
  assert.ok(!library.all().some((e) => e.id === 'cat-old'));
});

test('saving an own exercise sends only what changed since the form was filled; a deleted one kept open comes back', async () => {
  const { engine, library } = setup();
  const form: CustomExerciseInput = { name: 'Landmine press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: ['barbell'], description: '' };
  const mine = await library.saveCustom(form);
  const base = library.own(mine.id)!;
  await library.saveCustom({ ...form, id: mine.id, description: 'Elbows in' }, base);
  const sent = engine.sql.getAllSync<{ command: string; input: string }>('SELECT command, input FROM _pending ORDER BY id');
  assert.deepEqual(sent.map((s) => s.command), ['create_exercise', 'update_exercise']);
  assert.deepEqual(Object.keys(JSON.parse(sent[1]!.input)).filter((k) => k !== 'exerciseId' && k !== 'version' && k !== 'idempotencyKey'), ['description']);
  // Deleted elsewhere while the form was open, then saved from it: restored under the same id.
  await library.deleteCustom(mine.id);
  const back = await library.saveCustom({ ...form, id: mine.id, description: 'Elbows in' }, library.own(mine.id));
  assert.equal(back.id, mine.id);
  assert.equal(library.get(mine.id)?.deleted, false);
});

test('removing a column from your own exercise removes its saved unit', async () => {
  const { library } = setup();
  const form: CustomExerciseInput = { name: 'Sled', columns: { metrics: ['load', 'distance'], body: 'none' }, oneSideAtATime: false, primary: ['quads'], secondary: [], equipment: [], description: '' };
  const mine = await library.saveCustom(form);
  await library.setPref(mine.id, { units: { load: 'lb', distance: 'mi' }, note: 'Low handles' });
  await library.saveCustom({ ...form, id: mine.id, columns: { metrics: ['distance'], body: 'none' } });
  const pref = library.prefs().get(mine.id)!;
  assert.deepEqual([pref.units, pref.note], [{ distance: 'mi' }, 'Low handles']);
});

test('stats stay equal to a full rebuild through every way the facts or workouts change', async () => {
  const { engine, library } = setup();
  let mass: number | null = 80;
  const mine = await library.saveCustom({ name: 'Dip', columns: { metrics: ['load', 'reps'], body: 'full' }, oneSideAtATime: false, primary: ['triceps'], secondary: ['chest'], equipment: [], description: '' });
  await logWorkout(engine, [
    { exerciseId: 'cat-bench', sets: [{ load: 100, reps: 5 }, { load: 90, reps: 8 }] },
    { exerciseId: 'cat-pullup', sets: [{ added_load: 0, reps: 10 }] },
    { exerciseId: mine.id, sets: [{ added_load: 10, reps: 12 }] },
  ]);
  const w2 = await logWorkout(engine, [{ exerciseId: 'cat-plank', sets: [{ duration: 60 }] }], 75);
  assertFresh(engine, library, mass, 'first build');
  assert.equal(refreshExerciseStats(engine, library, mass), 0, 'nothing to do when nothing changed');

  // 1. A catalogue release changes facts (pull-up turns into a weighted move).
  release(engine, 2, [ex('cat-pullup', { metrics: ['load', 'reps'], bodyFraction: 0 })]);
  assertFresh(engine, library, mass, 'after a catalogue release');

  // 2. An edit of an own exercise (bodyweight → plain reps).
  await library.saveCustom({ id: mine.id, name: 'Dip', columns: { metrics: ['reps'], body: 'none' }, oneSideAtATime: false, primary: ['triceps'], secondary: [], equipment: [], description: '' });
  assertFresh(engine, library, mass, 'after an edit');

  // 3. Body mass changes (old workouts without their own weigh-in use it).
  mass = 90;
  assertFresh(engine, library, mass, 'after a body mass change');

  // The user chooses to count warm-ups (their profile's row came with the first sync).
  engine.sql.runSync('INSERT INTO profiles (owner_id, username, unit_system, created_at, version) VALUES (?, ?, ?, ?, 1)', ME, 'sam', 'metric', tick());
  const sets = () => [...readExerciseStats(engine, library, mass).values()].reduce((n, s) => n + s.sets, 0);
  await engine.run('log_workout', { name: 'W', startedAt: tick(), endedAt: tick(), exercises: [{ exerciseId: 'cat-bench', sets: [{ type: 'warmup', values: { load: 40, reps: 10 } }] }] });
  const without = sets();
  await engine.run('update_profile', { setCounts: { warmup: true } });
  assert.equal(sets(), without + 1, 'the choice re-derives every total');
  assertFresh(engine, library, mass, 'after a choice of what counts');

  // 4. Workouts change: one deleted, one new.
  await engine.run('delete_workout', { workoutId: w2.id });
  assertFresh(engine, library, mass, 'after a workout deleted');
  await logWorkout(engine, [{ exerciseId: 'cat-bench', sets: [{ load: 120, reps: 3 }] }]);
  assertFresh(engine, library, mass, 'after a workout added');

  // 5. A finished workout edited in place changes which exercises it holds.
  const w4 = await logWorkout(engine, [{ exerciseId: 'cat-bench', sets: [{ load: 60, reps: 10 }] }]);
  await engine.run('update_workout', { workoutId: w4.id, exercises: [{ exerciseId: 'cat-plank', sets: [{ values: { duration: 90 } }] }] });
  assertFresh(engine, library, mass, 'after a workout edited in place');

  // 6. The catalogue retires an exercise.
  release(engine, 3, [], [ex('cat-plank', { metrics: ['duration'] })]);
  assertFresh(engine, library, mass, 'after a retired exercise');

  // 7. A running workout's sets never touch the cache.
  const before = engine.sql.getAllSync('SELECT * FROM exercise_stats');
  const run = await engine.run<{ workoutId: string }>('start_workout', { name: 'Now' });
  await engine.run('add_workout_exercise', { workoutId: run.output.workoutId, exerciseId: 'cat-bench' });
  assert.equal(engine.sql.getAllSync('SELECT * FROM stats_dirty').length, 0);
  assert.deepEqual(engine.sql.getAllSync('SELECT * FROM exercise_stats'), before);
});

test('the bundled snapshot is the generated catalogue and every row is a valid exercise', () => {
  const snap = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as BundledExercises;
  const version = JSON.parse(readFileSync(new URL('../../../../../data/exercises/catalog-version.json', import.meta.url), 'utf8')).version;
  assert.equal(snap.version, version);
  assert.equal(snap.exercises.length, 868);
  for (const e of snap.exercises) exerciseSchema.parse(e);
  const { engine } = testEngine(ME, { catalog: [bundledExerciseRelease(snap, null)] });
  assert.equal(createExerciseLibrary(engine).all().length, 868);
});

test('own exercises keep a movement pattern and exact shares when given', async () => {
  const { library } = setup();
  const shares = [{ slug: 'chest', share: 0.7 }, { slug: 'triceps', share: 0.3 }];
  const mine = await library.saveCustom({ name: 'Floor press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: ['triceps'], equipment: ['dumbbell'], description: '', movementPattern: 'horizontal-press', muscles: shares });
  assert.equal(mine.movementPattern, 'horizontal-press');
  assert.deepEqual(mine.muscles, shares);
  // An edit that leaves both out keeps the pattern and goes back to the 2:1 split.
  const edited = await library.saveCustom({ id: mine.id, name: 'Floor press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: ['triceps'], equipment: ['dumbbell'], description: '' });
  assert.equal(edited.movementPattern, 'horizontal-press');
  assert.deepEqual(edited.muscles.map((m) => m.slug), ['chest', 'triceps']);
  assert.ok(Math.abs(edited.muscles[0]!.share - 2 / 3) < 0.01);
});

test('own exercises save the categories set on the form, or the ones what is logged stands for', async () => {
  const { library } = setup();
  const base = { columns: { metrics: ['load', 'reps'], body: 'none' } as const, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' };
  assert.deepEqual((await library.saveCustom({ name: 'Floor press', ...base })).categories, ['strength']);
  assert.deepEqual((await library.saveCustom({ name: 'Floor press 2', ...base, categories: ['compound', 'powerlifting'] })).categories, ['compound', 'powerlifting']);
});

test('assistance with no body weight lifted is refused, not dropped', async () => {
  const { library } = setup();
  const before = library.all().length;
  await assert.rejects(
    library.saveCustom({ name: 'Ring dip', columns: { metrics: ['assistance', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' }),
    /assistance/,
  );
  assert.equal(library.all().length, before);
  // With the body lifted it is kept.
  const dip = await library.saveCustom({ name: 'Ring dip', columns: { metrics: ['assistance', 'reps'], body: 'full' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' });
  assert.ok(dip.metrics.includes('assistance'));
});

test('saved units and rest start an added exercise; the pinned note and favourite stay as they were', async () => {
  const { engine, library } = setup();
  await library.setFavorite('cat-bench', true);
  await library.setPref('cat-bench', { units: { load: 'lb' }, restSec: 120, note: 'Wide grip' });
  const pref = library.prefs().get('cat-bench')!;
  assert.deepEqual([pref.favorite, pref.note, pref.units, pref.restSec], [true, 'Wide grip', { load: 'lb' }, 120]);
  assert.throws(() => library.setPref('cat-bench', { units: { load: 'km' } }), 'a unit the column cannot show is refused');

  const { createActiveWorkoutStore } = await import('../workout/active');
  const { createTemplateStore } = await import('../templates/templates');
  const active = createActiveWorkoutStore(engine);
  active.actions.start();
  await engine.settled();
  active.actions.addExercise(library.get('cat-bench')!);
  active.actions.addExercise(library.get('cat-plank')!);
  await engine.settled();
  const [bench, plank] = active.getState().workout!.exercises;
  assert.deepEqual(bench!.display, { load: 'lb' });
  assert.ok(bench!.sets.length > 0 && bench!.sets.every((s) => s.restSec === 120));
  assert.deepEqual(plank!.display, {});
  assert.ok(plank!.sets.every((s) => s.restSec === null));
  // Changing the settings later never rewrites a plan that already has the exercise.
  await library.setPref('cat-bench', { units: {}, restSec: null });
  assert.deepEqual(active.getState().workout!.exercises[0]!.display, { load: 'lb' });

  const templates = createTemplateStore(engine, { now: tick, prefs: (id) => library.prefs().get(id) });
  await library.setPref('cat-pullup', { restSec: 180 });
  templates.editor.actions.open(null, { name: 'Pull', note: '', exercises: [] });
  templates.editor.actions.addExercise(library.get('cat-pullup')!);
  assert.ok(templates.editor.getState().draft!.exercises[0]!.sets.every((s) => s.restSec === 180));

  // Swapping in: a set's own rest stays; a set with none takes the new exercise's saved rest.
  active.actions.setRest(plank!.id, plank!.sets[0]!.id, 45);
  await library.setPref('cat-bench', { units: { load: 'lb' }, restSec: 150 });
  active.actions.replaceExercise(plank!.id, library.get('cat-bench')!);
  await engine.settled();
  const swapped = active.getState().workout!.exercises[1]!;
  assert.deepEqual(swapped.display, { load: 'lb' });
  assert.deepEqual(swapped.sets.map((s) => s.restSec), [45, ...swapped.sets.slice(1).map(() => 150)]);
});

test('a saved unit that is no longer offered still loads, and saving another setting keeps it', async () => {
  const { engine } = setup();
  const library = createExerciseLibrary(engine);
  await library.setPref('cat-bench', { units: { load: 'lb' }, note: 'Wide grip' });
  // As an older app version saved it.
  engine.sql.runSync(`UPDATE exercise_preference_units SET unit_id = 'stone' WHERE exercise_id = 'cat-bench'`);
  const fresh = createExerciseLibrary(engine);
  assert.deepEqual(fresh.prefs().get('cat-bench')!.units, { load: 'stone' });
  await fresh.setPref('cat-bench', { note: 'Narrow grip' });
  assert.deepEqual(fresh.prefs().get('cat-bench')!.units, { load: 'stone' }, 'saving the note keeps the old unit');
});
