import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { exerciseSchema, summarizeExercise, workoutSchema, type Exercise, type SyncRecord, type Workout } from '@swole/shared';
import { testDb } from '../../../test/node-sqlite';
import type { LocalDb } from '../../data/local';
import { applyCatalogPull, applyOwnRecords, catalogSince, type CatalogBase } from '../../data/pull';
import { createExerciseLibrary, type ExerciseLibrary } from './library';
import { readExerciseStats, refreshExerciseStats } from './stats';

let clock = Date.parse('2026-12-01T10:00:00.000Z');
const tick = () => new Date((clock += 1000)).toISOString();

const ex = (id: string, over: Partial<Exercise> = {}): Exercise =>
  exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over });
const base = (version: number, exercises: Exercise[]): CatalogBase => ({ version, exercises });

function setup(b = base(1, [ex('cat-bench'), ex('cat-pullup', { metrics: ['added_load', 'reps'], bodyFraction: 1 }), ex('cat-plank', { metrics: ['duration'] })])) {
  const db = testDb();
  const kicks: number[] = [];
  const library = createExerciseLibrary(db, { base: b, uuid: randomUUID, kick: () => kicks.push(1), now: tick });
  return { db, library, kicks };
}

/** Saves a finished workout the way the workout screen does (upsert into workouts). */
function saveWorkout(db: LocalDb, items: { exerciseId: string; metrics: string[]; sets: Record<string, number>[] }[], bodyMassKg: number | null = null): Workout {
  const at = tick();
  const w = workoutSchema.parse({
    id: randomUUID(), name: 'W', templateId: null, templateUpdatedAt: null, scheduled: null, records: [], startedAt: at, endedAt: at, note: '', bodyMassKg, updatedAt: at,
    exercises: items.map((i) => ({
      id: randomUUID(), exerciseId: i.exerciseId, name: i.exerciseId, metrics: i.metrics, setTypes: ['main'], display: {}, note: '',
      sets: i.sets.map((values) => ({ id: randomUUID(), type: 'main', values, restSec: null, note: '', doneAt: at })),
    })),
  });
  db.sql.runSync(
    `INSERT INTO workouts (id, started_at, ended_at, doc, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at`,
    w.id, w.startedAt, w.endedAt, JSON.stringify(w), w.updatedAt,
  );
  db.changed('workouts');
  return w;
}

/** What a from-scratch rebuild gives: the truth the cache must always equal. */
function fullRebuild(db: LocalDb, library: ExerciseLibrary, bodyMassKg: number | null) {
  const ws = db.sql
    .getAllSync<{ doc: string }>('SELECT doc FROM workouts WHERE deleted_at IS NULL AND ended_at IS NOT NULL')
    .map((r) => workoutSchema.parse(JSON.parse(r.doc)));
  const ids = new Set(ws.flatMap((w) => w.exercises.map((e) => e.exerciseId)));
  const out = new Map<string, ReturnType<typeof summarizeExercise>>();
  for (const id of ids) {
    const e = library.get(id);
    const s = summarizeExercise(id, ws.filter((w) => w.exercises.some((x) => x.exerciseId === id)), e && { metrics: e.metrics, bodyFraction: e.bodyFraction }, bodyMassKg);
    if (s.sessions > 0) out.set(id, s);
  }
  return out;
}
const assertFresh = (db: LocalDb, library: ExerciseLibrary, bodyMassKg: number | null, label: string) =>
  assert.deepEqual(readExerciseStats(db, library, bodyMassKg), fullRebuild(db, library, bodyMassKg), label);

test('library merges snapshot, pulled catalogue rows and own exercises', () => {
  const { db, library, kicks } = setup();
  assert.equal(catalogSince(db), 1);
  assert.deepEqual(library.all().map((e) => e.id), ['cat-bench', 'cat-plank', 'cat-pullup']);
  applyCatalogPull(db, {
    version: 2,
    exercises: [
      { doc: ex('cat-bench', { name: 'Bench press' }), deleted: false },
      { doc: ex('cat-plank'), deleted: true },
      { doc: ex('cat-new'), deleted: false },
    ],
  });
  assert.equal(catalogSince(db), 2);
  // A row this app can't read fails the whole page: nothing of it is kept (no fallbacks, ADR 0031).
  assert.throws(() =>
    applyCatalogPull(db, {
      version: 3,
      exercises: [
        { doc: ex('cat-later'), deleted: false },
        { doc: { id: 'cat-future', metrics: ['laser'] }, deleted: false },
      ],
    }),
  );
  assert.equal(catalogSince(db), 2);
  assert.equal(library.get('cat-later'), undefined);
  const mine = library.saveCustom({ name: 'Cable fly', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: ['cable'], description: '' });
  assert.deepEqual(library.all().map((e) => e.name), ['Bench press', 'Cable fly', 'cat-new', 'cat-pullup']);
  assert.equal(library.get('cat-plank')?.deleted, true, 'retired exercise still resolves for history');
  assert.equal(library.get(mine.id)?.custom, true);
  library.deleteCustom(mine.id);
  assert.equal(library.all().some((e) => e.id === mine.id), false);
  assert.equal(library.get(mine.id)?.name, 'Cable fly');
  library.setFavorite('cat-bench', true);
  assert.equal(library.prefs().get('cat-bench')?.favorite, true);
  const outbox = db.sql.getAllSync<{ entity: string; op: string }>('SELECT entity, op FROM outbox ORDER BY seq');
  assert.deepEqual(outbox.map((o) => `${o.entity}:${o.op}`), ['exercise:delete', 'exercise_pref:upsert']);
  assert.equal(kicks.length, 3);
});

test('a new app snapshot replaces rows pulled on top of the old one', () => {
  const db = testDb();
  const opts = { uuid: randomUUID, kick: () => {} };
  createExerciseLibrary(db, { ...opts, base: base(1, [ex('cat-bench')]) });
  applyCatalogPull(db, { version: 2, exercises: [{ doc: ex('cat-bench', { name: 'Old pull' }), deleted: false }] });
  const lib = createExerciseLibrary(db, { ...opts, base: base(3, [ex('cat-bench', { name: 'From v3' })]) });
  assert.equal(lib.get('cat-bench')?.name, 'From v3');
  assert.equal(catalogSince(db), 3);
});

test('exercises retired from the catalogue stay known, as deleted', () => {
  const { library } = setup({ version: 2, exercises: [ex('cat-bench')], retired: [ex('cat-old', { name: 'Old press' })] });
  assert.equal(library.get('cat-old')?.name, 'Old press');
  assert.equal(library.get('cat-old')?.deleted, true);
  assert.ok(!library.all().some((e) => e.id === 'cat-old'));
});

test('deleting your own exercise sends its last doc with the delete', () => {
  const { db, library } = setup();
  const mine = library.saveCustom({ name: 'Landmine press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: ['barbell'], description: '' });
  library.deleteCustom(mine.id);
  const row = db.sql.getFirstSync<{ op: string; doc: string }>('SELECT op, doc FROM outbox WHERE entity_id = ?', mine.id)!;
  assert.equal(row.op, 'delete');
  assert.equal(JSON.parse(row.doc).name, 'Landmine press');
  assert.equal(library.get(mine.id)?.deleted, true);
});

test('pull applies the later write and keeps a newer local change', () => {
  const { db, library } = setup();
  const mine = library.saveCustom({ name: 'Mine', columns: { metrics: ['reps'], body: 'none' }, oneSideAtATime: false, primary: [], secondary: [], equipment: [], description: '' });
  const older: SyncRecord = { entity: 'exercise', id: mine.id, doc: { ...mine, name: 'Older' }, updatedAt: '2020-01-01T00:00:00.000Z', deleted: false, by: null };
  applyOwnRecords(db, [older], 'c1', () => {});
  assert.equal(library.get(mine.id)?.name, 'Mine');
  const newer: SyncRecord = { ...older, doc: { ...mine, name: 'Newer' }, updatedAt: '2030-01-01T00:00:00.000Z' };
  db.changed(...applyOwnRecords(db, [newer], 'c2', () => {}));
  assert.equal(library.get(mine.id)?.name, 'Newer');
  assert.equal(db.sql.getFirstSync<{ value: string }>("SELECT value FROM meta WHERE key = 'pull_cursor'")?.value, 'c2');
});

test('stats stay equal to a full rebuild through every way the facts or workouts change', () => {
  const { db, library } = setup();
  let mass: number | null = 80;
  const mine = library.saveCustom({ name: 'Dip', columns: { metrics: ['load', 'reps'], body: 'full' }, oneSideAtATime: false, primary: ['triceps'], secondary: ['chest'], equipment: [], description: '' });
  saveWorkout(db, [
    { exerciseId: 'cat-bench', metrics: ['load', 'reps'], sets: [{ load: 100, reps: 5 }, { load: 90, reps: 8 }] },
    { exerciseId: 'cat-pullup', metrics: ['added_load', 'reps'], sets: [{ added_load: 0, reps: 10 }] },
    { exerciseId: mine.id, metrics: ['added_load', 'reps'], sets: [{ added_load: 10, reps: 12 }] },
  ]);
  const w2 = saveWorkout(db, [{ exerciseId: 'cat-plank', metrics: ['duration'], sets: [{ duration: 60 }] }, { exerciseId: 'cat-gone', metrics: ['reps'], sets: [{ reps: 20 }] }], 75);
  assertFresh(db, library, mass, 'first build');
  assert.equal(refreshExerciseStats(db, library, mass), 0, 'nothing to do when nothing changed');

  // 1. Catalogue pull changes facts (pull-up turns into a weighted move; an unknown id appears).
  applyCatalogPull(db, { version: 2, exercises: [{ doc: ex('cat-pullup', { metrics: ['load', 'reps'], bodyFraction: 0 }), deleted: false }, { doc: ex('cat-gone', { metrics: ['reps'] }), deleted: false }] });
  assertFresh(db, library, mass, 'after catalogue pull');

  // 2. Local edit of an own exercise (bodyweight → plain reps).
  library.saveCustom({ id: mine.id, name: 'Dip', columns: { metrics: ['reps'], body: 'none' }, oneSideAtATime: false, primary: ['triceps'], secondary: [], equipment: [], description: '' });
  assertFresh(db, library, mass, 'after local edit');

  // 3. The same exercise edited on another phone, arriving by sync pull.
  const edited = { ...library.get(mine.id)!, metrics: ['added_load', 'reps'], bodyFraction: 0.9, updatedAt: '2030-01-01T00:00:00.000Z' };
  db.changed(...applyOwnRecords(db, [{ entity: 'exercise', id: mine.id, doc: edited, updatedAt: edited.updatedAt, deleted: false, by: null }], 'c1', () => {}));
  assertFresh(db, library, mass, 'after sync pull of the exercise');

  // 4. Body mass changes (old workouts without their own weigh-in use it).
  mass = 90;
  assertFresh(db, library, mass, 'after body mass change');

  // 5. Workouts change by sync pull: one deleted on another phone, one new.
  db.changed(...applyOwnRecords(db, [{ entity: 'workout', id: w2.id, doc: w2, updatedAt: '2030-01-02T00:00:00.000Z', deleted: true, by: null }], 'c2', () => {}));
  assertFresh(db, library, mass, 'after a workout deleted elsewhere');
  const w3 = workoutSchema.parse({ ...w2, id: randomUUID(), exercises: [{ ...w2.exercises[0]!, exerciseId: 'cat-bench', metrics: ['load', 'reps'], sets: [{ ...w2.exercises[0]!.sets[0]!, values: { load: 120, reps: 3 } }] }] });
  db.changed(...applyOwnRecords(db, [{ entity: 'workout', id: w3.id, doc: w3, updatedAt: '2030-01-03T00:00:00.000Z', deleted: false, by: null }], 'c3', () => {}));
  assertFresh(db, library, mass, 'after a workout pulled from elsewhere');

  // 6. A workout edited in place changes which exercises it holds.
  const w4 = saveWorkout(db, [{ exerciseId: 'cat-bench', metrics: ['load', 'reps'], sets: [{ load: 60, reps: 10 }] }]);
  db.sql.runSync('UPDATE workouts SET doc = ? WHERE id = ?', JSON.stringify({ ...w4, exercises: [{ ...w4.exercises[0]!, exerciseId: 'cat-plank', metrics: ['duration'], sets: [{ ...w4.exercises[0]!.sets[0]!, values: { duration: 90 } }] }] }), w4.id);
  assertFresh(db, library, mass, 'after a workout edited in place');

  // 7. Catalogue retires an exercise, then an app update brings a new snapshot.
  applyCatalogPull(db, { version: 3, exercises: [{ doc: ex('cat-plank', { metrics: ['duration'] }), deleted: true }] });
  assertFresh(db, library, mass, 'after a retired exercise');
  const updated = createExerciseLibrary(db, { base: base(4, [ex('cat-bench', { metrics: ['reps'] }), ex('cat-pullup')]), uuid: randomUUID, kick: () => {} });
  assertFresh(db, updated, mass, 'after an app update');
});

test('the bundled snapshot is the generated catalogue and every row is a valid exercise', () => {
  const snap = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as CatalogBase;
  const version = JSON.parse(readFileSync(new URL('../../../../../data/exercises/catalog-version.json', import.meta.url), 'utf8')).version;
  assert.equal(snap.version, version);
  assert.equal(snap.exercises.length, 868);
  for (const e of snap.exercises) exerciseSchema.parse(e);
  const lib = createExerciseLibrary(testDb(), { base: snap, uuid: randomUUID, kick: () => {} });
  assert.equal(lib.all().length, 868);
});

test('own exercises keep a movement pattern and exact shares when given', () => {
  const { library } = setup();
  const shares = [{ slug: 'chest', share: 0.7 }, { slug: 'triceps', share: 0.3 }];
  const mine = library.saveCustom({ name: 'Floor press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: ['triceps'], equipment: ['dumbbell'], description: '', movementPattern: 'horizontal-press', muscles: shares });
  assert.equal(mine.movementPattern, 'horizontal-press');
  assert.deepEqual(mine.muscles, shares);
  // An edit that leaves both out keeps the pattern and goes back to the 2:1 split.
  const edited = library.saveCustom({ id: mine.id, name: 'Floor press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: ['triceps'], equipment: ['dumbbell'], description: '' });
  assert.equal(edited.movementPattern, 'horizontal-press');
  assert.deepEqual(edited.muscles.map((m) => m.slug), ['chest', 'triceps']);
  assert.ok(Math.abs(edited.muscles[0]!.share - 2 / 3) < 0.01);
});

test('own exercises save the categories set on the form, or the ones what is logged stands for', () => {
  const { library } = setup();
  const base = { columns: { metrics: ['load', 'reps'], body: 'none' } as const, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' };
  assert.deepEqual(library.saveCustom({ name: 'Floor press', ...base }).categories, ['strength']);
  assert.deepEqual(library.saveCustom({ name: 'Floor press 2', ...base, categories: ['compound', 'powerlifting'] }).categories, ['compound', 'powerlifting']);
});

test('assistance with no body weight lifted is refused, not dropped', () => {
  const { library } = setup();
  const before = library.all().length;
  assert.throws(
    () => library.saveCustom({ name: 'Ring dip', columns: { metrics: ['assistance', 'reps'], body: 'none' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' }),
    /assistance/,
  );
  assert.equal(library.all().length, before);
  // With the body lifted it is kept.
  const dip = library.saveCustom({ name: 'Ring dip', columns: { metrics: ['assistance', 'reps'], body: 'full' }, oneSideAtATime: false, primary: ['chest'], secondary: [], equipment: [], description: '' });
  assert.ok(dip.metrics.includes('assistance'));
});

test('saved units and rest start an added exercise; the pinned note and favourite stay as they were', async () => {
  const { db, library } = setup();
  library.setFavorite('cat-bench', true);
  library.setPref('cat-bench', { units: { load: 'lb' }, restSec: 120, note: 'Wide grip' });
  const pref = library.prefs().get('cat-bench')!;
  assert.deepEqual([pref.favorite, pref.note, pref.units, pref.restSec], [true, 'Wide grip', { load: 'lb' }, 120]);
  assert.throws(() => library.setPref('cat-bench', { units: { load: 'km' } }), 'a unit the column cannot show is refused');
  // A unit saved by an older version and no longer offered: the row still loads and saves, and plans skip it.
  db.sql.runSync(`UPDATE exercise_prefs SET doc = json_set(doc, '$.units', json('{"load":"stone"}')) WHERE exercise_id = 'cat-bench'`);
  db.changed('exercise_prefs');
  const old = library.prefs().get('cat-bench')!;
  assert.deepEqual([old.favorite, old.note, old.units], [true, 'Wide grip', { load: 'stone' }]);
  library.setPref('cat-bench', { note: 'Wide grip' });
  assert.deepEqual(library.prefs().get('cat-bench')!.units, { load: 'stone' }, 'saving the note keeps the old unit');
  library.setPref('cat-bench', { units: { load: 'lb' } });
  const outbox = db.sql.getAllSync<{ entity: string }>('SELECT entity FROM outbox').map((o) => o.entity);
  assert.deepEqual(outbox, ['exercise_pref'], 'one pending upload per exercise');

  const { createActiveWorkoutStore } = await import('../workout/active');
  const { createTemplateStore } = await import('../templates/templates');
  const active = createActiveWorkoutStore(db, { kick: () => {} }, library, { uuid: randomUUID, now: tick });
  active.actions.start();
  active.actions.addExercise(library.get('cat-bench')!);
  active.actions.addExercise(library.get('cat-plank')!);
  const [bench, plank] = active.getState().workout!.exercises;
  assert.deepEqual(bench!.display, { load: 'lb' });
  assert.ok(bench!.sets.length > 0 && bench!.sets.every((s) => s.restSec === 120));
  assert.deepEqual(plank!.display, {});
  assert.ok(plank!.sets.every((s) => s.restSec === null));
  // Changing the settings later never rewrites a plan that already has the exercise.
  library.setPref('cat-bench', { units: {}, restSec: null });
  assert.deepEqual(active.getState().workout!.exercises[0]!.display, { load: 'lb' });

  const templates = createTemplateStore(db, { uuid: randomUUID, kick: () => {}, now: tick, prefs: (id) => library.prefs().get(id) });
  library.setPref('cat-pullup', { restSec: 180 });
  templates.editor.actions.open(null, { name: 'Pull', note: '', exercises: [] });
  templates.editor.actions.addExercise(library.get('cat-pullup')!);
  assert.ok(templates.editor.getState().draft!.exercises[0]!.sets.every((s) => s.restSec === 180));

  // Swapping in: a set's own rest stays; a set with none takes the new exercise's saved rest.
  active.actions.setRest(plank!.id, plank!.sets[0]!.id, 45);
  library.setPref('cat-bench', { units: { load: 'lb' }, restSec: 150 });
  active.actions.replaceExercise(plank!.id, library.get('cat-bench')!);
  const swapped = active.getState().workout!.exercises[1]!;
  assert.deepEqual(swapped.display, { load: 'lb' });
  assert.deepEqual(swapped.sets.map((s) => s.restSec), [45, ...swapped.sets.slice(1).map(() => 150)]);
});
