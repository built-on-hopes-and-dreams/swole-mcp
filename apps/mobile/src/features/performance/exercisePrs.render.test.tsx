/// <reference types="node" />
// An exercise's PRs beside its name (ADR 0024): from a set or from all its sets together, running and finished, and they add up to the workout's.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { createStore } from 'zustand/vanilla';
import { recordAchievements, resolveUnits, type Workout, type WorkoutExercise, type WorkoutRecord } from '@swole/shared';
import { ExerciseName } from '../workout/ExerciseName';
import { opened } from '../../../test/stubs/dialog';
import { PlanEditorProvider, type PlanEditor } from '../workout/PlanContext';
import type { LiveRecordsState } from './live';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const units = resolveUnits({ system: 'metric', custom: {} });
const ex = (id: string, name: string) => ({ id, exerciseId: name, name, metrics: ['load', 'reps'], display: {}, note: '', sets: [] }) as unknown as WorkoutExercise;
const rec = (e: string, setId: string | null, kind: string, rank: number) => ({ kind, rank, value: 1140, setId, exerciseInstanceId: e, exerciseId: e }) as unknown as WorkoutRecord;
const exercises = [ex('a', 'Butterfly'), ex('b', 'Bench'), ex('c', 'Row')];
const records = [rec('a', null, 'session_volume', 1), rec('b', 's1', 'e1rm', 3), rec('b', 's1', 'heaviest', 2), rec('b', 's2', 'e1rm', 2), rec('b', null, 'session_volume', 3)];

async function names(t: TestContext, ed: Partial<PlanEditor>) {
  let r!: ReactTestRenderer;
  const value = { mode: 'view', plan: 'workout', actions: null, ...ed } as PlanEditor;
  await act(async () => void (r = create(<PlanEditorProvider value={value}>{exercises.map((e) => <ExerciseName key={e.id} exercise={e} units={units} />)}</PlanEditorProvider>)));
  t.after(() => act(async () => r.unmount()));
  const buttons = () => r.root.findAll((n) => (n.type as unknown) === 'Pressable');
  return Object.assign(() => buttons().map((b) => b.props.accessibilityLabel as string), { press: (i: number) => act(async () => (buttons()[i]!.props.onPress as () => void)()) });
}
const SAID = ['Butterfly: 1 PR, best gold', 'Bench: 3 PRs, best silver'];

test('finished: a medal on each exercise with a PR, none on one without, and the counts are the workout’s', async (t) => {
  const says = await names(t, { records });
  assert.deepEqual(says(), SAID);
  assert.equal(says().reduce((n, s) => n + Number(/(\d+) PR/.exec(s)![1]), 0), recordAchievements((({ records }) as unknown as Workout).records).length);
});

test('a tap lists the exercise’s own', async (t) => {
  opened.sheets = [];
  const says = await names(t, { records });
  await says.press(1);
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<>{opened.sheets[0]!()}</>)));
  t.after(() => act(async () => r.unmount()));
  const text = JSON.stringify(r.toJSON());
  assert.match(text, /Bench/);
  assert.match(text, /All sets together/);
  assert.doesNotMatch(text, /Butterfly/);
});

test('running: they come and go with the ticks', async (t) => {
  const live = createStore<LiveRecordsState>(() => ({ workoutId: 'w', ranks: null, bySet: {}, count: 0, best: null }));
  const says = await names(t, { mode: 'live', live: { records: live } as unknown as PlanEditor['live'] });
  assert.deepEqual(says(), []);
  await act(async () => live.setState({ ranks: { sets: new Map(), sessions: new Map(), records } }));
  assert.deepEqual(says(), SAID);
  await act(async () => live.setState({ ranks: { sets: new Map(), sessions: new Map(), records: [records[1]!] } }));
  assert.deepEqual(says(), ['Bench: 1 PR, best bronze']);
});
