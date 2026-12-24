import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT, exerciseSeries, type Workout } from '@swole/shared';
import { chartPoints, liveSignature, withLive } from './liveSeries';

const facts = { name: 'Bench', metrics: ['load', 'reps'], bodyFraction: 0, setTypes: ['main'], defaults: {} };
const lookup = (id: string) => (id === 'bench' ? (facts as never) : undefined);

let n = 0;
function workout(id: string, day: number, sets: [load: number, reps: number, done: boolean][], copies = 1): Workout {
  const at = `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`;
  return {
    id,
    name: 'Push',
    note: '',
    startedAt: at,
    endedAt: null,
    updatedAt: at,
    bodyMassKg: 80,
    templateId: null,
    records: [],
    exercises: Array.from({ length: copies }, (_, c) => ({
      id: `${id}-e${c}`,
      exerciseId: 'bench',
      name: 'Bench',
      metrics: ['load', 'reps'],
      setTypes: ['main'],
      display: {},
      note: '',
      sets: sets.map(([load, reps, done]) => ({ id: `s${++n}`, type: 'main', values: { load, reps }, restSec: null, note: '', doneAt: done ? `${at.slice(0, 11)}10:0${n % 10}:00.000Z` : null })),
    })),
  } as unknown as Workout;
}
const series = (ws: Workout[]) => exerciseSeries(ws, 'bench', lookup, 80, COUNTED_BY_DEFAULT);
const heaviest = (c: ReturnType<typeof withLive>) => c.find((x) => x.metric === 'heaviest')!;

test('the running workout adds one last, live point per metric', () => {
  const past = [workout('a', 1, [[100, 5, true]]), workout('b', 2, [[102.5, 5, true]])];
  const now = workout('live', 3, [[105, 5, true], [110, 3, false]]);
  const c = heaviest(withLive(series(past), series([now]), 'live'));
  assert.equal(c.finished!.points.length, 2);
  assert.equal(c.live!.value, 105, 'only done sets count, so the open 110 kg set does not');
  const pts = chartPoints(c, 30);
  assert.deepEqual(pts.map((p) => [p.point.workoutId, p.live]), [['a', false], ['b', false], ['live', true]]);
});

test('no running workout, or none of its sets done: the chart is the finished one', () => {
  const past = [workout('a', 1, [[100, 5, true]])];
  assert.equal(heaviest(withLive(series(past), [], null)).live, null);
  const now = workout('live', 3, [[105, 5, false]]);
  assert.equal(liveSignature(now as Workout, 'bench'), null);
  assert.equal(heaviest(withLive(series(past), series([now]), 'live')).live, null);
});

test('first session ever: a chart with only the live point', () => {
  const now = workout('live', 3, [[60, 8, true]]);
  const c = heaviest(withLive([], series([now]), 'live'));
  assert.equal(c.finished, null);
  assert.deepEqual(chartPoints(c, 30).map((p) => p.live), [true]);
});

test('once the workout is in the log it shows once, solid', () => {
  const done = workout('live', 3, [[105, 5, true]]);
  const c = heaviest(withLive(series([workout('a', 1, [[100, 5, true]]), done]), series([done]), 'live'));
  assert.equal(c.live, null);
  assert.deepEqual(chartPoints(c, 30).map((p) => [p.point.workoutId, p.live]), [['a', false], ['live', false]]);
});

test('the window keeps the live point and drops the oldest finished one', () => {
  const past = Array.from({ length: 30 }, (_, i) => workout(`w${i}`, (i % 28) + 1, [[100 + i, 5, true]]));
  const c = heaviest(withLive(series(past), series([workout('live', 28, [[90, 5, true]])]), 'live'));
  const pts = chartPoints(c, 30);
  assert.equal(pts.length, 30);
  assert.equal(pts.at(-1)!.live, true);
  assert.equal(pts.filter((p) => p.live).length, 1);
});

test('two copies of the exercise in one workout make one live point, their best', () => {
  const now = workout('live', 3, [[100, 5, true], [107.5, 2, true]], 2);
  const c = heaviest(withLive([], series([now]), 'live'));
  assert.equal(c.live!.value, 107.5);
  const vol = withLive([], series([now]), 'live').find((x) => x.metric === 'session_volume');
  assert.equal(vol!.live!.value, 2 * (500 + 215), 'session totals add up both copies');
});

test('the signature moves with what the point depends on, and only that', () => {
  const w = workout('live', 3, [[100, 5, true], [100, 5, false]]) as unknown as Workout;
  const sig = liveSignature(w, 'bench');
  assert.ok(sig);
  const renamed = { ...w, name: 'Other' };
  assert.equal(liveSignature(renamed, 'bench'), sig, 'a rename does not redraw the chart');
  const openEdit = structuredClone(w);
  openEdit.exercises[0]!.sets[1]!.values.load = 120;
  assert.equal(liveSignature(openEdit, 'bench'), sig, 'editing an open set does not either');
  const doneEdit = structuredClone(w);
  doneEdit.exercises[0]!.sets[0]!.values.load = 120;
  assert.notEqual(liveSignature(doneEdit, 'bench'), sig);
  const reset = structuredClone(w);
  reset.exercises[0]!.sets[0]!.doneAt = null;
  assert.equal(liveSignature(reset, 'bench'), null, 'resetting the only done set removes the point');
  assert.equal(liveSignature(w, 'squat'), null);
});

test('a one-point window shows only the live point', () => {
  const c = heaviest(withLive(series([workout('a', 1, [[100, 5, true]])]), series([workout('live', 3, [[105, 5, true]])]), 'live'));
  assert.deepEqual(chartPoints(c, 1).map((p) => p.live), [true]);
});

test('the signature follows the logged columns of the exercise', () => {
  const w = workout('live', 3, [[100, 5, true]]) as unknown as Workout;
  const other = structuredClone(w);
  other.exercises[0]!.metrics = ['load', 'reps', 'rpe'] as never;
  assert.notEqual(liveSignature(other, 'bench'), liveSignature(w, 'bench'));
});
