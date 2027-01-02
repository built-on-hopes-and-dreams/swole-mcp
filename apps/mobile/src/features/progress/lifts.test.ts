// The lifts Progress follows: the ones to pick from (finished, with an e1RM), the phone-local choice in order, the
// most trained until the user picks, and each lift's e1RM per session with relative strength only where the workout
// had a body weight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, resolveUnits, type Exercise } from '@swole/shared';
import { testEngine } from '../../../test/node-sqlite';
import { bundledExerciseRelease } from '../../data/catalog';
import type { Engine } from '../../data/engine';
import { createExerciseLibrary } from '../exercises/library';
import { chosenLifts, linesOf, liftCandidates, liftText, liftTrend, liftsOf, mostTrained, movedLift, toggleLift, weekBests } from './lifts';

const ME = '00000000-0000-4000-8000-000000000071';
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const tick = () => new Date((clock += 3_600_000)).toISOString();
const ex = (id: string, over: Partial<Exercise> = {}): Exercise => exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over });

function setup() {
  const { engine } = testEngine(ME, { catalog: [bundledExerciseRelease({ version: 1, exercises: [ex('cat-bench', { name: 'Bench' }), ex('cat-squat', { name: 'Squat' }), ex('cat-plank', { name: 'Plank', metrics: ['duration'] })], retired: [] }, null)] });
  return { engine, library: createExerciseLibrary(engine, { now: tick }) };
}

async function log(engine: Engine, exerciseId: string, values: Record<string, number>, bodyMassKg: number | null) {
  const startedAt = tick();
  const endedAt = tick();
  await engine.run('log_workout', { name: 'W', startedAt, endedAt, bodyMassKg, exercises: [{ exerciseId, sets: [{ values, doneAt: endedAt }] }] });
}

test('lifts to pick: finished exercises with an estimated 1-rep max, by name', async () => {
  const { engine, library } = setup();
  await log(engine, 'cat-squat', { load: 100, reps: 5 }, null);
  await log(engine, 'cat-plank', { duration: 60 }, null);
  await log(engine, 'cat-bench', { load: 60, reps: 5 }, null);
  assert.deepEqual(liftCandidates(engine, library).map((c) => c.id), ['cat-bench', 'cat-squat']);
});

test('the choice stays on this phone, in the order picked; unpicking removes it', () => {
  const { engine } = setup();
  toggleLift(engine, 'cat-squat', true);
  toggleLift(engine, 'cat-bench', true);
  toggleLift(engine, 'cat-squat', true);
  assert.deepEqual(chosenLifts(engine), ['cat-bench', 'cat-squat']);
  toggleLift(engine, 'cat-bench', false);
  assert.deepEqual(chosenLifts(engine), ['cat-squat']);
});

test('each lift’s e1RM per session; relative strength only where the workout had a body weight', async () => {
  const { engine, library } = setup();
  await log(engine, 'cat-bench', { load: 60, reps: 5 }, 80);
  await log(engine, 'cat-bench', { load: 70, reps: 1 }, null);
  const { lifts, sessions } = liftsOf(engine, library, ['cat-bench'], null);
  assert.equal(lifts[0]!.points.length, 2);
  assert.equal(lifts[0]!.name, 'Bench', 'as the library names it, not the id logged');
  assert.equal(lifts[0]!.points[0]!.value, 70, '60 kg × 5 is 70 kg e1RM');
  assert.deepEqual(lifts[0]!.relative.map((p) => p.value), [70 / 80]);
  assert.equal(sessions.length, 2);
  assert.match(sessions[0]!.day, /^2026-12-0\d$/);
});

test('until the user picks, the lifts trained in the most workouts of the last 12 weeks; never one with no 1-rep max', async () => {
  const { engine, library } = setup();
  assert.deepEqual(mostTrained(engine, library, '2026-12-02'), []);
  await log(engine, 'cat-bench', { load: 60, reps: 5 }, null);
  for (let i = 0; i < 2; i++) await log(engine, 'cat-squat', { load: 100, reps: 5 }, null);
  for (let i = 0; i < 3; i++) await log(engine, 'cat-plank', { duration: 60 }, null);
  assert.deepEqual(mostTrained(engine, library, '2026-12-03'), ['cat-squat', 'cat-bench']);
  assert.deepEqual(mostTrained(engine, library, '2027-06-01'), [], 'long ago is not lately');
});

test('a lift reads in the unit its exercise shows, and moves from its first week’s best to its last’s, whatever a light day says', () => {
  const units = resolveUnits({ system: 'metric', custom: {} });
  const at = (d: number, value: number) => ({ workoutId: `w${d}`, at: `2026-12-0${d}T10:00:00.000Z`, value });
  const points = [at(1, 90), at(4, 100), at(6, 104)];
  const weeks = [{ from: '2026-11-29', to: '2026-12-05' }, { from: '2026-12-06', to: '2026-12-12' }];
  // Two on the 6th and a light day on the 8th: the week is at its best, 104.
  const more = [...points, at(6, 90), at(8, 80)];
  assert.deepEqual(weekBests(more, weeks).map((p) => p.value), [100, 104]);
  assert.equal(movedLift({ display: {} }, weekBests(more, weeks), units), '+4 kg');
  assert.equal(movedLift({ display: {} }, weekBests(more, weeks.slice(1)), units), null, 'one week has not moved');
  assert.equal(movedLift({ display: {} }, [at(1, 100), at(2, 100)], units), 'No change');
  assert.match(liftText({ display: { load: 'lb' } }, 100, units), /^220(\.5)? lb$/);
});

test('a lift moves along its line: a light last week is left out, with the day it goes to', () => {
  const units = resolveUnits({ system: 'metric', custom: {} });
  const weeks = [{ from: '2026-11-23', to: '2026-11-29' }, { from: '2026-11-30', to: '2026-12-06' }, { from: '2026-12-07', to: '2026-12-13' }, { from: '2026-12-14', to: '2026-12-20' }];
  const on = (days: [string, number][]) => days.map(([day, kg]) => ({ workoutId: day, at: `${day}T10:00:00.000Z`, day, kg, reps: 1 }));
  const says = (days: [string, number][]) => movedLift({ display: {} }, on(days).map((p) => ({ workoutId: p.workoutId, at: p.at, value: p.kg })), units, linesOf({ best: [{ side: null, points: on(days) }] }, weeks));
  assert.equal(says([['2026-11-23', 100], ['2026-12-02', 102], ['2026-12-11', 104], ['2026-12-20', 106]]), '+6 kg');
  assert.equal(says([['2026-11-23', 100], ['2026-12-01', 104], ['2026-12-09', 108], ['2026-12-18', 70], ['2026-12-20', 70]]), '+8 kg to 9 Dec');
  assert.equal(says([['2026-12-01', 100], ['2026-12-10', 100], ['2026-12-20', 80]]), null, 'lower in the last workout only: no trend, as on the body');
  assert.equal(says([['2026-12-10', 100], ['2026-12-20', 104]]), '+4 kg', 'two workouts, as before');
  const arm = (by: number) => on([['2026-11-23', 20], ['2026-12-02', 20 + by], ['2026-12-11', 20 + 2 * by], ['2026-12-20', 20 + 3 * by]]);
  assert.equal(movedLift({ display: {} }, [], units, linesOf({ best: [{ side: 'left', points: arm(2) }, { side: 'right', points: arm(0) }] }, weeks)), 'Left +6 kg, right no change');
});

test('a lift is drawn workout by workout from the second one on, two on one day too, and week by week once there are many', () => {
  const weeks = [{ from: '2026-11-29', to: '2026-12-05' }, { from: '2026-12-06', to: '2026-12-12' }];
  const at = (day: number, hour: number, value: number) => ({ workoutId: `${day}-${hour}`, at: `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`, value });
  const trend = (points: ReturnType<typeof at>[]) => liftTrend({ points, relative: points.slice(1) }, weeks);
  assert.deepEqual(trend([]), { points: [], relative: [] });
  assert.deepEqual(trend([at(8, 8, 40), at(8, 12, 44), at(20, 8, 90)]).points.map((p) => p.value), [40, 44], 'both of one day, none outside the range');
  const many = Array.from({ length: 13 }, (_, i) => at(1 + Math.floor(i / 2), 8 + (i % 2) * 4, i % 2 ? 80 : 100 + i));
  assert.deepEqual(trend(many.slice(0, 12)).points.length, 12);
  assert.deepEqual(trend(many).points.map((p) => p.value), [108, 112], 'the best of each week');
  assert.deepEqual(trend(many).relative.map((p) => p.value), [108, 112], 'its share of body weight goes the same way');
});

test('a workout with no body weight counts its bodyweight lifts at the latest one, and has no share of body weight; a lift nobody logged is left out', async () => {
  const { engine } = testEngine(ME, { catalog: [bundledExerciseRelease({ version: 1, exercises: [ex('cat-pull', { name: 'Pull-up', metrics: ['reps'], bodyFraction: 1 })], retired: [] }, null)] });
  const library = createExerciseLibrary(engine, { now: tick });
  await log(engine, 'cat-pull', { reps: 1 }, null);
  const { lifts } = liftsOf(engine, library, ['cat-pull', 'cat-gone'], 80);
  assert.deepEqual(lifts.map((l) => [l.id, l.points.map((p) => p.value), l.relative.length]), [['cat-pull', [80], 0]]);
});
