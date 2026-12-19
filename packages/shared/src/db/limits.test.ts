// Limits read from the baseline's CHECKs (build spec §9.5, §10.2): the readers, the twin tables that
// must agree, and the command inputs and social limits that take them (review 1, finding 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { commandByName } from '../commands/index.ts';
import { MAX_DEFAULT_SET_COUNT, exercisePrefSchema, exerciseSchema } from '../exercises.ts';
import { routineSchema } from '../routines.ts';
import { templateSchema } from '../templates.ts';
import { SOCIAL_LIMITS } from '../social.ts';
import { REST_MAX_SEC, workoutExerciseSchema, workoutSchema, workoutSetSchema } from '../workout.ts';
import { lengthOf, rangeOf } from './limits.ts';

test('the readers take lengths and ranges from the CHECKs, and fail loudly on a column without one', () => {
  assert.deepEqual(lengthOf('templates', 'name'), { min: 1, max: 80 });
  assert.deepEqual(lengthOf('comments', 'body'), { min: 1, max: 500 });
  assert.deepEqual(lengthOf('reports', 'note'), { min: 0, max: 500 });
  assert.deepEqual(rangeOf('workouts', 'body_mass_kg'), { min: 20, max: 400 });
  assert.deepEqual(rangeOf('template_sets', 'rest_s'), { min: 0, max: 3600 });
  // A bound that waits on another column is no limit: a running workout's name may be empty.
  assert.deepEqual(lengthOf('workouts', 'name'), { min: 0, max: 80 });
  assert.equal(commandByName('start_workout')!.input.safeParse({ name: '' }).success, true);
  assert.throws(() => lengthOf('templates', 'created_at'), /no length CHECK/);
  assert.throws(() => rangeOf('templates', 'name'), /no range CHECK/);
});

test('twin tables keep the same limits, so one input schema serves both', () => {
  for (const c of ['note']) assert.deepEqual(lengthOf('template_sets', c), lengthOf('workout_sets', c));
  assert.deepEqual(lengthOf('template_exercises', 'note'), lengthOf('workout_exercises', 'note'));
  assert.deepEqual(rangeOf('template_sets', 'rest_s'), rangeOf('workout_sets', 'rest_s'));
  assert.deepEqual(rangeOf('template_sets', 'rest_s'), rangeOf('exercise_preferences', 'rest_s'));
});

test('constants and inputs take the database limits', () => {
  assert.equal(REST_MAX_SEC, rangeOf('template_sets', 'rest_s').max);
  assert.equal(MAX_DEFAULT_SET_COUNT, rangeOf('exercises', 'default_set_count').max);
  assert.equal(SOCIAL_LIMITS.captionMax, lengthOf('shares', 'caption').max);
  assert.equal(SOCIAL_LIMITS.commentMax, lengthOf('comments', 'body').max);
  assert.equal(SOCIAL_LIMITS.bioMax, lengthOf('privacy_settings', 'bio').max);
  assert.equal(SOCIAL_LIMITS.reportNoteMax, lengthOf('reports', 'note').max);
  // As an agent sees them (the MCP tool's JSON schema) and as the input parses.
  const json = z.toJSONSchema(commandByName('create_template')!.input, { io: 'input' }) as unknown as { properties: { name: { maxLength: number; minLength: number } } };
  assert.deepEqual([json.properties.name.minLength, json.properties.name.maxLength], [1, lengthOf('templates', 'name').max]);
  const max = lengthOf('workouts', 'note').max;
  const log = commandByName('log_workout')!.input;
  const base = { name: 'A', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [{ exerciseId: 'cat-x', sets: [] }] };
  assert.ok(log.safeParse({ ...base, note: 'x'.repeat(max) }).success);
  assert.equal(log.safeParse({ ...base, note: 'x'.repeat(max + 1) }).error?.issues[0]?.path[0], 'note');
  const pref = commandByName('set_exercise_preference')!.input;
  assert.equal(pref.safeParse({ exerciseId: 'cat-x', restSec: REST_MAX_SEC + 1 }).error?.issues[0]?.path[0], 'restSec');
});

test('the stored documents take the same limits as their columns', () => {
  const lengths = (schema: z.ZodType) => {
    const j = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as { properties: Record<string, { minLength?: number; maxLength?: number; items?: { minLength?: number; maxLength?: number } }> };
    return (field: string) => {
      const f = j.properties[field]!.items ?? j.properties[field]!;
      return { min: f.minLength ?? 0, max: f.maxLength };
    };
  };
  const cases: [z.ZodType, string, string, string][] = [
    [templateSchema, 'name', 'templates', 'name'],
    [templateSchema, 'note', 'templates', 'note'],
    [routineSchema, 'name', 'routines', 'name'],
    [routineSchema, 'note', 'routines', 'note'],
    [exerciseSchema, 'name', 'exercises', 'name'],
    [exerciseSchema, 'aliases', 'exercise_aliases', 'alias'],
    [exerciseSchema, 'description', 'exercises', 'description'],
    [exercisePrefSchema, 'note', 'exercise_preferences', 'note'],
    [workoutSchema, 'name', 'workouts', 'name'],
    [workoutSchema, 'note', 'workouts', 'note'],
    [workoutExerciseSchema, 'note', 'workout_exercises', 'note'],
    [workoutSetSchema, 'note', 'workout_sets', 'note'],
  ];
  for (const [schema, field, table, column] of cases) assert.deepEqual(lengths(schema)(field), lengthOf(table, column), `${table}.${column}`);
});
