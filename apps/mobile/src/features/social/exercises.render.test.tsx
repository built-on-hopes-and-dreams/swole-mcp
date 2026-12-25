// A post's exercises: two names and a count, whatever the length of the workout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FirstExercises } from './FirstExercises';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const names = (n: number) => Array.from({ length: n }, (_, i) => `Exercise ${i + 1}`);

test('one, two, three and ten exercises', async (t) => {
  for (const [n, says] of [[0, undefined], [1, 'Exercise 1'], [2, 'Exercise 1 and Exercise 2'], [3, 'Exercise 1, Exercise 2 and 1 more'], [10, 'Exercise 1, Exercise 2 and 8 more']] as const) {
    let r!: ReactTestRenderer;
    await act(async () => void (r = create(<FirstExercises names={names(n)} />)));
    t.after(() => act(async () => r.unmount()));
    assert.equal(r.root.findAll((x) => x.props?.accessibilityLabel)[0]?.props.accessibilityLabel, says);
    if (n > 2) assert.match(JSON.stringify(r.toJSON()), new RegExp(`"and ${n - 2} more"`));
  }
});
