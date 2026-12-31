/// <reference types="node" />
// One exercise's history: a finished workout's card opens that workout at this exercise, and its sets wear the medals they hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { resolveUnits, type Workout } from '@swole/shared';
import { router } from '../../../test/stubs/expo-router';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { SessionCard } from './SessionCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const set = (id: string, load: number, type = 'main', done = true) => ({ id, type, values: { load, reps: 8 }, doneAt: done ? '2026-12-30T10:00:00.000Z' : null, restSec: null, note: '' });
const entry = (id: string, exerciseId: string, sets: unknown[]) => ({ id, exerciseId, name: exerciseId, metrics: ['load', 'reps'], display: {}, note: '', superset: null, sets });
const w = {
  id: 'w1',
  name: 'Push',
  startedAt: '2026-12-30T10:00:00.000Z',
  endedAt: '2026-12-30T11:00:00.000Z',
  exercises: [entry('e1', 'cat-squat', [set('s0', 100)]), entry('e2', 'cat-bench', [set('s1', 20, 'warmup'), set('s2', 50), set('s3', 52.5), set('s4', 55, 'main', false)]), entry('e3', 'cat-bench', [set('s5', 40)])],
  records: [
    { kind: 'e1rm', rank: 2, value: 1, setId: 's3', exerciseInstanceId: 'e2', exerciseId: 'cat-bench' },
    { kind: 'load', rank: 1, value: 1, setId: 's3', exerciseInstanceId: 'e2', exerciseId: 'cat-bench' },
    { kind: 'load', rank: 1, value: 1, setId: 's0', exerciseInstanceId: 'e1', exerciseId: 'cat-squat' },
  ],
} as unknown as Workout;

test('a session opens its workout at the first card of this exercise, and only a set that holds a medal shows one', async (t) => {
  scope.engine = lifestyleEngine().engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const went: unknown[] = [];
  const push = router.push;
  router.push = (to) => void went.push(to);
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<SessionCard workout={w} exerciseId="cat-bench" units={resolveUnits({ system: 'metric', custom: {} })} />)));
  t.after(async () => {
    router.push = push;
    await act(async () => r.unmount());
  });
  const card = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'button')[0]!;
  assert.equal(card.props.accessibilityLabel, 'Push, Wed, 30 Dec, 1 PR, best gold, Warm-up set 20 kg × 8 reps, Set 1 50 kg × 8 reps, Set 2 52.5 kg × 8 reps, Gold medal, Set 1 40 kg × 8 reps');
  await act(async () => card.props.onPress());
  assert.deepEqual(went, [{ pathname: '/workout/history/[id]', params: { id: 'w1', at: 'e2' } }]);
  // The card's own, with its count (one set, two records), and the set's.
  const medals = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'image').map((n) => n.props.accessibilityLabel);
  assert.deepEqual(medals, ['1 gold medal', 'Gold medal']);
});

test('a record of all its sets together has its own line, so every PR in the count can be found', async (t) => {
  scope.engine = lifestyleEngine().engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const whole = { ...w, records: [{ kind: 'session_volume', rank: 1, value: 1140, setId: null, exerciseInstanceId: 'e3', exerciseId: 'cat-bench' }] } as unknown as Workout;
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<SessionCard workout={whole} exerciseId="cat-bench" units={resolveUnits({ system: 'metric', custom: {} })} />)));
  t.after(() => act(async () => r.unmount()));
  const card = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'button')[0]!;
  assert.match(card.props.accessibilityLabel, /^Push, Wed, 30 Dec, 1 PR, best gold, .*All sets together 1,140 kg, Gold medal$/);
  const medals = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'image').map((n) => n.props.accessibilityLabel);
  assert.deepEqual(medals, ['1 gold medal', 'Gold medal']);
});
