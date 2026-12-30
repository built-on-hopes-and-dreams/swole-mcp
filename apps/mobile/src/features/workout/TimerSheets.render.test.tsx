/// <reference types="node" />
// The sheet that starts a timer: the wheels alone say the time, a quick pick sets it, and Start starts what shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TimerSheet } from './TimerSheets';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('a quick pick, a stopwatch and Start; the time is written once', async (t) => {
  const started: unknown[] = [];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TimerSheet initial={90} timers={[]} onStart={(x) => started.push(x)} close={() => {}} />);
  });
  t.after(() => act(async () => r.unmount()));
  const says = (s: string) => r.root.findAll((n) => typeof n.type === 'string' && n.children.includes(s));
  const press = (s: string) => act(async () => {
    let n = says(s)[0]!;
    while (!n.props.onPress) n = n.parent!;
    n.props.onPress({});
  });
  assert.equal(says('1:30').length, 0);
  await press('Start');
  await press('3:00');
  await press('Start');
  await press('Stopwatch');
  await press('Start');
  assert.deepEqual(started, [90, 180, 'stopwatch']);
  await press('My timers');
  assert.equal(says('Start').length, 0);
});
