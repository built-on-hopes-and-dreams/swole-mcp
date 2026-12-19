import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { exerciseSchema, nextWorkouts, type Routine } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { readRunning } from '../workout/active';
import { createRoutineStore } from './routines';

const ME = '00000000-0000-4000-8000-000000000001';

/** One set of bench: a logged workout holds at least one exercise. */
const LIFT = [{ exerciseId: 'cat-bench', sets: [{ values: { load: 60, reps: 5 } }] }];

/** Monday 14 Dec 2026, 15:30 in Kolkata. */
const START = Date.parse('2026-12-14T10:00:00.000Z');

const routine = (A: string, B: string, over: Partial<Routine> = {}): Routine => ({
  id: randomUUID(),
  name: 'Upper lower',
  note: '',
  schedule: { kind: 'weekly', days: { mon: A, wed: B, fri: A } },
  missedPolicy: 'skip',
  startDate: '2026-12-07',
  endDate: null,
  timeZone: 'Asia/Kolkata',
  reminder: null,
  planFrom: null,
  history: [],
  endedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

async function setup() {
  let clock = START;
  const { engine } = testEngine(ME, { now: () => new Date((clock += 1000)), catalog: [catalogOf([exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] })])] });
  const store = createRoutineStore(engine);
  const template = async (name: string) => (await engine.run<{ template: { id: string } }>('create_template', { name, exercises: [] })).output.template.id;
  const A = await template('Upper');
  const B = await template('Lower');
  const pending = () => engine.sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((r) => r.command);
  const saved = async (next: Routine, base: Routine | null) => store.get(await store.save(next, base))!.routine;
  return { engine, store, A, B, pending, saved, now: () => clock };
}

test('a new routine saves clean, is listed and queued for sync', async () => {
  const { store, A, B, pending, saved } = await setup();
  const r = await saved(routine(A, B, { planFrom: '2026-12-10', history: [{ date: '2026-12-09', templateId: A, status: 'done' }] }), null);
  assert.equal(r.planFrom, null, 'a new routine starts clean');
  assert.deepEqual(r.history, []);
  assert.deepEqual(store.live().map((x) => x.id), [r.id]);
  assert.deepEqual(pending().slice(2), ['create_routine']);
});

test('done workouts: only finished, not deleted, for this routine', async () => {
  const { engine, store, A, B, saved, now } = await setup();
  const r = await saved(routine(A, B), null);
  await engine.run('log_workout', { name: 'W', startedAt: '2026-12-07T03:00:00.000Z', endedAt: '2026-12-07T04:00:00.000Z', scheduled: { routineId: r.id, occurrence: 0 }, exercises: LIFT });
  const gone = await engine.run<{ workout: { id: string } }>('log_workout', { name: 'W', startedAt: '2026-12-11T03:00:00.000Z', endedAt: '2026-12-11T04:00:00.000Z', scheduled: { routineId: r.id, occurrence: 2 }, exercises: LIFT });
  await engine.run('delete_workout', { workoutId: gone.output.workout.id });
  await engine.run('log_workout', { name: 'W', startedAt: '2026-12-11T05:00:00.000Z', endedAt: '2026-12-11T06:00:00.000Z', scheduled: null, exercises: LIFT });
  // Running, so not done.
  await engine.run('start_workout', { templateId: B, scheduled: { routineId: r.id, occurrence: 1 } });
  assert.deepEqual([...store.doneByRoutine([r]).get(r.id)!], [[0, '2026-12-07']]);
  const next = nextWorkouts([r], store.doneByRoutine([r]), now());
  assert.deepEqual(next.map((n) => [n.occurrence, n.templateId, n.status]), [[3, A, 'due']]);
});

test('an edit that moves workouts keeps the past and re-points the running workout', async () => {
  const { engine, A, B, saved } = await setup();
  const r = await saved(routine(A, B), null);
  await engine.run('log_workout', { name: 'W', startedAt: '2026-12-07T03:00:00.000Z', endedAt: '2026-12-07T04:00:00.000Z', scheduled: { routineId: r.id, occurrence: 0 }, exercises: LIFT });
  await engine.run('start_workout', { templateId: A, scheduled: { routineId: r.id, occurrence: 3 } });

  const edited = await saved({ ...r, schedule: { kind: 'weekly', days: { mon: A, thu: B } } }, r);
  assert.equal(edited.planFrom, '2026-12-14');
  assert.deepEqual(edited.history.map((h) => [h.date, h.templateId === A ? 'A' : 'B', h.status]), [
    ['2026-12-07', 'A', 'done'],
    ['2026-12-09', 'B', 'skipped'],
    ['2026-12-11', 'A', 'skipped'],
  ]);
  assert.deepEqual(readRunning(engine)?.scheduled, { routineId: r.id, occurrence: 0 }, "today's workout under the new plan");

  // No longer a workout for that template today: the running workout stops counting for it.
  await saved({ ...edited, schedule: { kind: 'weekly', days: { mon: B, thu: A } } }, edited);
  assert.equal(readRunning(engine)?.scheduled, null);
});

test('renaming or a new reminder moves nothing', async () => {
  const { engine, A, B, saved, pending } = await setup();
  const r = await saved(routine(A, B), null);
  await engine.run('log_workout', { name: 'W', startedAt: '2026-12-07T03:00:00.000Z', endedAt: '2026-12-07T04:00:00.000Z', scheduled: { routineId: r.id, occurrence: 0 }, exercises: LIFT });
  await engine.run('start_workout', { templateId: A, scheduled: { routineId: r.id, occurrence: 3 } });
  const edited = await saved({ ...r, name: 'PPL', reminder: { time: '07:00' } }, r);
  assert.equal(edited.planFrom, null);
  assert.deepEqual(edited.history, []);
  assert.deepEqual(readRunning(engine)?.scheduled, { routineId: r.id, occurrence: 3 });
  assert.equal(pending().at(-1), 'update_routine');
});

test('ending keeps the routine but nothing is due', async () => {
  const { engine, store, A, B, saved, now } = await setup();
  const r = await saved(routine(A, B), null);
  store.end(r.id);
  await engine.settled();
  const ended = store.get(r.id)!.routine;
  assert.ok(ended.endedAt);
  store.end(r.id);
  await engine.settled();
  assert.equal(store.get(r.id)!.routine.endedAt, ended.endedAt, 'ending twice keeps the first day');
  assert.equal(store.live().length, 1);
  assert.deepEqual(nextWorkouts(store.live(), store.doneByRoutine(store.live()), now()), []);
});

test('delete archives; restore brings it back; saving one deleted while its editor was open restores it', async () => {
  const { engine, store, A, B, saved, pending } = await setup();
  const r = await saved(routine(A, B), null);
  store.remove(r.id);
  await engine.settled();
  assert.deepEqual(store.live(), []);
  assert.equal(store.get(r.id)?.deleted, true);
  assert.equal(pending().at(-1), 'delete_routine');
  store.restore(r.id);
  await engine.settled();
  assert.equal(store.get(r.id)?.deleted, false);
  assert.equal(store.live().length, 1);

  store.remove(r.id);
  await engine.settled();
  const back = await saved({ ...r, name: 'Kept' }, r);
  assert.equal(back.id, r.id);
  assert.equal(back.name, 'Kept');
  assert.equal(store.get(r.id)?.deleted, false);
  assert.deepEqual(pending().slice(-2), ['restore_routine', 'update_routine']);
});

test("deleting a template a routine plans: the dry run names the routine before anything is deleted", async () => {
  const { engine, A, B, saved, pending } = await setup();
  await saved(routine(A, B), null);
  const templates = (await import('../templates/templates')).createTemplateStore(engine);
  const before = pending();
  assert.deepEqual(await templates.usedBy(A), ['Upper lower']);
  assert.deepEqual(pending(), before, 'a dry run queues nothing');
  assert.equal(templates.get(A)?.deleted, false);
});
