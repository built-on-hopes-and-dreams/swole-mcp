import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, resolveUnits } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { climbText, firstForm, formOf, previewRule, restyled, ruleLine, ruleOf, ruleSentences } from './progression';

const ME = '00000000-0000-4000-8000-000000000001';
const units = resolveUnits(null);
const bench = exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], defaults: { load: 60, reps: 8 } });
const plank = exerciseSchema.parse({ id: 'cat-plank', name: 'Plank', metrics: ['duration'], defaults: { duration: 30 } });

test('the first weight step is a plate of the unit the exercise is loaded in', () => {
  assert.equal(firstForm(bench, units)!.loadStepKg, 2.5);
  assert.equal(firstForm(bench, units, { load: 'lb' })!.loadStepKg, 5 * 0.45359237);
});

test('the first form for a weighted lift is reps, then weight; its rule is valid and reads plainly', () => {
  const f = firstForm(bench, units)!;
  assert.equal(f.style, 'range');
  const { rule } = ruleOf(f, bench);
  assert.equal(ruleLine(rule!, bench, units), '8 to 12 reps, then +2.5 kg');
  assert.match(ruleSentences(rule!, bench, units)[1]!, /When every set reaches 12 reps, the weight goes up by 2\.5 kg and you start again at 8 reps\./);
  assert.deepEqual(formOf(rule!), { ...f, sets: [] });
});

test('each way of moving on keeps the numbers that still make sense', () => {
  const f = firstForm(bench, units)!;
  const linear = restyled({ ...f, from: 5 }, 'weight', bench, units);
  assert.equal(ruleLine(ruleOf(linear, bench).rule!, bench, units), '5 reps, +2.5 kg every time');
  const back = restyled(linear, 'range', bench, units);
  assert.equal(ruleLine(ruleOf(back, bench).rule!, bench, units), '5 to 9 reps, then +2.5 kg');
  const more = restyled(back, 'more', bench, units);
  assert.equal(ruleOf(more, bench).rule!.loadStepKg, null);
  const hold = firstForm(plank, units)!;
  assert.equal(ruleLine(ruleOf(hold, plank).rule!, plank, units), 'Always 0:05 more, from 0:30');
  assert.equal(ruleOf(restyled(hold, 'range', plank, units), plank).rule!.to, 50);
  assert.equal(climbText('reps', 1, bench, units), '1 rep');
});

test('what is missing or wrong is said at its field', () => {
  const f = firstForm(bench, units)!;
  assert.deepEqual(Object.keys(ruleOf({ ...f, from: null, to: null }, bench).errors!), ['from', 'to']);
  assert.ok(ruleOf({ ...f, to: 4 }, bench).errors!.to);
  assert.ok(ruleOf({ ...f, deloadPercent: 95 }, bench).errors!.deloadPercent);
  assert.ok(ruleOf({ ...f, sets: [{ type: 'warmup', loadPercent: 50, climb: null, restSec: null }] }, bench).errors!.sets);
});

test('the preview is what a workout started now gets', async () => {
  const { engine } = testEngine(ME, { catalog: [catalogOf([bench])] });
  const rule = ruleOf(firstForm(bench, units)!, bench).rule!;
  assert.equal(previewRule(engine, bench.id, rule)!.targets.step, 'start');
  await engine.run('log_workout', {
    name: 'W', startedAt: '2026-12-20T10:00:00.000Z', endedAt: '2026-12-20T11:00:00.000Z',
    exercises: [{ exerciseId: bench.id, sets: [12, 12, 12].map((reps) => ({ values: { load: 60, reps } })) }],
  });
  const next = previewRule(engine, bench.id, rule)!;
  assert.equal(next.targets.step, 'heavier');
  await engine.run('set_exercise_preference', { exerciseId: bench.id, progression: rule });
  const { output } = await engine.run<{ workoutId?: string; workout?: { id: string } }>('start_workout', { templateId: null, startedAt: new Date().toISOString() });
  const id = output.workout?.id ?? output.workoutId ?? String(engine.read('workouts', { ended_at: null })[0]!.id);
  await engine.run('add_workout_exercise', { workoutId: id, exerciseId: bench.id });
  const e = engine.aggregate('workout', { id })!.value.exercises[0]!;
  assert.equal(e.progression, 'heavier');
  assert.deepEqual(e.sets.map((s) => s.values), next.targets.sets.map((s) => s.values));
  assert.deepEqual(e.sets[0]!.values, { load: 62.5, reps: 8 });
});
