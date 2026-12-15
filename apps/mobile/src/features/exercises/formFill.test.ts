import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_FILL, fillFields, undoFill, type FormFill } from './formFill';

type Form = { equipment: string[]; pattern: string; metrics: string[] };
const start: Form = { equipment: [], pattern: 'other', metrics: ['load', 'reps'] };

test('fields fill in as they come, never over what the user set', () => {
  let fill: FormFill<Form> = NO_FILL;
  let form = start;
  ({ form, fill } = fillFields(form, new Set(), { equipment: ['dumbbell'] }, fill));
  assert.deepEqual(form.equipment, ['dumbbell']);
  // The user picks the movement themselves; the assistant's later pattern doesn't replace it.
  form = { ...form, pattern: 'lunge' };
  ({ form, fill } = fillFields(form, new Set<keyof Form>(['pattern']), { equipment: ['dumbbell'], pattern: 'squat', metrics: ['reps'] }, fill));
  assert.deepEqual(form, { equipment: ['dumbbell'], pattern: 'lunge', metrics: ['reps'] });
  assert.deepEqual(fill.before, { equipment: [], metrics: ['load', 'reps'] });
});

test('undo puts back only the fields still as the assistant left them', () => {
  let { form, fill } = fillFields(start, new Set(), { equipment: ['dumbbell'], pattern: 'squat', metrics: ['reps'] }, NO_FILL);
  // The user changes the equipment after the fill.
  form = { ...form, equipment: ['kettlebell'] };
  assert.deepEqual(undoFill(form, fill), { equipment: ['kettlebell'], pattern: 'other', metrics: ['load', 'reps'] });
  // A second answer (the name changed) still undoes to the form before the first one.
  ({ form, fill } = fillFields(start, new Set(), { pattern: 'squat' }, NO_FILL));
  ({ form, fill } = fillFields(form, new Set(), { pattern: 'hip-hinge' }, fill));
  assert.equal(undoFill(form, fill).pattern, 'other');
});
