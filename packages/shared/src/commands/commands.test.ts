// Command handlers on the in-memory store (db/mem-tx.ts), which behaves as the server does: rows,
// cascades, change numbers as versions, and a change log for the audit and undo. The same handlers
// run on the phone and the server; the API's tests run them on Postgres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { MemDb, runMem } from '../db/mem-tx.ts';
import type { TxActor } from '../db/tx.ts';
import { exerciseSchema } from '../exercises.ts';
import { DEFAULT_PRIVACY } from '../social.ts';
import { AGENT_SCOPES, COMMANDS, CommandError, commandByName } from './index.ts';
import { UNDO_GROUP_MAX } from './account.ts';
import { SCOPE_REQUIRES } from './define.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { OWNED_TABLES } from '../db/registry.ts';
import { SCHEMA } from '../db/schema.gen.ts';

const OWNER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const SOURCE = '11111111-1111-4111-8111-111111111111';
const CATALOG = [
  exerciseSchema.parse({
    id: 'cat-bench-press',
    name: 'Bench press',
    aliases: ['Barbell bench'],
    muscles: [
      { slug: 'chest', share: 0.7 },
      { slug: 'triceps', share: 0.3 },
    ],
    equipment: ['barbell', 'bench'],
    categories: ['strength', 'compound'],
    movementPattern: 'horizontal-press',
    metrics: ['load', 'reps'],
    defaults: { reps: 8 },
  }),
  exerciseSchema.parse({
    id: 'cat-pull-up',
    name: 'Pull-up',
    muscles: [{ slug: 'lats', share: 1 }],
    bodyFraction: 1,
    equipment: ['pull-up-bar'],
    categories: ['strength', 'bodyweight'],
    movementPattern: 'vertical-pull',
    metrics: ['added_load', 'reps'],
  }),
  exerciseSchema.parse({
    id: 'cat-chin-up',
    name: 'Chin-up',
    muscles: [{ slug: 'biceps', share: 1 }],
    bodyFraction: 1,
    equipment: ['pull-up-bar'],
    categories: ['strength', 'bodyweight'],
    movementPattern: 'vertical-pull',
    metrics: ['added_load', 'reps'],
  }),
  exerciseSchema.parse({ id: 'cat-run', name: 'Running', equipment: ['treadmill'], categories: ['cardio'], movementPattern: 'cardio', metrics: ['distance', 'duration'] }),
];

const AGENT: TxActor = { kind: 'agent', id: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
const APP: TxActor = { kind: 'app', id: '00000000-0000-4000-8000-0000000000c1', name: 'Swole app', scopes: AGENT_SCOPES };

function store(start = '2026-12-14T10:00:00.000Z') {
  const db = new MemDb();
  for (const e of CATALOG) db.seed('exercise', e, CATALOGUE_ACCOUNT, { catalog_rev: 1 });
  db.seed('profile', { username: null, displayName: null, avatarPath: null, providerAvatarUrl: null, birthDate: null, sex: null, units: { system: 'metric', custom: {} }, setCounts: {}, onboardedAt: null, createdAt: start }, OWNER);
  db.seed('privacy', { ...DEFAULT_PRIVACY, bio: '' }, OWNER);
  db.table('data_sources').set(JSON.stringify([OWNER, SOURCE]), { owner_id: OWNER, id: SOURCE, kind: 'manual', package_name: null, label: 'Entered by hand', seq: 0, version: 0 });
  let clock = Date.parse(start);
  const run = async (name: string, raw: Record<string, unknown>, o: { actor?: TxActor; groupId?: string; now?: string } = {}) => {
    const cmd = commandByName(name);
    assert.ok(cmd, name);
    const actor = o.actor ?? AGENT;
    const keyed = actor.kind === 'agent' && !cmd.annotations.readOnlyHint && !('idempotencyKey' in raw) ? { ...raw, idempotencyKey: randomUUID() } : raw;
    clock += 1000;
    const r = await runMem(db, cmd, keyed, { owner: OWNER, actor, now: o.now ?? new Date(clock).toISOString(), changeId: randomUUID(), groupId: o.groupId });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { out: r.output as any, notices: r.notices, changeId: r.changeId, seq: r.seq };
  };
  const fails = async (name: string, raw: Record<string, unknown>, code: string, path?: string, o: { actor?: TxActor } = {}) => {
    await assert.rejects(
      () => run(name, raw, o),
      (e: unknown) => e instanceof CommandError && e.code === code && (path === undefined || (e.detail.path ?? []).includes(path)),
      `${name} should fail with ${code}${path ? ` at ${path}` : ''}`,
    );
  };
  return { db, run, fails };
}

test('every command has a unique name, a strict input, actors and sensible hints', () => {
  const names = COMMANDS.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const c of COMMANDS) {
    assert.match(c.name, /^[a-z_]+$/);
    assert.ok(c.description.length > 20, c.name);
    assert.ok(c.actors.length > 0, c.name);
    assert.ok(c.scopes.every((s) => (AGENT_SCOPES as readonly string[]).includes(s)), c.name);
    if (c.actors.includes('agent')) assert.ok(c.scopes.length > 0, `${c.name}: an agent tool names its scopes`);
    assert.throws(() => c.input.parse({ __unknown: 1 }), c.name);
    if (c.actors.includes('agent')) {
      assert.equal(c.annotations.readOnlyHint, c.scopes.every((x) => x === 'read' || x === 'read:health'), c.name);
      if (!c.annotations.readOnlyHint) assert.ok('idempotencyKey' in c.input.shape, `${c.name} takes an idempotency key`);
    }
    // MCP clients need JSON Schema for every input.
    assert.doesNotThrow(() => z.toJSONSchema(c.input, { io: 'input' }), c.name);
  }
});

// ── exercises ────────────────────────────────────────────────────────────────

test('find_exercises matches every word literally and combines filters', async () => {
  const s = store();
  assert.deepEqual((await s.run('find_exercises', { query: 'barbell BENCH' })).out.exercises.map((e: { id: string }) => e.id), ['cat-bench-press']);
  assert.equal((await s.run('find_exercises', { query: 'bench row' })).out.total, 0);
  assert.deepEqual((await s.run('find_exercises', { muscle: 'lats' })).out.exercises.map((e: { id: string }) => e.id), ['cat-pull-up']);
  assert.equal((await s.run('find_exercises', { equipment: ['treadmill', 'bench'] })).out.total, 2);
  const one = (await s.run('find_exercises', { query: 'pull' })).out.exercises[0];
  assert.deepEqual(one.setTypes, ['warmup', 'main', 'drop', 'failure', 'cooldown']);
  assert.equal(one.version, null);
  assert.equal(one.own, false);
  const ref = (await s.run('get_reference', {})).out;
  assert.deepEqual(
    ref.metrics.filter((m: { id: string }) => m.id === 'reps').map((m: { max: number; wholeNumbers: boolean }) => [m.max, m.wholeNumbers]),
    [[1000, true]],
  );
});

const ownBase = { name: 'Ring dip', muscles: [{ slug: 'chest', share: 1 }], bodyFraction: 0.95, metrics: ['load', 'reps'], oneSideAtATime: false };

test('own exercises: added weight on a body move, a duplicate name kept with a notice, versions, archive on delete', async () => {
  const s = store();
  const made = (await s.run('create_exercise', ownBase)).out.exercise;
  assert.deepEqual(made.metrics, ['added_load', 'reps']);
  assert.deepEqual(made.categories, ['strength', 'bodyweight']);
  assert.match(made.version, /^\d+$/);
  assert.equal((await s.run('create_exercise', ownBase)).notices[0]!.code, 'same_name');
  await s.fails('update_exercise', { exerciseId: made.id, name: 'Y' }, 'invalid', 'version');
  await s.fails('update_exercise', { exerciseId: made.id, version: '999', name: 'Y' }, 'stale');
  const u = (await s.run('update_exercise', { exerciseId: made.id, version: made.version, name: 'Ring dip (rings)' })).out.exercise;
  assert.equal(u.name, 'Ring dip (rings)');
  assert.deepEqual(u.metrics, made.metrics);
  assert.notEqual(u.version, made.version);
  const t = (await s.run('create_template', { name: 'Dips', exercises: [{ exerciseId: made.id, sets: [{ values: { added_load: 10, reps: 8 } }] }] })).out.template;
  const del = await s.run('delete_exercise', { exerciseId: made.id, version: u.version });
  assert.equal(del.notices[0]!.code, 'used_by_template');
  assert.equal((await s.run('find_exercises', { mine: true })).out.total, 1);
  // Archived, not removed: the template still reads it.
  assert.equal((await s.run('get_template', { templateId: t.id })).out.template.exercises[0].name, 'Ring dip (rings)');
  assert.equal((await s.run('get_exercise', { exerciseId: made.id })).out.exercise.deleted, true);
});

test('set_exercise_preference: null for a first one, its version after; units checked against the columns', async () => {
  const s = store();
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: '5', favorite: true }, 'stale');
  const p = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, favorite: true, units: { load: 'lb' }, restSec: 90 })).out.preference;
  assert.deepEqual([p.favorite, p.units, p.restSec], [true, { load: 'lb' }, 90]);
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, note: 'x' }, 'stale');
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: p.version, units: { distance: 'km' } }, 'invalid', 'units');
  const q = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: p.version, note: 'Arch' })).out.preference;
  assert.deepEqual([q.favorite, q.note, q.units, q.restSec], [true, 'Arch', { load: 'lb' }, 90]);
  // An exercise an agent adds starts with the saved units and rest; what the agent sends wins.
  const t = (await s.run('create_template', { name: 'Push', exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 5 } }, { restSec: 60 }] }] })).out.template;
  assert.deepEqual(t.exercises[0].display, { load: 'lb' });
  assert.deepEqual(
    t.exercises[0].sets.map((x: { restSec: number }) => x.restSec),
    [90, 60],
  );
  assert.equal((await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.preference.version, q.version);
});

test("removing a column from an own exercise removes its saved unit in the same change (ADR 0031)", async () => {
  const s = store();
  const made = (await s.run('create_exercise', ownBase)).out.exercise;
  await s.run('set_exercise_preference', { exerciseId: made.id, version: null, note: 'Slow', units: { added_load: 'lb' } });
  await s.run('update_exercise', { exerciseId: made.id, version: made.version, metrics: ['reps'] });
  const { exercise, preference } = (await s.run('get_exercise', { exerciseId: made.id })).out;
  assert.deepEqual([exercise.metrics, preference.units, preference.note], [['reps'], {}, 'Slow']);
});

// ── templates: one naming rule (O3) ──────────────────────────────────────────

const bench = (load: number, reps: number, extra: Record<string, unknown> = {}) => ({ exerciseId: 'cat-bench-press', sets: [{ values: { load, reps }, ...extra }] });

test('a template name another has is numbered for the app and agents alike, with a notice', async () => {
  const s = store();
  const a = await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] });
  assert.equal(a.notices.length, 0);
  const b = await s.run('create_template', { name: 'Push', exercises: [] });
  assert.equal(b.out.template.name, 'Push 2');
  assert.equal(b.notices[0]!.code, 'renamed');
  const c = await s.run('create_template', { name: 'push', exercises: [] }, { actor: APP });
  assert.equal(c.out.template.name, 'push 3');
  const copy = await s.run('copy_template', { templateId: a.out.template.id });
  assert.equal(copy.out.template.name, 'Push 4');
  assert.notEqual(copy.out.template.exercises[0].id, a.out.template.exercises[0].id);
  const r = await s.run('rename_template', { templateId: b.out.template.id, version: b.out.template.version, name: 'Push' });
  assert.equal(r.out.name, 'Push 2');
  const kept = await s.run('rename_template', { templateId: b.out.template.id, version: (await s.run('get_template', { templateId: b.out.template.id })).out.template.version, name: 'Pull' });
  assert.equal(kept.out.name, 'Pull');
});

test('templates refuse columns and set types the exercise lacks, values past the limits, and keep what an update leaves out', async () => {
  const s = store();
  await s.fails('create_template', { name: 'X', exercises: [{ exerciseId: 'cat-run', sets: [{ values: { load: 10 } }] }] }, 'invalid', 'load');
  await s.fails('create_template', { name: 'X', exercises: [{ exerciseId: 'cat-run', sets: [{ type: 'drop' }] }] }, 'invalid', 'type');
  await s.fails('create_template', { name: 'X', exercises: [bench(60, 5.5)] }, 'invalid', 'reps');
  await s.fails('create_template', { name: 'X', exercises: [bench(2001, 5)] }, 'invalid', 'load');
  const t = (await s.run('create_template', { name: 'Push', exercises: [{ exerciseId: 'cat-bench-press', note: 'Pause', sets: [{ type: 'warmup', values: { load: 40, reps: 8 }, note: 'easy' }] }] })).out.template;
  const e = t.exercises[0];
  const u = (await s.run('update_template', { templateId: t.id, version: t.version, exercises: [{ id: e.id, exerciseId: e.exerciseId, sets: [{ id: e.sets[0].id, values: { load: 45, reps: 8 } }, {}] }] })).out
    .template;
  assert.equal(u.exercises[0].note, 'Pause');
  assert.deepEqual([u.exercises[0].sets[0].type, u.exercises[0].sets[0].note, u.exercises[0].sets[0].values], ['warmup', 'easy', { load: 45, reps: 8 }]);
  assert.equal(u.exercises[0].sets[1].type, 'main');
  await s.fails('update_template', { templateId: t.id, version: t.version, name: 'Y' }, 'stale');
});

// ── workouts ─────────────────────────────────────────────────────────────────

test('log_workout: times within 24 hours, done times within it, medals against earlier workouts, body weight from the latest weigh-in', async () => {
  const s = store();
  const w = { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z' };
  await s.fails('log_workout', { ...w, endedAt: '2026-12-10T09:00:00Z', exercises: [bench(60, 5)] }, 'invalid', 'endedAt');
  await s.fails('log_workout', { ...w, endedAt: '2026-12-11T10:00:01Z', exercises: [bench(60, 5)] }, 'invalid', 'endedAt');
  await s.fails('log_workout', { ...w, exercises: [bench(60, 5, { doneAt: '2026-12-10T12:00:00Z' })] }, 'invalid', 'doneAt');
  await s.fails('log_workout', { ...w, exercises: [{ exerciseId: 'cat-bench-press', sets: [] }] }, 'invalid', 'sets');
  await s.run('log_weight', { massKg: 81, at: '2026-12-09T07:00:00+05:30' });
  await s.run('log_weight', { massKg: 79, at: '2026-12-11T07:00:00+05:30' });
  const first = (await s.run('log_workout', { ...w, name: 'A', exercises: [bench(60, 5)] })).out.workout;
  assert.equal(first.bodyMassKg, 81);
  const second = (await s.run('log_workout', { name: 'B', startedAt: '2026-12-12T10:00:00Z', endedAt: '2026-12-12T11:00:00Z', exercises: [bench(70, 5)] })).out.workout;
  assert.equal(second.bodyMassKg, 79);
  assert.ok(second.records.some((r: { rank: number }) => r.rank === 1), JSON.stringify(second.records));
  const h = (await s.run('get_exercise_history', { exerciseId: 'cat-bench-press', limit: 1 })).out;
  assert.deepEqual(
    h.sessions.map((x: { workoutName: string }) => x.workoutName),
    ['B'],
  );
  assert.equal(h.more, true);
  assert.equal((await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.history.sessions, 2);
});

test("update_workout keeps a kept set's time and refuses times that leave a set outside", async () => {
  const s = store();
  const w = (
    await s.run('log_workout', { name: 'A', startedAt: '2026-12-10T10:00:00+05:30', endedAt: '2026-12-10T11:00:00+05:30', exercises: [bench(60, 5, { doneAt: '2026-12-10T10:20:00+05:30' })] })
  ).out.workout;
  const ex = w.exercises[0];
  const u = (
    await s.run('update_workout', {
      workoutId: w.id,
      version: w.version,
      exercises: [{ id: ex.id, exerciseId: ex.exerciseId, sets: [{ id: ex.sets[0].id, values: { load: 62.5, reps: 5 } }, { values: { load: 62.5, reps: 4 } }] }],
    })
  ).out.workout;
  assert.equal(u.exercises[0].sets[0].doneAt, '2026-12-10T10:20:00.000+05:30');
  assert.equal(u.exercises[0].sets[1].doneAt, '2026-12-10T11:00:00.000+05:30');
  await s.fails('update_workout', { workoutId: w.id, version: u.version, startedAt: '2026-12-10T10:30:00+05:30' }, 'invalid', 'doneAt');
});

test('the phone runs a workout as rows: start from a template, add and tick sets, finish with medals; agents leave it alone', async () => {
  const s = store();
  await s.run('log_weight', { massKg: 80, at: '2026-12-01T07:00:00Z' });
  await s.run('log_workout', { name: 'Old', startedAt: '2026-12-05T10:00:00Z', endedAt: '2026-12-05T11:00:00Z', exercises: [bench(60, 5)] });
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] })).out.template;
  const start = '2026-12-14T18:00:00.000+05:30';
  const id = (await s.run('start_workout', { templateId: t.id, startedAt: start }, { actor: APP, now: start })).out.workoutId;
  const w = (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  assert.equal(w.name, 'Push');
  assert.equal(w.endedAt, null);
  const inst = w.exercises[0];
  await s.fails('update_workout', { workoutId: id, version: w.version, name: 'X' }, 'in_progress');
  await s.fails('delete_workout', { workoutId: id, version: w.version }, 'in_progress');
  const added = (await s.run('add_workout_set', { instanceId: inst.id, values: { load: 80 } }, { actor: APP })).out.setId;
  await s.run('update_workout_set', { setId: added, values: { reps: 3 } }, { actor: APP });
  await s.run('complete_workout_set', { setId: inst.sets[0].id, done: true, doneAt: '2026-12-14T18:10:00+05:30' }, { actor: APP });
  await s.run('complete_workout_set', { setId: added, done: true, doneAt: '2026-12-14T18:20:00+05:30' }, { actor: APP });
  await assert.rejects(() => s.run('complete_workout_set', { setId: added, done: true, doneAt: '2026-12-14T17:00:00+05:30' }, { actor: APP }), /within the workout/);
  const pull = (await s.run('add_workout_exercise', { workoutId: id, exerciseId: 'cat-pull-up', afterId: null }, { actor: APP })).out.instanceId;
  const fin = (await s.run('finish_workout', { workoutId: id }, { actor: APP, now: '2026-12-14T19:00:00+05:30' })).out;
  assert.ok(fin.medals > 0);
  const done = (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  assert.deepEqual(
    done.exercises.map((e: { exerciseId: string }) => e.exerciseId),
    ['cat-bench-press'],
    'not-done sets and empty exercises go',
  );
  assert.ok(!done.exercises.some((e: { id: string }) => e.id === pull));
  assert.deepEqual(
    done.exercises[0].sets.map((x: { values: object }) => x.values),
    [
      { load: 60, reps: 5 },
      { load: 80, reps: 3 },
    ],
  );
  assert.equal(done.bodyMassKg, 80);
  assert.equal(done.templateId, t.id);
});

test('a workout left running more than 24 hours ends at its last done set, and says so', async () => {
  const s = store();
  const start = '2026-12-10T10:00:00.000Z';
  const id = (await s.run('start_workout', { name: 'Long', startedAt: start }, { actor: APP, now: start })).out.workoutId;
  await s.run('add_workout_exercise', { workoutId: id, exerciseId: 'cat-bench-press' }, { actor: APP });
  const w = (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  await s.run('complete_workout_set', { setId: w.exercises[0].sets[0].id, done: true, doneAt: '2026-12-10T10:40:00Z' }, { actor: APP });
  const fin = await s.run('finish_workout', { workoutId: id }, { actor: APP, now: '2026-12-12T08:00:00.000Z' });
  assert.equal(fin.out.endedAt, '2026-12-10T10:40:00.000Z');
  assert.equal(fin.notices[0]!.code, 'ended_at_last_set');
  const id2 = (await s.run('start_workout', { name: 'Empty', startedAt: start }, { actor: APP, now: start })).out.workoutId;
  await s.run('add_workout_exercise', { workoutId: id2, exerciseId: 'cat-run' }, { actor: APP });
  const f2 = await s.run('finish_workout', { workoutId: id2 }, { actor: APP, now: '2026-12-13T08:00:00.000Z' });
  assert.equal(f2.out.endedAt, '2026-12-11T10:00:00.000Z');
});

// ── routines ─────────────────────────────────────────────────────────────────

test('routines need live templates and an end date for carry-extend; delete archives', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] })).out.template;
  const base = { name: 'PPL', schedule: { kind: 'weekly', days: { mon: t.id } }, missedPolicy: 'carry', startDate: '2026-12-14', endDate: null, reminder: { time: '07:30' }, timeZone: 'Asia/Kolkata' };
  await s.fails('create_routine', { ...base, schedule: { kind: 'weekly', days: { mon: randomUUID() } } }, 'not_found');
  await s.fails('create_routine', { ...base, missedPolicy: 'carry-extend' }, 'invalid', 'missedPolicy');
  const r = (await s.run('create_routine', base)).out.routine;
  assert.deepEqual(r.reminder, { time: '07:30' });
  const g = (await s.run('get_routine', { routineId: r.id })).out;
  assert.equal(g.today, '2026-12-14');
  assert.equal(g.occurrences[0].templateName, 'Push');
  const d = await s.run('delete_template', { templateId: t.id, version: t.version });
  assert.equal(d.notices[0]!.code, 'used_by_routine');
  await s.run('delete_routine', { routineId: r.id, version: (await s.run('get_routine', { routineId: r.id })).out.routine.version });
  assert.deepEqual((await s.run('list_routines', {})).out.routines, []);
});

// ── change log and undo ──────────────────────────────────────────────────────

test('undo_change puts every row back, once, and refuses when something changed since', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] })).out.template;
  const change = await s.run('update_template', { templateId: t.id, version: t.version, name: 'Heavy push', exercises: [bench(100, 3)] });
  const list = (await s.run('list_changes', {})).out.changes;
  assert.equal(list[0].command, 'update_template');
  assert.deepEqual(list[0].documents, [{ entity: 'template', id: t.id, action: 'changed', name: 'Heavy push' }]);
  await s.run('undo_change', { changeId: change.changeId });
  const back = (await s.run('get_template', { templateId: t.id })).out.template;
  assert.equal(back.name, 'Push');
  assert.deepEqual(back.exercises[0].sets[0].values, { load: 60, reps: 5 });
  await s.fails('undo_change', { changeId: change.changeId }, 'conflict');
  // A deleted workout comes back whole.
  const w = (await s.run('log_workout', { name: 'A', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [bench(60, 5)] })).out.workout;
  const del = await s.run('delete_workout', { workoutId: w.id, version: w.version });
  await s.fails('get_workout', { workoutId: w.id }, 'not_found');
  await s.run('undo_change', { changeId: del.changeId });
  assert.deepEqual((await s.run('get_workout', { workoutId: w.id })).out.workout.exercises[0].sets[0].values, { load: 60, reps: 5 });
  // Changed since: refused, nothing written.
  const t2 = (await s.run('create_template', { name: 'Legs', exercises: [] })).out.template;
  const ren = await s.run('rename_template', { templateId: t2.id, version: t2.version, name: 'Legs A' });
  await s.run('rename_template', { templateId: t2.id, version: (await s.run('get_template', { templateId: t2.id })).out.template.version, name: 'Legs B' });
  await s.fails('undo_change', { changeId: ren.changeId }, 'conflict');
  // An agent without the scope of a table the change wrote can't undo it.
  await s.fails('undo_change', { changeId: ren.changeId }, 'forbidden', undefined, { actor: { ...AGENT, scopes: ['read', 'write:workouts'] } });
});

test('undo of a create refuses once another change put rows under what it created (review 1, finding 1)', async () => {
  const s = store();
  // The agent creates a preference (a root with no child rows); the app then adds a unit under it, which
  // changes no column of the root (only its version, a system bump the undo check skips).
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, favorite: true });
  const created = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', units: { load: 'lb' } }, { actor: APP });
  await s.fails('undo_change', { changeId: created.id }, 'conflict');
  assert.equal(s.db.all('exercise_preference_units').length, 1);
  // A row of another document that refers to what the change created holds it back too.
  const own = (await s.run('create_exercise', { ...ownBase, name: 'Landmine press' })).out.exercise;
  const made = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  await s.run('create_template', { name: 'Push', exercises: [{ exerciseId: own.id, sets: [] }] }, { actor: APP });
  await s.fails('undo_change', { changeId: made.id }, 'conflict');
  assert.equal((await s.run('get_exercise', { exerciseId: own.id })).out.exercise.name, 'Landmine press');
  // Rows the change itself created under its own root go with it.
  const t3 = (await s.run('create_template', { name: 'Legs', exercises: [bench(100, 5)] })).out.template;
  const c3 = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  await s.run('undo_change', { changeId: c3.id });
  await s.fails('get_template', { templateId: t3.id }, 'not_found');
});

test("undo sees every row that holds back a delete: none sits in a table an agent that may write its parent can't read", () => {
  const tables = new Map(OWNED_TABLES.map((t) => [t.name, t]));
  const S = SCHEMA as unknown as Record<string, { foreignKeys: readonly { refTable: string; onDelete: string }[] }>;
  for (const [name, def] of Object.entries(S))
    for (const fk of def.foreignKeys) {
      const child = tables.get(name);
      const parent = tables.get(fk.refTable);
      if (!child || !parent || !parent.writeScope || fk.onDelete === 'set null') continue;
      const healthWriter = SCOPE_REQUIRES[parent.writeScope as keyof typeof SCOPE_REQUIRES] === 'read:health';
      assert.ok(child.readClass === 'training' || (child.readClass === 'health' && healthWriter), `${name} → ${fk.refTable}`);
    }
});

test('undo past the log horizon trusts only what is stored (review 1, finding 2)', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] })).out.template;
  const create = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  const t2 = (await s.run('create_template', { name: 'Pull', exercises: [] })).out.template;
  const create2 = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  const w = (await s.run('log_workout', { name: 'A', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [bench(60, 5)] })).out.workout;
  const del = await s.run('delete_workout', { workoutId: w.id, version: w.version });
  // An app rename of the second template, then retention drops that app change set and moves the horizon past it.
  const rename = await s.run('rename_template', { templateId: t2.id, name: 'Pull day' }, { actor: APP });
  s.db.sets.splice(s.db.sets.findIndex((c) => c.id === rename.changeId), 1);
  for (let i = s.db.rows.length - 1; i >= 0; i--) if (s.db.rows[i]!.changeSetId === rename.changeId) s.db.rows.splice(i, 1);
  s.db.horizons.set(OWNER, rename.seq!);
  // The log no longer shows the rename, but the stored row does: refused.
  await s.fails('undo_change', { changeId: create2.id }, 'conflict');
  assert.equal((await s.run('get_template', { templateId: t2.id })).out.template.name, 'Pull day');
  // A deleted row leaves nothing stored to compare: refused.
  await s.fails('undo_change', { changeId: del.changeId }, 'conflict');
  // Rows nothing touched since still undo.
  await s.run('undo_change', { changeId: create.id });
  await s.fails('get_template', { templateId: t.id }, 'not_found');
});

test(`an undo group bigger than ${UNDO_GROUP_MAX} is refused, not cut (review 1, finding 8)`, async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [] }, { actor: APP })).out.template;
  const group = randomUUID();
  let first = '';
  for (let i = 0; i <= UNDO_GROUP_MAX; i++) {
    const r = await s.run('update_template_note', { templateId: t.id, note: `n${i}` }, { actor: APP, groupId: group });
    first ||= r.changeId;
  }
  await s.fails('undo_change', { changeId: first }, 'conflict', 'changeId', { actor: APP });
  assert.equal((await s.run('get_template', { templateId: t.id })).out.template.note, `n${UNDO_GROUP_MAX}`);
});

test('a weigh-in may be ahead of the command time only as far as a phone clock may be (one constant: ISSUED_AT_SKEW_MS)', async () => {
  const s = store();
  const now = '2026-12-14T10:00:00.000Z';
  const ahead = (ms: number) => new Date(Date.parse(now) + ms).toISOString();
  await s.run('log_weight', { massKg: 80, at: ahead(ISSUED_AT_SKEW_MS) }, { now });
  await assert.rejects(() => s.run('log_weight', { massKg: 80, at: ahead(ISSUED_AT_SKEW_MS + 1000) }, { now }), (e: unknown) => e instanceof CommandError && e.code === 'invalid');
});

test('an app editor save is one group, undone whole', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] }, { actor: APP })).out.template;
  const group = randomUUID();
  const setId = t.exercises[0].sets[0].id;
  const a = await s.run('update_template_set', { setId, values: { load: 65 } }, { actor: APP, groupId: group });
  await s.run('add_template_set', { instanceId: t.exercises[0].id, values: { load: 70, reps: 3 } }, { actor: APP, groupId: group });
  await s.run('update_template_note', { templateId: t.id, note: 'go' }, { actor: APP, groupId: group });
  await s.run('undo_change', { changeId: a.changeId }, { actor: APP });
  const back = (await s.run('get_template', { templateId: t.id })).out.template;
  assert.equal(back.note, '');
  assert.deepEqual(
    back.exercises[0].sets.map((x: { values: object }) => x.values),
    [{ load: 60, reps: 5 }],
  );
});

test('handlers are deterministic: the same command, change id and time write the same rows', async () => {
  const one = store();
  const two = store();
  const cmd = commandByName('create_template')!;
  const input = { name: 'Push', exercises: [bench(60, 5)] };
  const meta = { owner: OWNER, actor: APP, now: '2026-12-14T10:00:00.000Z', changeId: randomUUID() };
  await runMem(one.db, cmd, input, meta);
  await runMem(two.db, cmd, input, meta);
  for (const t of ['templates', 'template_exercises', 'template_exercise_metrics', 'template_exercise_set_types', 'template_sets']) assert.deepEqual(one.db.all(t), two.db.all(t), t);
});

test('profile: onboarding needs every step, a weight and a height; a username is set once', async () => {
  const s = store();
  const last = { birthDate: '1990-01-01', sex: 'male', measurements: [{ kind: 'weight', value: 82 }, { kind: 'height', value: 1.8 }], at: '2026-12-14T08:00:00+05:30' };
  await s.fails('complete_onboarding', last, 'invalid', undefined, { actor: APP });
  await s.run('set_username', { username: 'lifter' }, { actor: APP });
  await s.fails('set_username', { username: 'other' }, 'conflict', undefined, { actor: APP });
  await s.run('update_profile', { displayName: 'Lifter', units: { system: 'imperial', custom: {} } }, { actor: APP });
  await assert.rejects(() => s.run('complete_onboarding', { ...last, measurements: [last.measurements[0]] }, { actor: APP }), /height/);
  assert.equal(s.db.all('body_measurements').length, 0, 'all or nothing');
  await s.run('complete_onboarding', last, { actor: APP });
  const p = (await s.run('get_profile', {})).out;
  assert.deepEqual([p.bodyMassKg, p.statureM, p.units.system], [82, 1.8, 'imperial']);
  // Agents never change the profile.
  await assert.rejects(
    () => s.run('update_profile', { displayName: 'X' }),
    (e: unknown) => e instanceof CommandError && e.code === 'forbidden',
  );
});

// ── training plans: progression rules, counted sets, supersets, timers (ADRs 0068 to 0071) ──

const RULE = { climb: 'reps', from: 8, to: 10, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null };
const logged = (day: string, exercises: unknown[]) => ({ name: 'W', startedAt: `${day}T10:00:00Z`, endedAt: `${day}T11:00:00Z`, exercises });

test('a progression rule fills in the exercise whatever the template says, wherever it is added', async () => {
  const s = store();
  await s.fails('set_exercise_preference', { exerciseId: 'cat-run', version: null, progression: RULE }, 'invalid', 'climb');
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, restSec: 90, progression: RULE });
  await s.run('log_workout', logged('2026-12-10', [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 80, reps: 10 } }, { values: { load: 80, reps: 10 } }, { values: { load: 80, reps: 10 } }] }]));
  const next = (await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out;
  assert.equal(next.next.step, 'heavier');
  assert.deepEqual(next.next.sets[0].values, { load: 82.5, reps: 8 });
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5), { exerciseId: 'cat-pull-up', sets: [{ values: { reps: 6 } }] }] })).out.template;
  const id = (await s.run('start_workout', { templateId: t.id }, { actor: APP })).out.workoutId;
  const read = async () => (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  let w = await read();
  assert.deepEqual([w.exercises[0].progression, w.exercises[0].sets[0].values], ['heavier', { load: 82.5, reps: 8 }]);
  assert.deepEqual([w.exercises[1].progression ?? null, w.exercises[1].sets[0].values], [null, { reps: 6 }]);
  await s.run('add_workout_exercise', { workoutId: id, exerciseId: 'cat-bench-press' }, { actor: APP });
  await s.run('replace_workout_exercise', { instanceId: w.exercises[1].id, exerciseId: 'cat-bench-press' }, { actor: APP });
  w = await read();
  assert.deepEqual(w.exercises.map((e: { sets: { values: object }[] }) => e.sets[0]!.values), Array(3).fill({ load: 82.5, reps: 8 }));
  // The template keeps its own numbers: today's targets are no change of plan.
  await s.run('complete_workout_set', { setId: w.exercises[0].sets[0].id, done: true }, { actor: APP });
  await s.run('finish_workout', { workoutId: id }, { actor: APP });
  assert.deepEqual((await s.run('get_template', { templateId: t.id })).out.template.exercises[0].sets[0].values, { load: 60, reps: 5 });
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', progression: null }, { actor: APP });
  assert.equal((await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.next, null);
});

test('a rule goes when its exercise no longer records what it climbs, and says so', async () => {
  const s = store();
  const made = (await s.run('create_exercise', { ...ownBase, metrics: ['load', 'reps', 'duration'] })).out.exercise;
  await s.run('set_exercise_preference', { exerciseId: made.id, version: null, note: 'Slow', progression: RULE });
  const u = await s.run('update_exercise', { exerciseId: made.id, version: made.version, metrics: ['duration'] });
  assert.ok(u.notices.some((n) => n.code === 'progression_removed'));
  assert.deepEqual([(await s.run('get_exercise', { exerciseId: made.id })).out.preference.progression, (await s.run('get_exercise', { exerciseId: made.id })).out.preference.note], [null, 'Slow']);
});

test('the user chooses which set types count: totals and new records follow, one choice kept beside another', async () => {
  const s = store();
  const sets = [{ type: 'warmup', values: { load: 100, reps: 5 } }, { values: { load: 80, reps: 5 } }];
  await s.run('log_workout', logged('2026-12-10', [{ exerciseId: 'cat-bench-press', sets }]));
  const history = async () => (await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.history;
  assert.deepEqual([(await history()).sets, (await history()).volumeKg], [1, 400]);
  await s.fails('update_profile', { setCounts: { warmup: true } }, 'forbidden');
  await s.run('update_profile', { setCounts: { warmup: true } }, { actor: APP });
  await s.run('update_profile', { setCounts: { drop: false } }, { actor: APP });
  assert.deepEqual([(await history()).sets, (await history()).volumeKg], [2, 900]);
  assert.deepEqual((await s.run('get_profile', {})).out.countedSetTypes, ['warmup', 'main', 'left', 'right', 'failure']);
  assert.equal((await s.run('get_reference', {})).out.setTypes.find((x: { id: string }) => x.id === 'warmup').counts, true);
  await s.run('update_profile', { setCounts: { warmup: false } }, { actor: APP });
  assert.deepEqual([(await history()).sets, (await history()).volumeKg], [1, 400]);
});

test('a rule that adds a set leaves the order the user gave a superset, and the template has nothing to update', async () => {
  const s = store();
  const turn = (n: number, values: object) => ({ values, turn: n });
  const t = (await s.run('create_template', { name: 'Own order', exercises: [
    { exerciseId: 'cat-bench-press', superset: 'A', sets: [1, 2, 4, 5].map((n) => turn(n, { load: 60, reps: 8 })) },
    { exerciseId: 'cat-chin-up', superset: 'A', sets: [3, 6].map((n) => turn(n, { reps: 8 })) },
  ] })).out.template;
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, progression: { ...RULE, sets: Array(5).fill({ type: 'main' }) } });
  const id = (await s.run('start_workout', { templateId: t.id }, { actor: APP })).out.workoutId;
  const w = (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  const turns = w.exercises.map((e: { sets: { turn: number }[] }) => e.sets.map((x) => x.turn));
  assert.deepEqual(turns[0].slice(0, 3), [1, 2, 4]);
  assert.equal(turns[1][0], 3);
});

test('supersets on the phone: made, reordered, added to, moved whole, split; a new template takes them from an agent', async () => {
  const s = store();
  const t = (
    await s.run('create_template', {
      name: 'Pairs',
      exercises: [
        { exerciseId: 'cat-bench-press', superset: 'A', sets: [{ values: { load: 60, reps: 8 }, restSec: 90 }, { values: { load: 60, reps: 8 }, restSec: 90 }] },
        { exerciseId: 'cat-pull-up', superset: 'A', sets: [{ values: { reps: 8 }, restSec: 60 }, { values: { reps: 8 }, restSec: 60 }] },
        { exerciseId: 'cat-run', sets: [{ values: { duration: 600 } }] },
      ],
    })
  ).out.template;
  assert.ok(t.exercises[0].superset && t.exercises[0].superset === t.exercises[1].superset);
  assert.deepEqual([t.exercises[0].sets, t.exercises[1].sets].map((x) => x.map((y: { turn: number }) => y.turn)), [[1, 3], [2, 4]]);
  const id = (await s.run('start_workout', { templateId: t.id }, { actor: APP })).out.workoutId;
  const read = async () => (await s.run('get_workout', { workoutId: id }, { actor: APP })).out.workout;
  const turns = (w: { exercises: { sets: { turn?: number }[] }[] }) => w.exercises.map((e) => e.sets.map((x) => x.turn ?? null));
  let w = await read();
  const [a, b, run] = w.exercises;
  assert.deepEqual(turns(w), [[1, 3], [2, 4], [null]]);
  await s.run('add_workout_set', { instanceId: a.id }, { actor: APP });
  assert.deepEqual(turns(await read()), [[1, 3, 5], [2, 4], [null]]);
  await s.run('move_workout_exercise', { instanceId: b.id, afterId: run.id }, { actor: APP });
  assert.deepEqual((await read()).exercises.map((e: { id: string }) => e.id), [run.id, a.id, b.id]);
  await s.run('move_workout_exercise', { instanceId: run.id, afterId: a.id }, { actor: APP });
  assert.deepEqual((await read()).exercises.map((e: { id: string }) => e.id), [a.id, b.id, run.id], 'after the whole superset');
  await s.fails('set_workout_superset', { workoutId: id, instanceIds: [a.id, b.id], setIds: [a.sets[0].id] }, 'invalid', 'setIds', { actor: APP });
  await s.run('set_workout_superset', { workoutId: id, instanceIds: [run.id, a.id, b.id] }, { actor: APP });
  w = await read();
  assert.deepEqual(w.exercises.map((e: { id: string }) => e.id), [run.id, a.id, b.id]);
  await s.run('remove_workout_exercise', { instanceId: run.id }, { actor: APP });
  // One swapped keeps its place in the round, its rule filling it in.
  await s.run('set_exercise_preference', { exerciseId: 'cat-chin-up', version: null, progression: { ...RULE, loadStepKg: null, missLimit: null, deloadPercent: null } });
  const before = await read();
  await s.run('replace_workout_exercise', { instanceId: b.id, exerciseId: 'cat-chin-up' }, { actor: APP });
  w = await read();
  assert.deepEqual(turns(w), turns(before));
  assert.ok(w.exercises[1].progression && w.exercises[0].superset === w.exercises[1].superset);
  const rests = (x: typeof w) => x.exercises.map((e: { sets: { restSec: number | null }[] }) => e.sets.map((y) => y.restSec));
  assert.equal(rests(w)[0][0], null, 'no rest inside the round');
  // A rule with more sets than the round had: the extra ones come at the end, not in the middle.
  await s.run('set_exercise_preference', { exerciseId: 'cat-run', version: null, progression: { ...RULE, climb: 'duration', from: 60, to: 120, step: 10, loadStepKg: null, missLimit: null, deloadPercent: null, sets: Array(6).fill({ type: 'main' }) } });
  await s.run('replace_workout_exercise', { instanceId: a.id, exerciseId: 'cat-run' }, { actor: APP });
  assert.deepEqual(turns(await read()), [[1, 3, 5, 6, 7, 8], [2, 4]]);
  await s.run('add_workout_round', { instanceId: a.id }, { actor: APP });
  assert.deepEqual((await read()).exercises.map((e: { sets: unknown[] }) => e.sets.length), [7, 3]);
  await s.run('split_workout_superset', { instanceId: a.id }, { actor: APP });
  await s.fails('split_workout_superset', { instanceId: a.id }, 'invalid', 'instanceId', { actor: APP });
  assert.deepEqual(turns(await read()), [Array(7).fill(null), [null, null, null]]);
});

test('timers: made, read with what they say, given to an exercise, deleted from it too', async () => {
  const s = store();
  const t = (await s.run('create_timer', { name: 'Carry', direction: 'up', durationSec: 60, everySec: 15, checkpoints: [{ atSec: 50, say: 'Push' }] })).out.timer;
  assert.ok(t.says.some((x: { text: string }) => x.text === '50 seconds. Push'));
  await s.fails('create_timer', { name: 'X', direction: 'down' }, 'invalid', 'durationSec');
  await s.fails('set_exercise_preference', { exerciseId: 'cat-run', version: null, timerId: randomUUID() }, 'not_found', 'timerId');
  await s.run('set_exercise_preference', { exerciseId: 'cat-run', version: null, timerId: t.id });
  const u = (await s.run('update_timer', { timerId: t.id, version: t.version, checkpoints: [] })).out.timer;
  assert.deepEqual([u.checkpoints, u.everySec, u.name], [[], 15, 'Carry']);
  await s.fails('update_timer', { timerId: t.id, version: t.version, name: 'Y' }, 'stale');
  await s.run('delete_timer', { timerId: t.id, version: u.version });
  assert.equal((await s.run('get_exercise', { exerciseId: 'cat-run' })).out.preference.timerId, null);
  assert.deepEqual((await s.run('list_timers', {})).out.timers, []);
});
