import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressed, progressionProblem, progressionSchema, suggestedProgression, targetsFor, type PastSession, type Progression } from './progression.ts';
import type { MetricId } from './metrics.ts';
import type { SetTypeId } from './set-types.ts';
import type { SetValues, WorkoutExercise } from './workout.ts';

const M: MetricId[] = ['load', 'reps'];
const rule = (o: Partial<Progression> = {}): Progression =>
  progressionSchema.parse({ climb: 'reps', from: 8, to: 12, step: 1, loadStepKg: 2.5, missLimit: 3, deloadPercent: 10, ...o });
const past = (...sets: [number, number, SetTypeId?][]): PastSession => ({ sets: sets.map(([load, reps, type = 'main']) => ({ type, values: { load, reps } })) });
const plan = (n: number, values: SetValues = { load: 60, reps: 10 }, type: SetTypeId = 'main') => Array.from({ length: n }, () => ({ type, values, restSec: 90 }));
const go = (r: Progression, history: PastSession[], planned = plan(3), metrics = M) => {
  const t = targetsFor(r, planned, metrics, history);
  return [t.step, t.sets.map((s) => [s.values.load, s.values.reps])];
};

test('reps climb one at a time, each set from its own last time; at the top the weight goes up', () => {
  assert.deepEqual(go(rule(), []), ['start', [[60, 8], [60, 8], [60, 8]]], 'the first time: the usual weight, at the bottom of the range');
  assert.deepEqual(go(rule(), [past([70, 9], [70, 8], [70, 8])]), ['more', [[70, 10], [70, 9], [70, 9]]]);
  assert.deepEqual(go(rule(), [past([70, 12], [70, 12], [70, 11])]), ['more', [[70, 12], [70, 12], [70, 12]]]);
  assert.deepEqual(go(rule(), [past([70, 12], [70, 13], [70, 12])]), ['heavier', [[72.5, 8], [72.5, 8], [72.5, 8]]]);
  // Short of the bottom: the bottom again, not a step from the miss.
  assert.deepEqual(go(rule(), [past([70, 6], [70, 5], [70, 5])]), ['same', [[70, 8], [70, 8], [70, 8]]]);
});

test('a range of one number is weight every time; no weight step is just more; no top is always more', () => {
  assert.deepEqual(go(rule({ from: 5, to: 5 }), [past([100, 5], [100, 5], [100, 5])]), ['heavier', [[102.5, 5], [102.5, 5], [102.5, 5]]]);
  assert.deepEqual(go(rule({ from: 5, to: 5 }), [past([100, 5], [100, 5], [100, 4])]), ['same', [[100, 5], [100, 5], [100, 5]]]);
  const reps = rule({ loadStepKg: null, missLimit: null, deloadPercent: null, to: null });
  assert.deepEqual(targetsFor(reps, plan(1, { reps: 10 }), ['reps'], [{ sets: [{ type: 'main', values: { reps: 40 } }] }]).sets[0]!.values, { reps: 41 });
  const plank = rule({ climb: 'duration', from: 30, to: 120, step: 10, loadStepKg: null, missLimit: null, deloadPercent: null });
  const held = (s: number): PastSession => ({ sets: [{ type: 'main', values: { duration: s } }] });
  assert.deepEqual([targetsFor(plank, plan(1, {}), ['duration'], [held(116)]).sets[0]!.values, targetsFor(plank, plan(1, {}), ['duration'], [held(125)]).step], [{ duration: 120 }, 'top']);
});

test('misses in a row at one weight make it lighter; a new weight starts the count again', () => {
  const miss = past([80, 6], [80, 6], [80, 5]);
  assert.equal(go(rule(), [miss, miss])[0], 'same');
  assert.deepEqual(go(rule(), [miss, miss, miss]), ['lighter', [[72.5, 8], [72.5, 8], [72.5, 8]]]);
  assert.equal(go(rule(), [miss, miss, past([77.5, 6])])[0], 'same');
  // At least one step lighter, whatever the percent rounds to.
  const light = past([5, 3]);
  assert.deepEqual(go(rule(), [light, light, light], plan(1)), ['lighter', [[2.5, 8]]]);
});

test('each side follows its own last time, and both must reach the top', () => {
  const sides = [...plan(1, {}, 'left'), ...plan(1, {}, 'right')];
  assert.deepEqual(go(rule(), [past([20, 12, 'left'], [20, 10, 'right'])], sides), ['more', [[20, 12], [20, 11]]]);
  assert.deepEqual(go(rule(), [past([20, 12, 'left'], [20, 12, 'right'])], sides), ['heavier', [[22.5, 8], [22.5, 8]]]);
});

test('a workout left half done is not the top, unless that is all they ever do; a pair and a set for both sides stand for each other', () => {
  assert.equal(go(rule(), [past([70, 12], [70, 12]), past([70, 11], [70, 11], [70, 11])])[0], 'same');
  assert.equal(go(rule(), [past([70, 12], [70, 12]), past([70, 11], [70, 11])])[0], 'heavier');
  assert.equal(go(rule(), [past([20, 12, 'left'], [20, 12, 'right'])], plan(1))[0], 'heavier');
  assert.equal(go(rule(), [past([20, 12, 'left'])], plan(1))[0], 'same');
});

test('an assisted lift done with no help left has reached the top', () => {
  const r = rule({ to: 12 });
  const done = (help: number): PastSession => ({ sets: [{ type: 'main', values: { assistance: help, reps: 12 } }] });
  const next = (help: number) => targetsFor(r, plan(1, { assistance: help, reps: 8 }), ['assistance', 'reps'], [done(help)]);
  assert.deepEqual([next(10).step, next(10).sets[0]!.values], ['heavier', { assistance: 7.5, reps: 8 }]);
  assert.deepEqual([next(0).step, next(0).sets[0]!.values], ['top', { assistance: 0, reps: 12 }]);
});

test('the rule can set up the sets: warm-ups as a part of the weight; fewer sets than it asks is not the top', () => {
  const r = rule({ sets: [{ type: 'warmup', loadPercent: 50, climb: 10, restSec: 30 }, { type: 'main' }, { type: 'main' }, { type: 'drop', loadPercent: 70, climb: 15, restSec: null }] as Progression['sets'] });
  const t = targetsFor(r, plan(1), M, [past([100, 12], [100, 12], [70, 15, 'drop'])]);
  assert.deepEqual(t.sets.map((s) => [s.type, s.values.load, s.values.reps, s.restSec, s.from]), [
    ['warmup', 52.5, 10, 30, null],
    ['main', 102.5, 8, 90, 0],
    ['main', 102.5, 8, 90, null],
    ['drop', 72.5, 15, 90, null],
  ]);
  assert.equal(targetsFor(r, plan(1), M, [past([100, 12])]).step, 'same');
});

test("help counts down: at the top there is less of it, and lighter means more", () => {
  const A: MetricId[] = ['assistance', 'reps'];
  const did = (kg: number, reps: number): PastSession => ({ sets: [{ type: 'main', values: { assistance: kg, reps } }] });
  assert.deepEqual(targetsFor(rule(), plan(1, {}), A, [did(20, 12)]).sets[0]!.values, { assistance: 17.5, reps: 8 });
  assert.deepEqual(targetsFor(rule(), plan(1, {}), A, [did(20, 5), did(20, 5), did(20, 5)]).sets[0]!.values, { assistance: 22.5, reps: 8 });
  assert.deepEqual(targetsFor(rule(), plan(1, {}), A, [did(1, 12)]).sets[0]!.values, { assistance: 0, reps: 8 });
});

test('a rule is checked by itself and against the exercise', () => {
  const bad = (o: object) => progressionSchema.safeParse({ ...rule(), ...o }).success;
  assert.ok(!bad({ to: 6 }) && !bad({ to: null }) && !bad({ from: 7.5 }) && !bad({ deloadPercent: null }));
  assert.ok(!bad({ sets: [{ type: 'main', loadPercent: 50 }] }) && !bad({ sets: [{ type: 'warmup', loadPercent: 50 }] }));
  const e = { name: 'Plank', metrics: ['duration'] as MetricId[], setTypes: ['main'] as SetTypeId[] };
  assert.match(progressionProblem(rule(), e)!.message, /doesn't record reps/);
  assert.match(progressionProblem(rule({ climb: 'duration' }), e)!.message, /records no weight/);
  for (const metrics of [['load', 'reps'], ['reps'], ['duration'], ['added_load', 'distance'], ['distance', 'duration'], ['level', 'calories']] as MetricId[][]) {
    const s = suggestedProgression({ metrics, defaults: {} })!;
    assert.ok(progressionSchema.safeParse(s).success, metrics.join());
    assert.equal(progressionProblem(s, { name: 'X', metrics, setTypes: ['main'] }), null);
  }
});

test('an exercise filled in keeps the ids, links and notes of its planned sets', () => {
  const e = { id: 'e', metrics: M, sets: plan(2).map((s, i) => ({ ...s, id: `s${i}`, note: i ? '' : 'pause', doneAt: null, templateSetId: `t${i}`, turn: null })) } as unknown as WorkoutExercise;
  const r = rule({ sets: [{ type: 'warmup' }, { type: 'main' }, { type: 'main' }] as Progression['sets'] });
  const p = progressed(e, r, [], () => 'new');
  assert.deepEqual(p.sets.map((s) => [s.id, s.templateSetId, s.note]), [['new', null, ''], ['s0', 't0', 'pause'], ['s1', 't1', '']]);
  assert.equal(p.progression, 'start');
});
