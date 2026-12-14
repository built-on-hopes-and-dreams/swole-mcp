/// <reference types="node" />
// The assistant's streamed fill on a form (useFormFill), run in Node: fields go in as they arrive,
// never over one the user set; a failed answer takes back only its own fields; a new name replaces
// the earlier name's; Undo blocks only the name its fields came from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create } from 'react-test-renderer';
import { useState } from 'react';
import type { ExerciseFill } from './AssistantSearch';
import { useFormFill } from './useFormFill';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Form = { equipment: string[]; pattern: string };
const START: Form = { equipment: [], pattern: 'other' };

function harness(enabled = true) {
  const seen: { form: Form; hook: ReturnType<typeof useFormFill<Form>>; set: (f: Form) => void } = {} as never;
  function Form({ fill }: { fill: ExerciseFill | null }) {
    const [form, setForm] = useState<Form>(START);
    const hook = useFormFill<Form>({
      fill,
      enabled,
      read: () => form,
      write: setForm,
      fieldsOf: (f) => ({ ...(f.equipment ? { equipment: [...f.equipment] } : {}), ...(f.movementPattern ? { pattern: f.movementPattern } : {}) }),
    });
    seen.form = form;
    seen.hook = hook;
    seen.set = setForm;
    return null;
  }
  let r!: ReturnType<typeof create>;
  const show = async (fill: ExerciseFill | null) => {
    await act(async () => {
      if (r) r.update(<Form fill={fill} />);
      else r = create(<Form fill={fill} />);
    });
  };
  return { seen, show };
}

const part = (name: string, fields: ExerciseFill['fields']): ExerciseFill => ({ name, fields, done: false });
const done = (name: string, fields: ExerciseFill['fields']): ExerciseFill => ({ name, fields, done: true });
const failed = (name: string): ExerciseFill => ({ name, fields: {}, done: true, failed: true });

test('fields go in as they stream, never over one the user set', async () => {
  const { seen, show } = harness();
  await show(null);
  await act(async () => seen.hook.touch('pattern'));
  await act(async () => seen.set({ ...seen.form, pattern: 'squat' }));
  await show(part('Sled push', { equipment: ['sled'] }));
  assert.deepEqual(seen.form, { equipment: ['sled'], pattern: 'squat' });
  await show(done('Sled push', { equipment: ['sled'], movementPattern: 'carry' }));
  assert.deepEqual(seen.form, { equipment: ['sled'], pattern: 'squat' });
  assert.equal(seen.hook.filledAny, true);
});

test('a failed answer takes back what of it streamed in', async () => {
  const { seen, show } = harness();
  await show(part('Sled push', { equipment: ['sled'] }));
  assert.deepEqual(seen.form.equipment, ['sled']);
  await show(failed('Sled push'));
  assert.deepEqual(seen.form, START);
  assert.equal(seen.hook.filledAny, false);
});

test("a new name's answer replaces the earlier name's fields, and its failure leaves them", async () => {
  const { seen, show } = harness();
  await show(done('Sled push', { equipment: ['sled'], movementPattern: 'carry' }));
  await show(failed('Sled pull'));
  assert.deepEqual(seen.form, { equipment: ['sled'], pattern: 'carry' });
  await show(part('Sled pull', { equipment: ['cable'] }));
  // Pattern came from the earlier name and the new answer hasn't given one: it goes back.
  assert.deepEqual(seen.form, { equipment: ['cable'], pattern: 'other' });
});

test('Undo blocks only the name its fields came from', async () => {
  const { seen, show } = harness();
  await show(done('Sled push', { equipment: ['sled'] }));
  await act(async () => seen.hook.undo());
  assert.deepEqual(seen.form, START);
  await show(done('sled PUSH', { equipment: ['sled'] }));
  assert.deepEqual(seen.form, START);
  await show(done('Sled pull', { equipment: ['cable'] }));
  assert.deepEqual(seen.form.equipment, ['cable']);
});

test('Undo keeps a field the user changed after the fill', async () => {
  const { seen, show } = harness();
  await show(done('Sled push', { equipment: ['sled'], movementPattern: 'carry' }));
  await act(async () => seen.set({ ...seen.form, pattern: 'lunge' }));
  await act(async () => seen.hook.undo());
  assert.deepEqual(seen.form, { equipment: [], pattern: 'lunge' });
});

test('a failed answer keeps a streamed field the user has changed since', async () => {
  const { seen, show } = harness();
  await show(part('Sled push', { equipment: ['sled'], movementPattern: 'carry' }));
  await act(async () => seen.set({ ...seen.form, pattern: 'lunge' }));
  await show(failed('Sled push'));
  assert.deepEqual(seen.form, { equipment: [], pattern: 'lunge' });
});

test('an existing exercise is never filled', async () => {
  const { seen, show } = harness(false);
  await show(done('Sled push', { equipment: ['sled'] }));
  assert.deepEqual(seen.form, START);
  assert.equal(seen.hook.filledAny, false);
  assert.deepEqual(seen.hook.applied, {});
});
