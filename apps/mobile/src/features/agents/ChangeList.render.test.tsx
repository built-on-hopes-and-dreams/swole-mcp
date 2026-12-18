/// <reference types="node" />
// The Connected agents change list rendered in Node: Undo shows only on changes that can still be
// undone, names the change for screen readers, and hands the change's id to the screen.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create } from 'react-test-renderer';
import type { ChangeSummary } from '@swole/shared';
import { ChangeList } from './ChangeList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 61.5 min back: "1 h ago" whatever second of the minute the test runs in (labels read the
// start of the current minute, so 60.5 min could read "59 min ago").
const HOUR_AGO = new Date(Date.now() - 3_690_000).toISOString();
const HALF_HOUR_AGO = new Date(Date.now() - 1_800_000).toISOString();
const change = (id: string, over: Partial<ChangeSummary> = {}): ChangeSummary => ({
  id,
  command: 'create_template',
  agent: 'Claude',
  clientId: 'claude',
  at: HOUR_AGO,
  undoneAt: null,
  undoes: null,
  documents: [{ entity: 'template', id: `t-${id}`, action: 'created', name: 'Push day' }],
  ...over,
});

/** Unmounts once the test ends, pass or fail, so the labels' shared clock lets go of its timer. */
const closeAfter = (t: TestContext, r: () => ReturnType<typeof create> | undefined) =>
  t.after(() => act(async () => r()?.unmount()));

test('Undo only on changes that can be undone, and it passes the change id', async (t) => {
  const undone: string[] = [];
  let r!: ReturnType<typeof create>;
  closeAfter(t, () => r);
  await act(async () => {
    r = create(
      <ChangeList
        changes={[change('a'), change('b', { undoneAt: HALF_HOUR_AGO }), change('c', { undoes: 'x' })]}
        onUndo={(id) => undone.push(id)}
        undoing={null}
      />,
    );
  });
  const buttons = r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Undo:') && typeof n.props.onPress === 'function');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0]!.props.accessibilityLabel, 'Undo: Create a template');
  await act(async () => buttons[0]!.props.onPress());
  assert.deepEqual(undone, ['a']);
  const text = JSON.stringify(r.toJSON());
  assert.match(text, /Undone/);
  assert.match(text, /1 h ago/);
});

test('while one undo runs, every Undo waits', async (t) => {
  let r!: ReturnType<typeof create>;
  closeAfter(t, () => r);
  await act(async () => {
    r = create(<ChangeList changes={[change('a'), change('b')]} onUndo={() => {}} undoing="a" />);
  });
  const buttons = r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Undo:') && typeof n.props.onPress === 'function');
  assert.equal(buttons.length, 2);
  assert.ok(buttons.every((b) => b.props.disabled === true));
  assert.match(JSON.stringify(r.toJSON()), /Undoing…/);
});

test('no changes reads as such', async (t) => {
  let r!: ReturnType<typeof create>;
  closeAfter(t, () => r);
  await act(async () => {
    r = create(<ChangeList changes={[]} onUndo={() => {}} undoing={null} />);
  });
  assert.match(JSON.stringify(r.toJSON()), /No changes yet/);
});
