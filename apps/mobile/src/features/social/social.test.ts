import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { columnsFromPick, commandUuid, customExerciseSchema, exerciseSchema, resolveUnits, type SetTypeId, type SharedWorkout } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { createTemplateStore } from '../templates/templates';
import { planFromShared } from './copy';
import { countOf, nameOf, notificationTarget, postLine, setLine, setTypePrefix } from './present';

const at = '2026-12-14T10:00:00.000Z';
const MINE = '22222222-2222-4222-8222-222222222222';
const ME = '00000000-0000-4000-8000-000000000001';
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
  counted: ['main', 'left', 'right', 'drop', 'failure'],
  updatedAt: at,
};
const friendDoc = customExerciseSchema.parse({ id: MINE, name: 'Sled', ...columnsFromPick({ metrics: ['reps'], body: 'none' }), updatedAt: at });

test('copying a friend workout adopts their own exercise once and skips unknown ones', () => {
  let n = 0;
  let c = 0;
  const { plan, adopt, skipped } = planFromShared(shared, [friendDoc], (id) => (id === 'bench' ? { setTypes: ['warmup', 'main'] } : undefined), { uuid: () => `id${n++}`, changeId: () => `00000000-0000-4000-8000-00000000000${++c}` });
  assert.equal(skipped, 1);
  assert.deepEqual(adopt.map((a) => [a.name, (a.input as { name: string }).name]), [['create_exercise', 'Sled']]);
  const adoptedId = commandUuid(adopt[0]!.changeId!, 1);
  assert.deepEqual(plan.exercises.map((e) => e.exerciseId), ['bench', adoptedId, adoptedId]);
  const bench = plan.exercises[0]!;
  // A set type the user's exercise doesn't offer becomes a working set; nothing is marked done.
  assert.deepEqual(bench.sets.map((s) => [s.type, s.doneAt, s.note, s.values.load]), [['warmup', null, '', 60], ['main', null, '', 90]]);
  assert.equal(bench.note, '');
  assert.notEqual(bench.id, 'a');
});

test('a copied template lands with the exercises it adopts, or nothing does: trying again makes one copy', async () => {
  const { engine } = testEngine(ME, { catalog: [catalogOf([exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] })])] });
  const templates = createTemplateStore(engine);
  const friendWorkout: SharedWorkout = { ...shared, exercises: [{ ...shared.exercises[0]!, exerciseId: 'cat-gone' }, shared.exercises[1]!] };
  const copy = (has: (id: string) => { setTypes: readonly SetTypeId[] } | undefined) => {
    const { plan, adopt } = planFromShared(friendWorkout, [friendDoc], has, { uuid: randomUUID, changeId: randomUUID });
    return templates.fromPlan(plan, 'Push (from Sam)', adopt);
  };
  const counts = () => ({
    exercises: engine.read('exercises').length,
    templates: engine.read('templates').length,
    queued: engine.sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((r) => r.command),
  });
  // The library said it had an exercise the catalogue doesn't: the template is refused after the friend's exercise was adopted.
  await assert.rejects(copy(() => ({ setTypes: ['main'] })), /cat-gone/);
  assert.deepEqual(counts(), { exercises: 0, templates: 0, queued: [] });
  const id = await copy((x) => (x === 'cat-gone' ? undefined : x === 'cat-bench' ? { setTypes: ['main'] } : undefined));
  assert.deepEqual(counts(), { exercises: 1, templates: 1, queued: ['create_exercise', 'create_template'] });
  const t = templates.get(id)!.template;
  assert.deepEqual(t.exercises.map((e) => e.exerciseId), [engine.read('exercises')[0]!.id]);
  const groups = engine.sql.getAllSync<{ group_id: string | null }>('SELECT DISTINCT group_id FROM _pending');
  assert.equal(groups.length, 1);
  assert.notEqual(groups[0]!.group_id, null);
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
