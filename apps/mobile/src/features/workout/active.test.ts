import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { templateChanges, type TemplateExercise, type Workout } from '@swole/shared';
import { testDb } from '../../../test/node-sqlite';
import { createTemplateStore } from '../templates/templates';
import { createActiveWorkoutStore } from './active';
import { saveTemplateFrom, updateTemplateFrom } from '../templates/fromWorkout';

let clock = Date.parse('2026-12-14T10:00:00.000Z');
const tick = () => new Date((clock += 1000)).toISOString();

const exercise = (exerciseId: string, name: string, sets = 3): TemplateExercise => ({
  id: randomUUID(),
  exerciseId,
  name,
  metrics: ['load', 'reps'],
  setTypes: ['main'],
  display: {},
  note: '',
  sets: Array.from({ length: sets }, () => ({ id: randomUUID(), type: 'main' as const, values: { load: 60, reps: 8 }, restSec: 90, note: '', doneAt: null })),
});

function setup() {
  const db = testDb();
  // What a sync push would send: the outbox as the kick sees it.
  const kicks: number[][] = [];
  const kick = () => kicks.push(db.sql.getAllSync<{ seq: number }>('SELECT seq FROM outbox ORDER BY seq').map((r) => r.seq));
  const templates = createTemplateStore(db, { uuid: randomUUID, kick, now: tick });
  const active = createActiveWorkoutStore(db, { kick }, { get: () => undefined, prefs: () => new Map() }, { uuid: randomUUID, now: tick });
  templates.editor.actions.open(null, { name: 'Push', note: '', exercises: [exercise('cat-bench', 'Bench'), exercise('cat-ohp', 'OHP')] });
  const saved = templates.editor.actions.save();
  assert.ok(saved.ok);
  const tpl = saved.template;
  // A workout from the template: two sets of Bench done, one set added to OHP and ticked.
  const doWorkout = (): { done: Workout; plan: Workout } => {
    active.actions.start(tpl);
    const w = active.getState().workout!;
    const [bench, ohp] = w.exercises;
    active.actions.completeSet(bench!.id, bench!.sets[0]!.id);
    active.actions.completeSet(bench!.id, bench!.sets[1]!.id);
    active.actions.addSet(ohp!.id);
    const added = active.getState().workout!.exercises[1]!.sets.at(-1)!;
    active.actions.completeSet(ohp!.id, added.id);
    active.actions.rename('Push');
    const done = active.actions.finish()!;
    return { done, plan: active.getState().lastPlan! };
  };
  const workouts = () => db.sql.getAllSync<{ id: string; doc: string }>('SELECT id, doc FROM workouts').map((r) => JSON.parse(r.doc) as Workout);
  return { db, templates, active, tpl, doWorkout, workouts, kicks };
}

test('after a template workout: Update re-saves the workout without failing, and leaves nothing to update', () => {
  const { db, templates, active, tpl, doWorkout, workouts } = setup();
  const { done, plan } = doWorkout();
  assert.deepEqual(templateChanges(plan, tpl).map((c) => c.kind), ['sets']);
  // What the recap's Update does.
  const updated = templates.update(tpl.id, plan)!;
  active.actions.linkTemplate(done.id, updated.id, updated.updatedAt);
  // Again, as a second tap or a pulled copy would.
  active.actions.linkTemplate(done.id, updated.id, updated.updatedAt);
  assert.equal(workouts()[0]!.templateUpdatedAt, updated.updatedAt);
  assert.deepEqual(templateChanges(plan, templates.get(tpl.id)!.template), []);
  const dirty = db.sql.getAllSync<{ exercise_id: string }>('SELECT exercise_id FROM stats_dirty ORDER BY exercise_id').map((r) => r.exercise_id);
  assert.deepEqual(dirty, ['cat-bench', 'cat-ohp']);
});

test('after a template workout: Keep changes nothing; Save as new links the workout to the new template', () => {
  const { templates, active, tpl, doWorkout, workouts } = setup();
  const first = doWorkout();
  // Keep: the template stays as it was.
  assert.equal(templates.get(tpl.id)!.template.updatedAt, tpl.updatedAt);
  // A second workout from the same template, saved as a new one.
  const second = doWorkout();
  const copy = templates.fromPlan(second.plan, second.done.name);
  active.actions.linkTemplate(second.done.id, copy.id, copy.updatedAt);
  assert.equal(copy.name, 'Push 2');
  const byId = new Map(workouts().map((w) => [w.id, w]));
  assert.equal(byId.get(first.done.id)!.templateId, tpl.id);
  assert.equal(byId.get(second.done.id)!.templateId, copy.id);
  assert.deepEqual(templateChanges(second.plan, copy), []);
});

test('stats marks never conflict: a workout upserted again and again, then deleted, over marked exercises', () => {
  const { db } = setup();
  const doc = (n: number) => JSON.stringify({ n, exercises: [{ exerciseId: 'cat-bench' }, { exerciseId: 'cat-bench' }, { exerciseId: 'cat-ohp' }] });
  const upsert = (n: number) =>
    db.sql.runSync(
      `INSERT INTO workouts (id, started_at, ended_at, doc, updated_at) VALUES ('w', 'a', 'b', ?, ?)
       ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
      doc(n),
      String(n),
    );
  db.sql.runSync("INSERT INTO stats_dirty (exercise_id) VALUES ('cat-bench')");
  upsert(1);
  upsert(2);
  upsert(3);
  db.sql.runSync("DELETE FROM workouts WHERE id = 'w'");
  const dirty = db.sql.getAllSync<{ exercise_id: string }>('SELECT exercise_id FROM stats_dirty ORDER BY exercise_id').map((r) => r.exercise_id);
  assert.deepEqual(dirty, ['cat-bench', 'cat-ohp']);
});

test('Update is atomic: if linking the workout fails, the template is not changed either', () => {
  const { db, templates, active, tpl, doWorkout, workouts, kicks } = setup();
  const { done, plan } = doWorkout();
  const kicksBefore = kicks.length;
  const outboxBefore = db.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM outbox')!.n;
  let heard = 0;
  const off = db.subscribe(['templates', 'workouts', 'outbox'], () => heard++);
  const failing = {
    linkTemplate: () => {
      throw new Error('disk full');
    },
  };
  assert.throws(() => updateTemplateFrom({ db, templates, actions: failing }, done.id, tpl.id, plan), /disk full/);
  off();
  assert.deepEqual(templates.get(tpl.id)!.template, tpl, 'template as it was');
  assert.equal(workouts()[0]!.templateUpdatedAt, done.templateUpdatedAt, 'workout as it was');
  assert.equal(db.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM outbox')!.n, outboxBefore, 'nothing queued to sync');
  assert.equal(heard, 0, 'readers never told of the rolled-back write');
  assert.equal(kicks.length, kicksBefore, 'no sync push of the rolled-back rows');
  // The same Update then works, and readers hear of it once it has committed.
  const saved = updateTemplateFrom({ db, templates, actions: active.actions }, done.id, tpl.id, plan)!;
  assert.equal(workouts()[0]!.templateUpdatedAt, saved.updatedAt);
  const after = kicks.slice(kicksBefore);
  assert.ok(after.length > 0, 'pushed once committed');
  const committed = db.sql.getAllSync<{ seq: number }>('SELECT seq FROM outbox ORDER BY seq').map((r) => r.seq);
  for (const seen of after) assert.deepEqual(seen, committed, 'each push sees the whole committed write');
  assert.deepEqual(templateChanges(plan, templates.get(tpl.id)!.template), []);
});

test('Save as a new template from a blank workout links the workout in the same write', () => {
  const { db, templates, active, workouts } = setup();
  active.actions.start();
  const w = active.getState().workout!;
  active.actions.rename('Legs');
  const done = active.actions.finish()!;
  assert.equal(done.id, w.id);
  const tpl = saveTemplateFrom({ db, templates, actions: active.actions }, done.id, active.getState().lastPlan!, 'Legs', true);
  assert.equal(tpl.name, 'Legs');
  assert.equal(workouts().find((x) => x.id === done.id)!.templateId, tpl.id);
});
