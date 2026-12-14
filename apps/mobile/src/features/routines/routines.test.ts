import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { nextWorkouts, type Routine, type ScheduledRef } from '@swole/shared';
import { testDb } from '../../../test/node-sqlite';
import { createRoutineStore } from './routines';

// Monday 14 Dec 2026, 15:30 in Kolkata.
let clock = Date.parse('2026-12-14T10:00:00.000Z');
const now = () => (clock += 1000);
const A = randomUUID();
const B = randomUUID();

const routine = (over: Partial<Routine> = {}): Routine => ({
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

function setup() {
  const db = testDb();
  const kicks: number[] = [];
  let running: { scheduled: ScheduledRef | null; templateId: string | null } | null = null;
  const store = createRoutineStore(db, {
    kick: () => kicks.push(1),
    now,
    running: { get: () => running, set: (s) => (running = running && { ...running, scheduled: s }) },
  });
  const outbox = () => db.sql.getAllSync<{ entity: string; op: string; doc: string | null }>('SELECT entity, op, doc FROM outbox ORDER BY seq');
  const workout = (startedAt: string, endedAt: string | null, scheduled: ScheduledRef | null, deleted = false) => {
    const id = randomUUID();
    db.sql.runSync(
      'INSERT INTO workouts (id, started_at, ended_at, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      startedAt,
      endedAt,
      JSON.stringify({ id, startedAt, endedAt, exercises: [], scheduled }),
      startedAt,
      deleted ? startedAt : null,
    );
  };
  return { db, store, kicks, outbox, workout, run: (r: typeof running) => (running = r), running: () => running };
}

test('a new routine saves clean, is listed and queued for sync', () => {
  const { store, kicks, outbox } = setup();
  const saved = store.save(routine({ planFrom: '2026-12-10', history: [{ date: '2026-12-09', templateId: A, status: 'done' }] }));
  assert.equal(saved.planFrom, null, 'a new routine starts clean');
  assert.deepEqual(saved.history, []);
  assert.deepEqual(store.live().map((r) => r.id), [saved.id]);
  assert.deepEqual(outbox().map((o) => [o.entity, o.op]), [['routine', 'upsert']]);
  assert.equal(kicks.length, 1);
});

test('done workouts: only finished, not deleted, for this routine', () => {
  const { store, workout } = setup();
  const r = store.save(routine());
  workout('2026-12-07T03:00:00.000Z', '2026-12-07T04:00:00.000Z', { routineId: r.id, occurrence: 0 });
  workout('2026-12-09T03:00:00.000Z', null, { routineId: r.id, occurrence: 1 });
  workout('2026-12-11T03:00:00.000Z', '2026-12-11T04:00:00.000Z', { routineId: r.id, occurrence: 2 }, true);
  workout('2026-12-11T03:00:00.000Z', '2026-12-11T04:00:00.000Z', { routineId: randomUUID(), occurrence: 2 });
  workout('2026-12-11T05:00:00.000Z', '2026-12-11T06:00:00.000Z', null);
  assert.deepEqual([...store.doneByRoutine([r]).get(r.id)!], [[0, '2026-12-07']]);
  const next = nextWorkouts([r], store.doneByRoutine([r]), clock);
  assert.deepEqual(next.map((n) => [n.occurrence, n.templateId, n.status]), [[3, A, 'due']]);
});

test('an edit that moves workouts keeps the past and re-points the running workout', () => {
  const { store, workout, run, running } = setup();
  const r = store.save(routine());
  workout('2026-12-07T03:00:00.000Z', '2026-12-07T04:00:00.000Z', { routineId: r.id, occurrence: 0 });
  run({ scheduled: { routineId: r.id, occurrence: 3 }, templateId: A });

  const edited = store.save({ ...r, schedule: { kind: 'weekly', days: { mon: A, thu: B } } });
  assert.equal(edited.planFrom, '2026-12-14');
  assert.deepEqual(edited.history.map((h) => [h.date, h.templateId === A ? 'A' : 'B', h.status]), [
    ['2026-12-07', 'A', 'done'],
    ['2026-12-09', 'B', 'skipped'],
    ['2026-12-11', 'A', 'skipped'],
  ]);
  assert.deepEqual(running()?.scheduled, { routineId: r.id, occurrence: 0 }, "today's workout under the new plan");

  // No longer a workout for that template today: the running workout stops counting for it.
  store.save({ ...edited, schedule: { kind: 'weekly', days: { mon: B, thu: A } } });
  assert.equal(running()?.scheduled, null);
});

test('renaming or a new reminder moves nothing', () => {
  const { store, workout, run, running } = setup();
  const r = store.save(routine());
  workout('2026-12-07T03:00:00.000Z', '2026-12-07T04:00:00.000Z', { routineId: r.id, occurrence: 0 });
  run({ scheduled: { routineId: r.id, occurrence: 3 }, templateId: A });
  const edited = store.save({ ...r, name: 'PPL', reminder: { time: '07:00' } });
  assert.equal(edited.planFrom, null);
  assert.deepEqual(edited.history, []);
  assert.deepEqual(running()?.scheduled, { routineId: r.id, occurrence: 3 });
});

test('ending keeps the routine but nothing is due', () => {
  const { store } = setup();
  const r = store.save(routine());
  const ended = store.end(r.id)!;
  assert.ok(ended.endedAt);
  assert.equal(store.end(r.id)!.endedAt, ended.endedAt, 'ending twice keeps the first day');
  assert.equal(store.live().length, 1);
  assert.deepEqual(nextWorkouts(store.live(), store.doneByRoutine(store.live()), clock), []);
});

test('delete is a tombstone with the document; restore brings it back', () => {
  const { store, outbox } = setup();
  const r = store.save(routine());
  store.remove(r.id);
  assert.deepEqual(store.live(), []);
  assert.equal(store.get(r.id)?.deleted, true);
  const last = outbox().at(-1)!;
  assert.equal(last.op, 'delete');
  assert.equal(JSON.parse(last.doc!).id, r.id);
  store.remove(r.id);
  assert.equal(outbox().length, 1, 'deleting again queues nothing');
  const back = store.restore(r.id)!;
  assert.equal(back.id, r.id);
  assert.equal(store.get(r.id)?.deleted, false);
  assert.equal(outbox().at(-1)!.op, 'upsert');
});
