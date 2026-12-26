/// <reference types="node" />
// A form's Save never does nothing: it saves, or says beside itself why it didn't (ADR 0081).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { CommandError } from '@swole/shared';
import { SaveButton, useSave } from './SaveButton';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Form({ problem, run }: { problem: string | null; run: () => Promise<unknown> }) {
  return <SaveButton save={useSave(problem, run)} />;
}
const words = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
async function form(t: { after: (f: () => unknown) => void }, problem: string | null, run: () => Promise<unknown>) {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<Form problem={problem} run={run} />)));
  t.after(() => act(async () => r.unmount()));
  const button = () => r.root.findAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function')[0]!;
  return { r, press: () => act(async () => void button().props.onPress({})), show: (p: string | null, f = run) => act(async () => r.update(<Form problem={p} run={f} />)) };
}

test('with a problem it says so at once and does not save; the words go when it is put right', async (t) => {
  let runs = 0;
  const f = await form(t, 'Pick at least one main muscle', async () => runs++);
  assert.doesNotMatch(words(f.r), /main muscle/);
  await f.press();
  assert.match(words(f.r), /Pick at least one main muscle/);
  assert.equal(runs, 0);
  await f.show(null);
  assert.doesNotMatch(words(f.r), /main muscle/);
  await f.press();
  assert.equal(runs, 1);
});

test('a save that fails says why, and can be pressed again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const f = await form(t, null, async () => {
    throw new CommandError('conflict', 'That name is taken');
  });
  await f.press();
  assert.match(words(f.r), /That name is taken/);
  await f.show(null, async () => {
    throw new TypeError('x is undefined');
  });
  await f.press();
  assert.match(words(f.r), /Something went wrong on this phone/);
  assert.doesNotMatch(words(f.r), /undefined/);
  let saved = false;
  await f.show(null, async () => (saved = true));
  await f.press();
  assert.ok(saved);
  assert.doesNotMatch(words(f.r), /went wrong/);
});

test('pressed twice while it saves, it saves once', async (t) => {
  let runs = 0;
  let done!: () => void;
  const f = await form(t, null, () => {
    runs++;
    return new Promise<void>((r) => (done = r));
  });
  await f.press();
  await f.press();
  assert.equal(runs, 1);
  await act(async () => done());
});
