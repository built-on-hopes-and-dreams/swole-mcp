import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, resolveUnits } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { climbText, firstForm, formOf, previewRule, restyled, ruleLine, ruleOf, styleOf, stylesOf, typeAbout, typeMoves, typeName } from './progression';

const ME = '00000000-0000-4000-8000-000000000001';
const units = resolveUnits(null);
const bench = exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], defaults: { load: 60, reps: 8 } });
const plank = exerciseSchema.parse({ id: 'cat-plank', name: 'Plank', metrics: ['duration'], defaults: { duration: 30 } });

test('the first weight step is a plate of the unit the exercise is loaded in', () => {
  assert.equal(firstForm(bench, units)!.loadStepKg, 2.5);
  assert.equal(firstForm(bench, units, { load: 'lb' })!.loadStepKg, 5 * 0.45359237);
});

test('the first form for a weighted lift is reps, then weight; its rule is valid and reads in one line', () => {
  const f = firstForm(bench, units)!;
  assert.equal(f.style, 'double');
  const { rule } = ruleOf(f, bench);
  assert.equal(ruleLine(rule!, bench, units), '8–12 reps, +2.5 kg');
  assert.deepEqual(formOf(rule!), { ...f, sets: [] });
});

test('each way of moving on keeps the numbers that still make sense', () => {
  const f = firstForm(bench, units)!;
  const linear = restyled({ ...f, from: 5 }, 'linear', bench, units);
  assert.equal(ruleLine(ruleOf(linear, bench).rule!, bench, units), '5 reps, +2.5 kg');
  const back = restyled(linear, 'double', bench, units);
  assert.equal(ruleLine(ruleOf(back, bench).rule!, bench, units), '5–9 reps, +2.5 kg');
  const more = restyled(back, 'open', bench, units);
  assert.equal(ruleOf(more, bench).rule!.loadStepKg, null);
  assert.equal(ruleLine(ruleOf(more, bench).rule!, bench, units), '5 reps, +1 rep');
  const capped = restyled(more, 'capped', bench, units);
  assert.deepEqual([ruleOf(capped, bench).rule!.to, ruleOf(capped, bench).rule!.loadStepKg], [9, null]);
  assert.equal(ruleOf(restyled(capped, 'double', bench, units), bench).rule!.loadStepKg, 2.5);
  const hold = firstForm(plank, units)!;
  assert.equal(ruleLine(ruleOf(hold, plank).rule!, plank, units), '0:30, +0:05');
  assert.equal(ruleOf(restyled(hold, 'capped', plank, units), plank).rule!.to, 50);
  assert.equal(climbText('reps', 1, bench, units), '1 rep');
});

test('every kind has one name, and a rule is read back as the kind it was made as', () => {
  assert.deepEqual(stylesOf(bench).map((s) => typeName(s, 'reps')), ['Double progression', 'Linear progression', 'Rep progression', 'Capped progression']);
  assert.deepEqual(stylesOf(plank).map((s) => typeName(s, 'duration')), ['Time progression', 'Capped progression']);
  assert.deepEqual(stylesOf(bench).map((s) => typeMoves(s, 'reps', bench)), ['Reps + load', 'Load', 'Reps', 'Reps']);
  for (const e of [bench, plank]) {
    const f = firstForm(e, units)!;
    for (const s of stylesOf(e)) assert.equal(styleOf(ruleOf(restyled(f, s, e, units), e).rule!), s);
  }
  // A linear rule's unused step never turns into another kind's increment.
  const jump = exerciseSchema.parse({ id: 'cat-jump', name: 'Weighted box jump', metrics: ['load', 'height'], defaults: { load: 10, height: 0.5 } });
  const saved = ruleOf(restyled(firstForm(jump, units)!, 'linear', jump, units), jump).rule!;
  assert.equal(ruleOf(restyled(formOf(saved), 'double', jump, units), jump).rule!.step, 0.05);
  const climber = exerciseSchema.parse({ id: 'cat-stairs', name: 'Stairs', metrics: ['level'], defaults: { level: 5 } });
  const open = firstForm(climber, units)!;
  assert.equal(ruleLine(ruleOf(open, climber).rule!, climber, units), 'level 5, +1');
  assert.equal(ruleLine(ruleOf(restyled(open, 'capped', climber, units), climber).rule!, climber, units), 'level 5–9, +1');
  const dips = exerciseSchema.parse({ id: 'cat-dips', name: 'Assisted dips', metrics: ['assistance', 'reps'], defaults: { assistance: 20, reps: 8 } });
  assert.match(typeAbout('double', 'reps', dips), /assistance drops and reps go back to the min/);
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
