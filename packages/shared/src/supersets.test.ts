import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksOf, memberLetter, roundOrder, tidySupersets, withBlockMoved, withRoundAdded, withSuperset, withoutExercise, withoutSet, withoutSuperset } from './supersets.ts';
import type { SetTypeId } from './set-types.ts';
import type { WorkoutExercise } from './workout.ts';

/** An exercise whose sets are named by it and their number: "a1", "a2". */
const ex = (id: string, types: SetTypeId[], restSec: number | null = 90): WorkoutExercise => ({
  id, exerciseId: `cat-${id}`, name: id.toUpperCase(), metrics: ['load', 'reps'], setTypes: ['warmup', 'main', 'left', 'right', 'drop', 'cooldown'], display: {}, note: '',
  templateExerciseId: null, supersetId: null, progression: null,
  sets: types.map((type, i) => ({ id: `${id}${i + 1}`, type, values: {}, restSec, note: '', doneAt: null, templateSetId: null, turn: null })),
});
const M: SetTypeId = 'main';
const order = (plan: WorkoutExercise[]) => blocksOf(plan).map((b) => b.turns.map((x) => x.set.id).join(' '));
const rests = (plan: WorkoutExercise[]) => blocksOf(plan).flatMap((b) => b.turns.map((x) => x.set.restSec));

test('a superset goes round by round: warm-ups first, sides and drop sets together, rest at the end of a round', () => {
  const plan = withSuperset([ex('a', ['warmup', M, 'drop', M]), ex('b', ['left', 'right', 'left', 'right'], 60), ex('c', [M])], { id: 'g', instanceIds: ['a', 'b'] });
  assert.deepEqual(order(plan), ['a1 a2 a3 b1 b2 a4 b3 b4', 'c1']);
  assert.deepEqual(rests(plan), [90, null, null, null, 90, null, null, 90, 90]);
  assert.deepEqual(blocksOf(plan)[0]!.turns.map((x) => memberLetter(x.member)).join(''), 'AAABBABB');
});

test('sets take the order the lifter gives them, and an uneven count is no trouble', () => {
  const plan = withSuperset([ex('a', [M, M, M]), ex('b', [M])], { id: 'g', instanceIds: ['a', 'b'], setIds: ['a1', 'a2', 'b1', 'a3'], keepRests: true });
  assert.deepEqual(order(plan), ['a1 a2 b1 a3']);
  assert.ok(rests(plan).every((r) => r === 90), 'rests left as they are');
  const swapped = withSuperset(plan, { id: 'g', instanceIds: ['a', 'b'], setIds: ['a3', 'b1', 'a1', 'a2'] });
  assert.deepEqual(swapped[0]!.sets.map((s) => s.id), ['a3', 'a1', 'a2'], 'its own sets are numbered as they are done');
  assert.deepEqual(roundOrder([ex('a', [M, M, M]), ex('b', [M])]).map((s) => s.id), ['a1', 'b1', 'a2', 'a3']);
});

test('members stand together where the first stood; leaving, joining another and splitting leave no one behind', () => {
  let plan = [ex('a', [M]), ex('b', [M]), ex('c', [M]), ex('d', [M])];
  plan = withSuperset(plan, { id: 'g', instanceIds: ['d', 'b'] });
  assert.deepEqual(plan.map((e) => e.id), ['a', 'd', 'b', 'c'], 'd goes first, at the place of the earliest of them');
  plan = withSuperset(plan, { id: 'g', instanceIds: ['b', 'c'] });
  assert.deepEqual(plan.map((e) => [e.id, e.supersetId]), [['a', null], ['d', null], ['b', 'g'], ['c', 'g']]);
  assert.ok(plan[1]!.sets.every((s) => s.turn === null));
  // Taking one of two into another superset leaves the other by itself.
  plan = withSuperset(plan, { id: 'h', instanceIds: ['a', 'b'] });
  assert.deepEqual(plan.map((e) => [e.id, e.supersetId]), [['a', 'h'], ['b', 'h'], ['d', null], ['c', null]]);
  const split = withoutSuperset(plan, 'a');
  assert.ok(split.every((e) => e.supersetId === null && e.sets.every((s) => s.turn === null && s.restSec === 90)));
});

test('removing an exercise closes the superset up, and the round still ends in its rest', () => {
  const plan = withSuperset([ex('a', [M, M]), ex('b', [M, M], 120), ex('c', [M, M])], { id: 'g', instanceIds: ['a', 'b', 'c'] });
  const two = withoutExercise(plan, 'c');
  assert.deepEqual(order(two), ['a1 b1 a2 b2']);
  assert.deepEqual(rests(two), [null, 120, null, 120]);
  const one = withoutExercise(two, 'b');
  assert.deepEqual([one[0]!.supersetId, rests(one)], [null, [120, 120]]);
});

test('a new set takes its place after the one before it, at the end when it is the last', () => {
  const plan = withSuperset([ex('a', [M, M]), ex('b', [M, M])], { id: 'g', instanceIds: ['a', 'b'] });
  const fresh = (id: string) => ({ ...plan[0]!.sets[0]!, id, turn: null });
  const last = tidySupersets(plan.map((e) => (e.id === 'a' ? { ...e, sets: [...e.sets, fresh('a3')] } : e)));
  assert.deepEqual(order(last), ['a1 b1 a2 b2 a3']);
  const mid = tidySupersets(plan.map((e) => (e.id === 'a' ? { ...e, sets: [e.sets[0]!, fresh('ax'), e.sets[1]!] } : e)));
  assert.deepEqual(order(mid), ['a1 ax b1 a2 b2']);
  const first = tidySupersets(plan.map((e) => (e.id === 'b' ? { ...e, sets: [fresh('b0'), ...e.sets] } : e)));
  assert.deepEqual(order(first), ['b0 a1 b1 a2 b2']);
});

test('an exercise that joins goes into the rounds there are, and the order already there stays', () => {
  const plan = withSuperset([ex('a', [M, M, M]), ex('b', [M, M]), ex('c', ['warmup', M, M, M])], { id: 'g', instanceIds: ['a', 'b'], setIds: ['a1', 'a2', 'b1', 'a3', 'b2'] });
  assert.deepEqual(rests(plan).slice(0, 5), [90, null, 90, null, 90]);
  const three = withSuperset(plan, { id: 'g', instanceIds: ['a', 'b', 'c'] });
  assert.deepEqual(order(three), ['c1 a1 c2 a2 b1 c3 a3 b2 c4']);
  // Changing who is first starts the rounds again.
  assert.deepEqual(order(withSuperset(plan, { id: 'g', instanceIds: ['b', 'a'] })), ['b1 a1 b2 a2 a3', 'c1 c2 c3 c4']);
});

test('removing the set a round ended with leaves the round its rest', () => {
  const plan = withSuperset([ex('a', [M, M]), ex('b', [M, M])], { id: 'g', instanceIds: ['a', 'b'] });
  assert.deepEqual(rests(withoutSet(plan, 'b1')), [90, null, 90]);
  assert.deepEqual(rests(withoutSet(plan, 'a1')), [90, null, 90]);
});

test('a new round repeats the last one: both sides, drop sets, before the cool-down, with the rest after it', () => {
  let n = 0;
  const uuid = () => `n${++n}`;
  const plan = withSuperset([ex('a', ['warmup', M, 'drop', 'cooldown']), ex('b', ['left', 'right'], 60)], { id: 'g', instanceIds: ['a', 'b'] });
  plan[0]!.sets[1]!.values = { load: 50, reps: 8 };
  assert.deepEqual(order(plan), ['a1 a2 a3 b1 b2 a4']);
  const more = withRoundAdded(plan, 'b', uuid);
  assert.deepEqual(order(more), ['a1 a2 a3 b1 b2 n1 n2 n3 n4 a4']);
  assert.deepEqual(more[0]!.sets.map((s) => s.type), ['warmup', M, 'drop', M, 'drop', 'cooldown']);
  assert.deepEqual(more[0]!.sets[3]!.values, { load: 50, reps: 8 });
  assert.deepEqual(rests(more), [90, null, null, null, 90, null, null, null, 90, 90]);
  const uneven = withSuperset([ex('a', [M, M, M]), ex('b', [M, M, 'cooldown'])], { id: 'g', instanceIds: ['a', 'b'] });
  assert.deepEqual([order(uneven)[0], rests(uneven)], ['a1 b1 a2 b2 a3 b3', [null, 90, null, 90, null, 90]]);
  assert.deepEqual(rests(withRoundAdded(uneven, 'a', uuid)), [null, 90, null, 90, 90, null, 90, 90]);
  assert.deepEqual(withRoundAdded([ex('a', [M])], 'a', uuid), [ex('a', [M])], 'nothing to go round');
});

test('a superset moves whole', () => {
  const plan = withSuperset([ex('a', [M]), ex('b', [M]), ex('c', [M])], { id: 'g', instanceIds: ['a', 'b'] });
  assert.deepEqual(withBlockMoved(plan, 'b', 1).map((e) => e.id), ['c', 'a', 'b']);
});
