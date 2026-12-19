import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnsFromPick, customExerciseSchema, resolveUnits, type CustomExercise, type SharedWorkout } from '@swole/shared';
import { planFromShared } from './copy';
import { countOf, nameOf, notificationTarget, postLine, setLine, setTypePrefix } from './present';

const at = '2026-12-14T10:00:00.000Z';
const MINE = '22222222-2222-4222-8222-222222222222';
const shared: SharedWorkout = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Push',
  startedAt: at,
  endedAt: at,
  note: null,
  exercises: [
    { id: 'a', exerciseId: 'bench', name: 'Bench', metrics: ['load', 'reps'], sets: [{ id: 's1', type: 'warmup', values: { load: 60, reps: 8 }, done: true }, { id: 's2', type: 'drop', values: { load: 90, reps: 6 }, done: true }] },
    { id: 'b', exerciseId: MINE, name: 'Sled', metrics: ['reps'], sets: [{ id: 's3', type: 'main', values: { reps: 10 }, done: true }] },
    { id: 'c', exerciseId: MINE, name: 'Sled again', metrics: ['reps'], sets: [] },
    { id: 'd', exerciseId: '33333333-3333-4333-8333-333333333333', name: 'Unknown', metrics: ['reps'], sets: [] },
  ],
  records: [],
  weightsHidden: false,
  bodyFiguresHidden: false,
  updatedAt: at,
};
const friendDoc = customExerciseSchema.parse({ id: MINE, name: 'Sled', ...columnsFromPick({ metrics: ['reps'], body: 'none' }), updatedAt: at });

test('copying a friend workout adopts their own exercise once and skips unknown ones', async () => {
  const adopted: CustomExercise[] = [];
  let n = 0;
  const { plan, skipped } = await planFromShared(
    shared,
    [{ id: MINE, doc: friendDoc }],
    {
      has: (id) => (id === 'bench' ? { setTypes: ['warmup', 'main'] } : undefined),
      adopt: async (doc) => {
        adopted.push(doc);
        return { id: 'new-id', setTypes: doc.setTypes ?? [] };
      },
    },
    () => `id${n++}`,
  );
  assert.equal(skipped, 1);
  assert.equal(adopted.length, 1);
  assert.deepEqual(plan.exercises.map((e) => e.exerciseId), ['bench', 'new-id', 'new-id']);
  const bench = plan.exercises[0]!;
  // A set type the user's exercise doesn't offer becomes a working set; nothing is marked done.
  assert.deepEqual(bench.sets.map((s) => [s.type, s.doneAt, s.note, s.values.load]), [['warmup', null, '', 60], ['main', null, '', 90]]);
  assert.equal(bench.note, '');
  assert.notEqual(bench.id, 'a');
});

test('names, lines and counts read as plain words', () => {
  assert.equal(nameOf({ displayName: '  ', username: 'sam' }), '@sam');
  assert.equal(nameOf({ displayName: 'Sam', username: 'sam' }), 'Sam');
  assert.equal(postLine({ kind: 'set' }, { name: 'Push' }), 'Shared a set from Push');
  assert.equal(postLine(null, { name: 'Push' }), 'Trained Push');
  assert.equal(setTypePrefix('main'), '');
  assert.match(setTypePrefix('warmup'), / · $/);
  assert.equal(countOf(1, 'cheer'), '1 cheer');
  assert.equal(countOf(3, 'comment'), '3 comments');
  assert.match(setLine({ load: 100, reps: 5 }, ['load', 'reps'], resolveUnits(null)), /100.*×.*5/);
});

test('a notification opens requests, the post, or the person', () => {
  const actor = { id: MINE, username: 'sam', displayName: null, avatarUrl: null, relationship: 'friends' as const, requestId: null };
  assert.deepEqual(notificationTarget({ kind: 'friend_request', actor, item: null }), { kind: 'requests' });
  assert.deepEqual(notificationTarget({ kind: 'cheer', actor, item: 'share.x.y' }), { kind: 'item', key: 'share.x.y' });
  assert.deepEqual(notificationTarget({ kind: 'friend_accept', actor, item: null }), { kind: 'profile', username: 'sam' });
});
