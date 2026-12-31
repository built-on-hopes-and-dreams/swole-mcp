import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT } from './set-types.ts';
import { workoutSchema, type Workout } from './workout.ts';
import {
  DEFAULT_PRIVACY,
  allows,
  effectiveAudience,
  notificationItemSchema,
  placesOf,
  parseInvite,
  inviteAppLink,
  inviteLink,
  privacySettingsSchema,
  recordsBoard,
  scopeCopy,
  viewerCopy,
  weekStart,
  weeklyTotals,
  workoutAudience,
  shareContentKey,
  type CopyOptions,
} from './social.ts';

const at = '2026-12-14T10:00:00.000Z'; // a Monday
const BENCH = '1b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69';
const PULL = '4b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69';
const S1 = '2b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69';
const S2 = '3b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69';
const S3 = '5b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69';

const w: Workout = workoutSchema.parse({
  id: '0b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69',
  name: 'Push',
  templateId: null,
  templateVersion: null,
  scheduled: null,
  startedAt: at,
  endedAt: '2026-12-14T11:00:00.000Z',
  note: 'felt strong',
  bodyMassKg: 80,
  updatedAt: at,
  exercises: [
    {
      id: BENCH, exerciseId: 'bench', name: 'Bench', metrics: ['load', 'reps'], setTypes: ['warmup', 'main'], display: {}, note: 'elbows in',
      sets: [
        { id: S1, type: 'warmup', values: { load: 60, reps: 8 }, restSec: null, note: '', doneAt: at },
        { id: S2, type: 'main', values: { load: 100, reps: 5 }, restSec: null, note: 'grind', doneAt: at },
      ],
    },
    {
      id: PULL, exerciseId: 'pullup', name: 'Pull-up', metrics: ['added_load', 'reps'], setTypes: ['main'], display: {}, note: '',
      sets: [{ id: S3, type: 'main', values: { added_load: 10, reps: 8 }, restSec: null, note: '', doneAt: at }],
    },
  ],
  records: [
    { exerciseInstanceId: BENCH, setId: S2, exerciseId: 'bench', kind: 'heaviest', value: 100 },
    { exerciseInstanceId: BENCH, setId: S2, exerciseId: 'bench', kind: 'reps_at_weight', value: 5 },
    { exerciseInstanceId: PULL, setId: S3, exerciseId: 'pullup', kind: 'e1rm', value: 113 },
  ],
});

const open: CopyOptions = { includeNote: false, hideWeights: false, showBody: true, showRecords: true, bodyFraction: (id) => (id === 'pullup' ? 1 : 0), counted: COUNTED_BY_DEFAULT };

test('viewerCopy drops notes and keeps everything else when nothing is hidden', () => {
  const c = viewerCopy(w, open);
  assert.equal(c.note, null);
  assert.equal(c.records.length, 3);
  assert.equal(c.weightsHidden, false);
  assert.equal(c.bodyFiguresHidden, false);
  assert.deepEqual(c.exercises[0]!.sets[1], { id: S2, type: 'main', values: { load: 100, reps: 5 }, done: true });
  assert.ok(!('note' in c.exercises[0]!));
  assert.equal(viewerCopy(w, { ...open, includeNote: true }).note, 'felt strong');
});

test('viewerCopy keeps the medal but drops the number of body-derived figures unless body data is visible', () => {
  const c = viewerCopy(w, { ...open, showBody: false });
  assert.deepEqual(c.records.map((r) => [r.kind, r.value]), [['heaviest', 100], ['reps_at_weight', 5], ['e1rm', null]]);
  assert.equal(c.bodyFiguresHidden, true);
  // The board skips a figure with no number.
  assert.deepEqual(recordsBoard([c]).map((r) => r.kind).sort(), ['heaviest', 'reps_at_weight']);
});

test('hide weights leaves a weight-only exercise with its sets and no columns', () => {
  const only = workoutSchema.parse({ ...w, exercises: [{ ...w.exercises[0]!, metrics: ['load'], sets: [{ ...w.exercises[0]!.sets[1]!, values: { load: 100 } }] }], records: [] });
  const c = viewerCopy(only, { ...open, hideWeights: true });
  assert.deepEqual(c.exercises[0]!.metrics, []);
  assert.equal(c.exercises[0]!.sets.length, 1);
});

test('the content key changes with what a share shows, not with who may see it or the rest of the workout', () => {
  const whole = { kind: 'workout', exerciseInstanceId: null, setId: null, includeNote: true, hideWeights: false } as const;
  const k = shareContentKey(w, whole);
  assert.match(k, /^[0-9a-f]{8}$/);
  assert.equal(shareContentKey({ ...w, audience: 'only_me', companions: [S1] } as Workout, whole), k);
  assert.notEqual(shareContentKey({ ...w, note: 'new note' }, whole), k);
  assert.notEqual(shareContentKey({ ...w, records: w.records.slice(1) }, whole), k);
  assert.equal(shareContentKey({ ...w, note: 'new note' }, { ...whole, includeNote: false }), shareContentKey(w, { ...whole, includeNote: false }), 'a note left out of the share');
  const set = { kind: 'set', exerciseInstanceId: BENCH, setId: S2, includeNote: false, hideWeights: false } as const;
  const pull = w.exercises[1]!;
  const changedPull = { ...w, exercises: [w.exercises[0]!, { ...pull, sets: [{ ...pull.sets[0]!, values: { added_load: 20, reps: 8 } }] }] };
  assert.equal(shareContentKey(changedPull, set), shareContentKey(w, set), 'another exercise changed');
  const bench = w.exercises[0]!;
  const heavier = { ...w, exercises: [{ ...bench, sets: [bench.sets[0]!, { ...bench.sets[1]!, values: { load: 105, reps: 5 } }] }, w.exercises[1]!] };
  assert.notEqual(shareContentKey(heavier, set), shareContentKey(w, set), 'the shared weight changed');
  assert.equal(shareContentKey(heavier, { ...set, hideWeights: true }), shareContentKey(w, { ...set, hideWeights: true }), 'a weight friends cannot see');
});

test('viewerCopy removes weight columns and weight records when weights are hidden', () => {
  const c = viewerCopy(w, { ...open, hideWeights: true });
  assert.deepEqual(c.exercises[0]!.metrics, ['reps']);
  assert.deepEqual(c.exercises[0]!.sets[1]!.values, { reps: 5 });
  assert.deepEqual(c.records.map((r) => r.kind), ['reps_at_weight']);
  assert.equal(c.weightsHidden, true);
  assert.equal(c.bodyFiguresHidden, false);
});

test('viewerCopy shows no records when the Records audience excludes the viewer', () => {
  const c = viewerCopy(w, { ...open, showRecords: false });
  assert.equal(c.records.length, 0);
  assert.equal(c.bodyFiguresHidden, false);
});

test('scopeCopy cuts a copy to one exercise or one set, and null when it is gone', () => {
  const c = viewerCopy(w, open);
  assert.equal(scopeCopy(c, { kind: 'workout', exerciseInstanceId: null, setId: null }), c);
  const ex = scopeCopy(c, { kind: 'exercise', exerciseInstanceId: BENCH, setId: null })!;
  assert.deepEqual(ex.exercises.map((e) => e.id), [BENCH]);
  assert.equal(ex.records.length, 2);
  const set = scopeCopy(c, { kind: 'set', exerciseInstanceId: BENCH, setId: S1 })!;
  assert.deepEqual(set.exercises[0]!.sets.map((s) => s.id), [S1]);
  assert.equal(set.records.length, 0);
  assert.equal(scopeCopy(c, { kind: 'set', exerciseInstanceId: BENCH, setId: 'gone' }), null);
  assert.equal(scopeCopy(c, { kind: 'exercise', exerciseInstanceId: 'gone', setId: null }), null);
});

test('recordsBoard keeps the best value per exercise and kind, earliest on a tie', () => {
  const a = viewerCopy(w, open);
  const later = { ...a, id: '9b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', startedAt: '2026-12-15T10:00:00.000Z', records: a.records.map((r) => (r.kind === 'heaviest' ? { ...r, value: 105 } : r)) };
  const board = recordsBoard([later, a]);
  const heaviest = board.find((r) => r.kind === 'heaviest')!;
  assert.equal(heaviest.value, 105);
  assert.equal(heaviest.workoutId, later.id);
  const reps = board.find((r) => r.kind === 'reps_at_weight')!;
  assert.equal(reps.workoutId, a.id);
  assert.equal(board.length, 3);
});

test('weeklyTotals counts finished sessions and working sets in the viewer week', () => {
  const ist = 330;
  assert.equal(weekStart(new Date(at), ist).toISOString(), '2026-12-13T18:30:00.000Z');
  const [week, prev] = weeklyTotals([w, { ...w, endedAt: null }], new Date('2026-12-16T00:00:00.000Z'), ist, 2, COUNTED_BY_DEFAULT);
  assert.equal(week!.sessions, 1);
  assert.equal(week!.sets, 2); // the warm-up does not count
  assert.equal(week!.volumeKg, 500 + 80); // logged weight only, never body mass
  assert.equal(prev!.sessions, 0);
});

test('audiences: Everyone counts as Friends while private or a minor', () => {
  assert.equal(effectiveAudience('everyone', { account: 'private', minor: false }), 'friends');
  assert.equal(effectiveAudience('everyone', { account: 'public', minor: true }), 'friends');
  assert.equal(effectiveAudience('everyone', { account: 'public', minor: false }), 'everyone');
  assert.equal(allows('friends', 'other'), false);
  assert.equal(allows('friends', 'friend'), true);
  assert.equal(allows('only_me', 'self'), true);
  assert.equal(workoutAudience({ audience: 'default' }, DEFAULT_PRIVACY), DEFAULT_PRIVACY.audiences.workouts);
  assert.equal(workoutAudience({ audience: 'only_me' }, DEFAULT_PRIVACY), 'only_me');
});

test('defaults are private, and body data and stats are only for you', () => {
  assert.equal(privacySettingsSchema.parse(DEFAULT_PRIVACY).account, 'private');
  assert.equal(DEFAULT_PRIVACY.audiences.body, 'only_me');
  assert.equal(DEFAULT_PRIVACY.audiences.stats, 'only_me');
  assert.equal(privacySettingsSchema.safeParse({ ...DEFAULT_PRIVACY, audiences: { ...DEFAULT_PRIVACY.audiences, body: 'everyone' } }).success, false);
});

test('an invite is a page on our address, and both kinds of link lead to the same person', () => {
  const api = 'https://api.example';
  assert.equal(inviteLink('swole_boi', api, null), 'https://api.example/u/swole_boi');
  assert.equal(inviteLink('swole_boi', api, 'https://swole.example'), 'https://swole.example/u/swole_boi');
  for (const link of [inviteLink('swole_boi', api, null), inviteAppLink('swole_boi'), '/u/Swole_Boi?ref=qr', 'u/swole_boi', ' HTTPS://API.example/u/swole_boi/ '])
    assert.equal(parseInvite(link, api, null), 'swole_boi', link);
  assert.equal(parseInvite('https://api.example/u/sam', api, 'https://swole.example'), 'sam', 'shared before the site moved');
  assert.equal(parseInvite('https://swole.example/u/sam', api, 'https://swole.example'), 'sam');
  for (const link of ['swole://workout/123', 'swole://u/', 'swole://u/a%20b', 'https://other.example/u/sam', 'https://u/sam', 'https://api.example.evil.example/u/sam', 'hello'])
    assert.equal(parseInvite(link, api, null), null, link);
});

test('a notification without a tag reads tagStatus as null', () => {
  const n = notificationItemSchema.parse({
    id: '6b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69',
    kind: 'cheer',
    actor: { id: '7b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', username: 'sam', displayName: 'Sam', avatarUrl: null, relationship: 'friends', requestId: null },
    item: null,
    at,
    read: false,
  });
  assert.equal(n.tagStatus, null);
});

test('people alike in every figure share a place on the board, and the next counts on', () => {
  const r = (sessions: number, sets: number, volumeKg: number) => ({ sessions, sets, volumeKg });
  assert.deepEqual(placesOf([r(3, 20, 900), r(2, 12, 500), r(2, 12, 500), r(1, 4, 90)], 'sessions'), [1, 2, 2, 4]);
  assert.deepEqual(placesOf([r(2, 12, 500), r(2, 11, 500)], 'sessions'), [1, 2], 'as many workouts, more sets');
  assert.deepEqual(placesOf([], 'volume'), []);
});
