// Command handlers against an in-memory store that behaves like the API's runner: versions are
// the updatedAt stamps, a staged write must name the version it replaces, and a command's writes
// land all together or not at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { exerciseSchema, type Exercise } from '../exercises.ts';
import type { SyncEntity } from '../sync.ts';
import { DEFAULT_PRIVACY } from '../social.ts';
import {
  AGENT_SCOPES,
  COMMANDS,
  CommandError,
  commandByName,
  type AgentChange,
  type CommandContext,
  type CommandProfile,
  type DocOf,
  type Loaded,
  type Notice,
} from './index.ts';

const CATALOG: Exercise[] = [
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
  exerciseSchema.parse({ id: 'cat-run', name: 'Running', equipment: ['treadmill'], categories: ['cardio'], movementPattern: 'cardio', metrics: ['distance', 'duration'] }),
];

interface Row {
  doc: unknown;
  version: string;
  deleted: boolean;
}

/** A user's store plus a runner that executes one command at a time. */
function store(nowStart = '2026-12-14T10:00:00.000Z') {
  const rows = new Map<string, Row>();
  const log: AgentChange[] = [];
  let clock = Date.parse(nowStart);
  const key = (e: SyncEntity, id: string) => `${e}:${id}`;
  const profile: CommandProfile = { bodyMassKg: 80, statureM: 1.8, sex: null, birthDate: null, units: null, privacy: DEFAULT_PRIVACY };
  const loaded = <E extends SyncEntity>(e: E, id: string, r: Row): Loaded<E> => ({ id, doc: structuredClone(r.doc) as DocOf[E], version: r.version, deleted: r.deleted });
  const entries = <E extends SyncEntity>(e: E) =>
    [...rows.entries()].filter(([k]) => k.startsWith(`${e}:`)).map(([k, r]) => loaded(e, k.slice(e.length + 1), r));

  async function run(name: string, raw: unknown) {
    const cmd = commandByName(name);
    assert.ok(cmd, name);
    // Writes require a key; these tests aren't about retries, so each call gets a fresh one.
    const keyed = 'idempotencyKey' in cmd.input.shape && raw && typeof raw === 'object' && !('idempotencyKey' in raw) ? { ...raw, idempotencyKey: randomUUID() } : raw;
    const input = cmd.input.parse(keyed);
    clock += 1000;
    const now = new Date(clock).toISOString();
    const staged: { entity: SyncEntity; id: string; op: 'put' | 'delete'; doc?: unknown; expect: string | null }[] = [];
    const notices: Notice[] = [];
    let undoes: string | null = null;
    const ctx: CommandContext = {
      now,
      uuid: () => randomUUID(),
      async get(e, id, o) {
        const r = rows.get(key(e, id));
        return r && (o?.withDeleted || !r.deleted) ? loaded(e, id, r) : null;
      },
      async list(e, o) {
        return entries(e).filter((x) => o?.withDeleted || !x.deleted);
      },
      async workouts(q) {
        return entries('workout')
          .filter((w) => !w.deleted)
          .filter((w) => (q.before ? w.doc.startedAt < q.before : true))
          .filter((w) => (q.after ? w.doc.startedAt >= q.after : true))
          .filter((w) => (q.exerciseId ? w.doc.exercises.some((e) => e.exerciseId === q.exerciseId) : true))
          .filter((w) => (q.routineId ? w.doc.scheduled?.routineId === q.routineId : true))
          .filter((w) => (q.finishedOnly ? w.doc.endedAt != null : true))
          .sort((a, b) => b.doc.startedAt.localeCompare(a.doc.startedAt) || b.id.localeCompare(a.id))
          .slice(0, q.limit ?? undefined);
      },
      async catalog() {
        return CATALOG;
      },
      async profile() {
        return profile;
      },
      async changes(q) {
        const b = q.before;
        return log
          .filter((c) => !b || c.createdAt < b.at || (c.createdAt === b.at && c.id < b.id))
          .filter((c) => !q.clientId || c.clientId === q.clientId)
          .slice(0, q.limit);
      },
      async change(id) {
        return log.find((c) => c.id === id) ?? null;
      },
      put(entity, doc, expect) {
        const id = entity === 'exercise_pref' ? (doc as DocOf['exercise_pref']).exerciseId : (doc as { id: string }).id;
        staged.push({ entity, id, op: 'put', doc: structuredClone(doc), expect });
      },
      remove(entity, id, expect) {
        staged.push({ entity, id, op: 'delete', expect });
      },
      undoes(id) {
        undoes = id;
      },
      notice(n) {
        notices.push(n);
      },
    };
    const output = (await cmd.run(input, ctx)) as Record<string, unknown>;
    // Commit: check every version first, then write (all or nothing).
    for (const s of staged) {
      const cur = rows.get(key(s.entity, s.id));
      if (s.expect == null ? cur != null : cur?.version !== s.expect) throw new CommandError('stale', `commit: ${s.entity} ${s.id}`);
    }
    const changes: AgentChange['changes'] = [];
    for (const s of staged) {
      const before = rows.get(key(s.entity, s.id)) ?? null;
      const after: Row = s.op === 'put' ? { doc: s.doc, version: now, deleted: false } : { doc: before!.doc, version: now, deleted: true };
      rows.set(key(s.entity, s.id), after);
      changes.push({
        entity: s.entity,
        id: s.id,
        before: before?.doc ?? null,
        beforeDeleted: before?.deleted ?? null,
        beforeVersion: before?.version ?? null,
        after: after.doc,
        afterDeleted: after.deleted,
        afterVersion: now,
      });
    }
    if (undoes) log.find((c) => c.id === undoes)!.undoneAt = now;
    if (changes.length) log.unshift({ id: randomUUID(), clientId: 'c-1', clientName: 'Test agent', command: name, input, createdAt: now, undoneAt: null, undoes, changes });
    const out = cmd.output.parse(output) as Record<string, unknown>;
    if ('notices' in out) out.notices = [...(out.notices as Notice[]), ...notices];
    return { out: out as any, notices, staged };
  }

  async function fails(name: string, raw: unknown, code: string, pathHas?: string | number) {
    await assert.rejects(
      () => run(name, raw),
      (e: unknown) => {
        assert.ok(e instanceof CommandError, String(e));
        assert.equal(e.code, code, e.message);
        if (pathHas !== undefined) assert.ok(e.detail.path?.includes(pathHas), JSON.stringify(e.detail));
        return true;
      },
    );
  }
  return { run, fails, rows, log, profile, now: () => new Date(clock).toISOString() };
}

// ── the registry ──────────────────────────────────────────────────────────────

test('every command has a unique name, a strict input and sensible hints', () => {
  const names = COMMANDS.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const c of COMMANDS) {
    assert.match(c.name, /^[a-z_]+$/);
    assert.ok(c.description.length > 40, c.name);
    assert.ok(c.scopes.length > 0 && c.scopes.every((s) => (AGENT_SCOPES as readonly string[]).includes(s)), c.name);
    assert.throws(() => c.input.parse({ __unknown: 1 }), c.name);
    const reads = c.scopes.includes('read');
    assert.equal(c.annotations.readOnlyHint, reads, c.name);
    if (!reads) assert.ok('idempotencyKey' in c.input.shape, `${c.name} takes an idempotency key`);
    // MCP clients need JSON Schema for every input.
    assert.doesNotThrow(() => z.toJSONSchema(c.input, { io: 'input' }), c.name);
  }
});

// ── exercises ────────────────────────────────────────────────────────────────

test('find_exercises matches every word literally and combines filters', async () => {
  const s = store();
  assert.deepEqual((await s.run('find_exercises', { query: 'barbell BENCH' })).out.exercises.map((e: any) => e.id), ['cat-bench-press']);
  assert.equal((await s.run('find_exercises', { query: 'bench row' })).out.total, 0);
  // A group id finds a legacy share on it; a leaf of it does too.
  assert.deepEqual((await s.run('find_exercises', { muscle: 'lats' })).out.exercises.map((e: any) => e.id), ['cat-pull-up']);
  assert.deepEqual((await s.run('find_exercises', { equipment: ['treadmill', 'bench'] })).out.total, 2);
  assert.deepEqual((await s.run('find_exercises', { movementPattern: 'cardio' })).out.exercises.map((e: any) => e.id), ['cat-run']);
  assert.throws(() => commandByName('find_exercises')!.input.parse({ muscle: 'not-a-muscle' }));
  // Every write requires an idempotency key, so a retry can never write twice.
  for (const c of COMMANDS.filter((c) => !c.annotations.readOnlyHint)) assert.ok('idempotencyKey' in c.input.shape && !c.input.shape.idempotencyKey.safeParse(undefined).success, c.name);
  const one = (await s.run('find_exercises', { query: 'pull' })).out.exercises[0];
  assert.deepEqual(one.setTypes, ['warmup', 'main', 'drop', 'failure', 'cooldown']);
  assert.equal(one.version, null);
  assert.equal(one.own, false);
});

test('create_exercise stores the weight as added weight on a move that lifts the body, and keeps the agent shares', async () => {
  const s = store();
  const { out } = await s.run('create_exercise', {
    name: 'Ring dip',
    muscles: [
      { slug: 'chest', share: 0.4 },
      { slug: 'triceps', share: 0.6 },
    ],
    bodyFraction: 0.95,
    metrics: ['load', 'reps'],
    oneSideAtATime: false,
    equipment: ['suspension'],
    movementPattern: 'vertical-press',
  });
  assert.deepEqual(out.exercise.metrics, ['added_load', 'reps']);
  assert.deepEqual(out.exercise.muscles, [
    { slug: 'chest', share: 0.4 },
    { slug: 'triceps', share: 0.6 },
  ]);
  assert.deepEqual(out.exercise.categories, ['strength', 'bodyweight']);
  assert.deepEqual(out.exercise.defaults, { added_load: 0, reps: 10 });
  assert.equal(out.exercise.bodyFraction, 0.95);
  // A search finds it, flagged as yours.
  const found = (await s.run('find_exercises', { mine: true })).out.exercises;
  assert.equal(found[0].id, out.exercise.id);
  assert.equal(found[0].version, out.exercise.version);
});

test('create_exercise refuses what the phone refuses', async () => {
  const s = store();
  const base = { name: 'X', muscles: [], bodyFraction: 0, metrics: ['load', 'reps'], oneSideAtATime: false };
  await s.fails('create_exercise', { ...base, metrics: ['assistance', 'reps'] }, 'invalid', 'metrics');
  await s.fails('create_exercise', { ...base, defaults: { duration: 30 } }, 'invalid', 'defaults');
  await s.fails('create_exercise', { ...base, metrics: ['reps', 'reps'] }, 'invalid', 'metrics');
  assert.throws(() => commandByName('create_exercise')!.input.parse({ ...base, muscles: [{ slug: 'chest', share: 0.5 }] }), /sum to 1/);
  await s.fails('create_exercise', { ...base, equipment: ['barbell', 'barbell'] }, 'invalid', 'equipment');
  // A name exactly like another of yours is kept, with a notice; another case is another name.
  const first = await s.run('create_exercise', { ...base, name: 'Sled' });
  assert.equal(first.notices.length, 0);
  const same = await s.run('create_exercise', { ...base, name: 'Sled' });
  assert.equal(same.out.exercise.name, 'Sled');
  assert.equal(same.notices[0]!.code, 'same_name');
  assert.equal((await s.run('create_exercise', { ...base, name: 'sled' })).notices.length, 0);
});

test('update_exercise needs the current version, keeps the rest, and drops starting values of removed columns', async () => {
  const s = store();
  const made = (
    await s.run('create_exercise', { name: 'Sled push', muscles: [{ slug: 'quads', share: 1 }], bodyFraction: 0, metrics: ['load', 'distance', 'duration'], oneSideAtATime: false, defaults: { load: 40 } })
  ).out.exercise;
  await s.fails('update_exercise', { exerciseId: made.id, version: '2000-01-01T00:00:00.000Z', name: 'Y' }, 'stale');
  const { out } = await s.run('update_exercise', { exerciseId: made.id, version: made.version, metrics: ['distance', 'duration'] });
  assert.equal(out.exercise.name, 'Sled push');
  assert.deepEqual(out.exercise.metrics, ['distance', 'duration']);
  assert.deepEqual(out.exercise.defaults, {});
  // Catalogue exercises can't be changed: only your own ids are accepted.
  assert.throws(() => commandByName('update_exercise')!.input.parse({ exerciseId: 'cat-bench-press', version: 'x' }));
});

test('update_exercise keeps exactly what it was not sent, including what the form has no field for', async () => {
  const s = store();
  const made = (await s.run('create_exercise', { name: 'Step-up', muscles: [{ slug: 'quads', share: 1 }], bodyFraction: 1, metrics: ['load', 'reps'], oneSideAtATime: true })).out.exercise;
  // As a copy of a catalogue move would be: a column, set types and a starting value the form can't make.
  const row = s.rows.get(`exercise:${made.id}`)!;
  const doc = row.doc as any;
  Object.assign(doc, { metrics: ['added_load', 'reps', 'body_mass'], setTypes: ['main', 'left', 'right'], defaults: { reps: 8, body_mass: 80 }, categories: ['strength', 'bodyweight', 'compound'] });
  const v1 = (await s.run('update_exercise', { exerciseId: made.id, version: made.version, name: 'Box step-up' })).out.exercise;
  const after1 = s.rows.get(`exercise:${made.id}`)!.doc as any;
  assert.equal(after1.name, 'Box step-up');
  assert.deepEqual(after1.metrics, ['added_load', 'reps', 'body_mass']);
  assert.deepEqual(after1.setTypes, ['main', 'left', 'right']);
  assert.deepEqual(after1.defaults, { reps: 8, body_mass: 80 });
  assert.deepEqual(after1.categories, ['strength', 'bodyweight', 'compound']);
  // Changing the side choice changes the set types and nothing else.
  await s.run('update_exercise', { exerciseId: made.id, version: v1.version, oneSideAtATime: false });
  const after2 = s.rows.get(`exercise:${made.id}`)!.doc as any;
  assert.deepEqual(after2.setTypes, ['warmup', 'main', 'cooldown']);
  assert.deepEqual(after2.metrics, ['added_load', 'reps', 'body_mass']);
  // New form columns: the column the form can't name stays, with its starting value.
  const v3 = (s.rows.get(`exercise:${made.id}`)!).version;
  await s.run('update_exercise', { exerciseId: made.id, version: v3, metrics: ['load', 'reps', 'duration'] });
  const after3 = s.rows.get(`exercise:${made.id}`)!.doc as any;
  assert.deepEqual(after3.metrics, ['added_load', 'reps', 'duration', 'body_mass']);
  assert.equal(after3.defaults.body_mass, 80);
});

test('set_exercise_preference uses null for a first preference and the version after that', async () => {
  const s = store();
  await s.fails('set_exercise_preference', { exerciseId: 'cat-nope', version: null, favorite: true }, 'not_found');
  const first = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, favorite: true })).out.preference;
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, note: 'x' }, 'stale');
  const second = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: first.version, note: 'Pause on chest' })).out.preference;
  assert.deepEqual([second.favorite, second.note], [true, 'Pause on chest']);
  assert.deepEqual((await s.run('find_exercises', { favorites: true })).out.exercises.map((e: any) => e.id), ['cat-bench-press']);
});

test('set_exercise_preference keeps units and rest per exercise, checked against its columns', async () => {
  const s = store();
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, units: { load: 'km' } }, 'invalid', 'units');
  await s.fails('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, units: { distance: 'mi' } }, 'invalid', 'units');
  const first = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, units: { load: 'lb' }, restSec: 150 })).out.preference;
  assert.deepEqual([first.units, first.restSec, first.favorite], [{ load: 'lb' }, 150, false]);
  // Sending only the note keeps units and rest.
  const second = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: first.version, note: 'Wide grip' })).out.preference;
  assert.deepEqual([second.units, second.restSec, second.note], [{ load: 'lb' }, 150, 'Wide grip']);
  const read = (await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.preference;
  assert.deepEqual([read.units, read.restSec, read.version], [{ load: 'lb' }, 150, second.version]);
  const cleared = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: second.version, units: {}, restSec: null })).out.preference;
  assert.deepEqual([cleared.units, cleared.restSec], [{}, null]);
  // A saved rest goes up to an hour, like a set's own rest, and no further.
  const hour = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: cleared.version, restSec: 3600 })).out.preference;
  assert.equal(hour.restSec, 3600);
  await assert.rejects(s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: hour.version, restSec: 3601 }), /restSec|3600/);
});

test('a saved unit that is no longer offered never breaks reading or saving the preference', async () => {
  const s = store();
  const first = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, favorite: true, note: 'Wide grip', restSec: 90 })).out.preference;
  // An older version saved a unit this one no longer offers.
  const row = s.rows.get('exercise_pref:cat-bench-press')!;
  row.doc = { ...(row.doc as object), units: { load: 'stone' } };
  const read = (await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out.preference;
  assert.deepEqual([read.favorite, read.note, read.units, read.restSec], [true, 'Wide grip', {}, 90]);
  // Changing something else keeps the stored unit as it was.
  const next = (await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: first.version, note: 'Pause' })).out.preference;
  assert.deepEqual([next.note, next.units], ['Pause', {}]);
  assert.deepEqual((s.rows.get('exercise_pref:cat-bench-press')!.doc as any).units, { load: 'stone' });
  // A plan skips it.
  const t = (await s.run('create_template', { name: 'Push', exercises: [{ exerciseId: 'cat-bench-press', sets: [{}] }] })).out.template;
  assert.deepEqual([t.exercises[0].display, t.exercises[0].sets[0].restSec], [{}, 90]);
});

test('an exercise an agent adds starts with the saved units and rest; what the agent sends wins', async () => {
  const s = store();
  await s.run('set_exercise_preference', { exerciseId: 'cat-bench-press', version: null, units: { load: 'lb' }, restSec: 150, note: 'Wide grip' });
  const t = (
    await s.run('create_template', {
      name: 'Push',
      exercises: [
        { exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 8 } }, { restSec: 60 }, { restSec: null }] },
        { exerciseId: 'cat-bench-press', display: { load: 'kg' }, sets: [{}] },
        { exerciseId: 'cat-run', sets: [{}] },
        { exerciseId: 'cat-bench-press', display: {}, sets: [{}] },
      ],
    })
  ).out.template;
  const [saved, sent, none, cleared] = t.exercises;
  assert.deepEqual(cleared.display, {}, 'an empty map the agent sends wins too');
  assert.deepEqual(saved.display, { load: 'lb' });
  assert.deepEqual(saved.sets.map((x: any) => x.restSec), [150, 60, null]);
  // The pinned note isn't copied: the phone shows it on the exercise in every workout.
  assert.equal(saved.note, '');
  assert.deepEqual(sent.display, { load: 'kg' });
  assert.deepEqual([none.display, none.sets[0].restSec], [{}, null]);
  // Kept exercises keep what they have and a new set in one starts empty; an exercise added by an update gets the settings.
  const u = (
    await s.run('update_template', {
      templateId: t.id,
      version: t.version,
      exercises: [
        { id: sent.id, exerciseId: 'cat-bench-press', sets: [{ id: sent.sets[0].id }, {}] },
        { exerciseId: 'cat-bench-press', sets: [{}] },
      ],
    })
  ).out.template;
  assert.deepEqual(u.exercises[0].display, { load: 'kg' });
  assert.deepEqual(u.exercises[0].sets.map((x: any) => x.restSec), [150, null]);
  assert.deepEqual([u.exercises[1].display, u.exercises[1].sets[0].restSec], [{ load: 'lb' }, 150]);
  // log_workout does the same.
  const w = (await s.run('log_workout', { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 5 } }] }] })).out.workout;
  assert.deepEqual([w.exercises[0].display, w.exercises[0].sets[0].restSec], [{ load: 'lb' }, 150]);
});

// ── templates and workouts ───────────────────────────────────────────────────

test('create_template refuses columns and set types the exercise does not have, and keeps a duplicate name as sent', async () => {
  const s = store();
  const ok = { name: 'Push', exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 8 }, restSec: 120 }] }] };
  await s.fails('create_template', { ...ok, exercises: [{ exerciseId: 'cat-nope', sets: [] }] }, 'not_found');
  await s.fails('create_template', { ...ok, exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { distance: 5 } }] }] }, 'invalid', 'values');
  await s.fails('create_template', { ...ok, exercises: [{ exerciseId: 'cat-run', sets: [{ type: 'drop' }] }] }, 'invalid', 'type');
  await s.fails('create_template', { ...ok, exercises: [{ exerciseId: 'cat-bench-press', display: { load: 'km' }, sets: [] }] }, 'invalid', 'display');
  const a = (await s.run('create_template', ok)).out.template;
  const b = await s.run('create_template', ok);
  assert.equal(b.out.template.name, 'Push');
  assert.equal(b.notices[0]!.code, 'same_name');
  // Only the exact name counts: a different case is a different name, with no notice.
  assert.equal((await s.run('create_template', { ...ok, name: 'push' })).notices.length, 0);
  // An update keeps instance and set ids that are sent back.
  const ex = a.exercises[0];
  const u = (
    await s.run('update_template', { templateId: a.id, version: a.version, exercises: [{ id: ex.id, exerciseId: ex.exerciseId, sets: [{ id: ex.sets[0].id, values: { load: 62.5, reps: 8 } }, { values: { load: 62.5, reps: 8 } }] }] })
  ).out.template;
  assert.equal(u.exercises[0].id, ex.id);
  assert.equal(u.exercises[0].sets[0].id, ex.sets[0].id);
  assert.equal(u.exercises[0].sets.length, 2);
  // A kept set keeps the rest it had; a new set starts with none.
  assert.equal(u.exercises[0].sets[0].restSec, 120);
  assert.equal(u.exercises[0].sets[1].restSec, null);
  await s.fails('update_template', { templateId: a.id, version: a.version, name: 'Old' }, 'stale');
});

test('kept sets and exercises keep every field the update leaves out', async () => {
  const s = store();
  const t = (
    await s.run('create_template', {
      name: 'Keep',
      exercises: [{ exerciseId: 'cat-bench-press', note: 'pause reps', display: { load: 'lb' }, sets: [{ type: 'warmup', values: { load: 40, reps: 10 }, restSec: 90, note: 'easy' }] }],
    })
  ).out.template;
  const ex = t.exercises[0];
  const kept = (
    await s.run('update_template', { templateId: t.id, version: t.version, exercises: [{ id: ex.id, exerciseId: ex.exerciseId, sets: [{ id: ex.sets[0].id, values: { load: 45, reps: 10 } }] }] })
  ).out.template;
  const e = kept.exercises[0];
  assert.equal(e.note, 'pause reps');
  assert.deepEqual(e.display, { load: 'lb' });
  assert.deepEqual(
    { type: e.sets[0].type, restSec: e.sets[0].restSec, note: e.sets[0].note, values: e.sets[0].values },
    { type: 'warmup', restSec: 90, note: 'easy', values: { load: 45, reps: 10 } },
  );
  // Sent fields replace: a null rest clears it, an empty note clears it, values left out stay.
  const cleared = (
    await s.run('update_template', { templateId: t.id, version: kept.version, exercises: [{ id: ex.id, exerciseId: ex.exerciseId, note: '', display: {}, sets: [{ id: ex.sets[0].id, restSec: null, note: '', type: 'main' }] }] })
  ).out.template.exercises[0];
  assert.equal(cleared.note, '');
  assert.deepEqual(cleared.display, {});
  assert.deepEqual(
    { type: cleared.sets[0].type, restSec: cleared.sets[0].restSec, note: cleared.sets[0].note, values: cleared.sets[0].values },
    { type: 'main', restSec: null, note: '', values: { load: 45, reps: 10 } },
  );
});

const bench = (load: number, reps: number) => ({ exerciseId: 'cat-bench-press', sets: [{ values: { load, reps } }] });

test('log_workout checks its times and gives medals against earlier workouts only', async () => {
  const s = store();
  await s.fails('log_workout', { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T09:00:00Z', exercises: [bench(60, 5)] }, 'invalid', 'endedAt');
  await s.fails('log_workout', { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2027-01-10T09:00:00Z', exercises: [bench(60, 5)] }, 'invalid', 'endedAt');
  await s.fails(
    'log_workout',
    { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 5 }, doneAt: '2026-12-10T12:00:00Z' }] }] },
    'invalid',
    'doneAt',
  );
  await s.fails('log_workout', { name: 'W', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [{ exerciseId: 'cat-bench-press', sets: [] }] }, 'invalid', 'sets');
  const first = (await s.run('log_workout', { name: 'A', startedAt: '2026-12-10T10:00:00Z', endedAt: '2026-12-10T11:00:00Z', exercises: [bench(60, 5)] })).out.workout;
  assert.equal(first.bodyMassKg, 80);
  const second = (await s.run('log_workout', { name: 'B', startedAt: '2026-12-12T10:00:00Z', endedAt: '2026-12-12T11:00:00Z', exercises: [bench(70, 5)] })).out.workout;
  assert.ok(second.records.some((r: any) => r.rank === 1), JSON.stringify(second.records));
  // An older, lighter workout logged afterwards is ranked against what came before it: nothing.
  await s.run('log_workout', { name: 'C', startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T11:00:00Z', exercises: [bench(50, 5)] });
  // Medals already stored on later workouts stay as they were.
  assert.deepEqual((await s.run('get_workout', { workoutId: second.id })).out.workout.records, second.records);
  // History lists finished workouts newest first.
  const h = (await s.run('get_exercise_history', { exerciseId: 'cat-bench-press', limit: 2 })).out;
  assert.deepEqual(h.sessions.map((x: any) => x.workoutName), ['B', 'A']);
  assert.equal(h.more, true);
  assert.ok(h.series.length > 0);
  const g = (await s.run('get_exercise', { exerciseId: 'cat-bench-press' })).out;
  assert.equal((g.history as any).sessions, 3);
});

test('update_workout keeps the time a kept set was done unless it is sent', async () => {
  const s = store();
  const w = (
    await s.run('log_workout', {
      name: 'A',
      startedAt: '2026-12-10T10:00:00Z',
      endedAt: '2026-12-10T11:00:00Z',
      exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 60, reps: 5 }, doneAt: '2026-12-10T10:20:00Z' }] }],
    })
  ).out.workout;
  const ex = w.exercises[0];
  const set = ex.sets[0];
  const u = (
    await s.run('update_workout', {
      workoutId: w.id,
      version: w.version,
      exercises: [{ id: ex.id, exerciseId: ex.exerciseId, sets: [{ id: set.id, values: { load: 62.5, reps: 5 } }, { values: { load: 62.5, reps: 4 } }] }],
    })
  ).out.workout;
  assert.equal(u.exercises[0].sets[0].doneAt, '2026-12-10T10:20:00.000Z');
  assert.equal(u.exercises[0].sets[1].doneAt, '2026-12-10T11:00:00.000Z');
});

test('update_workout and delete_workout leave a workout running on the phone alone', async () => {
  const s = store();
  const id = randomUUID();
  const t = '2026-12-14T09:00:00.000Z';
  s.rows.set(`workout:${id}`, {
    doc: { id, name: 'Live', note: '', templateId: null, templateUpdatedAt: null, scheduled: null, startedAt: t, endedAt: null, bodyMassKg: null, exercises: [], records: [], updatedAt: t },
    version: t,
    deleted: false,
  });
  await s.fails('update_workout', { workoutId: id, version: t, name: 'X' }, 'in_progress');
  await s.fails('delete_workout', { workoutId: id, version: t }, 'in_progress');
});

// ── routines ─────────────────────────────────────────────────────────────────

test('create_routine needs live templates and an end date for carry-extend', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Push', exercises: [bench(60, 5)] })).out.template;
  const base = { name: 'PPL', schedule: { kind: 'weekly', days: { mon: t.id } }, missedPolicy: 'carry', startDate: '2026-12-14', endDate: null, reminder: null, timeZone: 'Asia/Kolkata' };
  await s.fails('create_routine', { ...base, schedule: { kind: 'weekly', days: { mon: randomUUID() } } }, 'not_found');
  await s.fails('create_routine', { ...base, missedPolicy: 'carry-extend' }, 'invalid', 'missedPolicy');
  const r = (await s.run('create_routine', base)).out.routine;
  const g = (await s.run('get_routine', { routineId: r.id })).out;
  assert.equal(g.today, '2026-12-14');
  assert.equal(g.occurrences[0].templateName, 'Push');
});

// ── change log and undo ──────────────────────────────────────────────────────

test('undo_change puts every document back, once, and refuses when something changed since', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Legs', exercises: [bench(60, 5)] })).out.template;
  const renamed = (await s.run('update_template', { templateId: t.id, version: t.version, name: 'Leg day' })).out.template;
  const [rename, create] = (await s.run('list_changes', {})).out.changes as any[];
  assert.equal(rename.command, 'update_template');
  assert.equal(create.documents[0].action, 'created');
  // Undo the rename: the old name comes back.
  await s.run('undo_change', { changeId: rename.id });
  const back = (await s.run('get_template', { templateId: t.id })).out.template;
  assert.equal(back.name, 'Legs');
  await s.fails('undo_change', { changeId: rename.id }, 'conflict');
  const undo = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  await s.fails('undo_change', { changeId: undo.id }, 'conflict');
  // The create can't be undone now: the template changed after it.
  await s.fails('undo_change', { changeId: create.id }, 'conflict');
  assert.ok(renamed.version < back.version);
  // A delete is undone by bringing it back.
  await s.run('delete_template', { templateId: t.id, version: back.version });
  const del = (await s.run('list_changes', { limit: 1 })).out.changes[0];
  await s.run('undo_change', { changeId: del.id });
  assert.equal((await s.run('get_template', { templateId: t.id })).out.deleted, false);
});

test('list_changes pages with its cursor and filters by agent; a made-up cursor is invalid', async () => {
  const s = store();
  for (const name of ['A', 'B', 'C']) await s.run('create_template', { name, exercises: [bench(60, 5)] });
  const p1 = (await s.run('list_changes', { limit: 2 })).out;
  assert.equal(p1.changes.length, 2);
  assert.ok(p1.next);
  const p2 = (await s.run('list_changes', { limit: 2, cursor: p1.next })).out;
  assert.equal(p2.changes.length, 1);
  assert.equal(p2.next, null);
  assert.equal(new Set([...p1.changes, ...p2.changes].map((c: any) => c.id)).size, 3);
  assert.equal((await s.run('list_changes', { clientId: 'c-1' })).out.changes.length, 3);
  assert.equal((await s.run('list_changes', { clientId: 'someone-else' })).out.changes.length, 0);
  await s.fails('list_changes', { cursor: 'yesterday' }, 'invalid');
});

test('undo_change refuses, writing nothing, when the old copy no longer fits the schema', async () => {
  const s = store();
  const t = (await s.run('create_template', { name: 'Legs', exercises: [bench(60, 5)] })).out.template;
  await s.run('update_template', { templateId: t.id, version: t.version, name: 'Leg day' });
  const [rename] = (await s.run('list_changes', { limit: 1 })).out.changes as any[];
  // As if the template was stored years ago in a shape today's schema refuses.
  s.log.find((c: any) => c.id === rename.id)!.changes[0]!.before = { id: t.id, name: '' };
  await s.fails('undo_change', { changeId: rename.id }, 'conflict');
  assert.equal((await s.run('get_template', { templateId: t.id })).out.template.name, 'Leg day');
  // A copy that parses but would lose a field today's schema no longer has is refused too.
  const full = s.log.find((c: any) => c.id === rename.id)!.changes[0]!.after as Record<string, unknown>;
  s.log.find((c: any) => c.id === rename.id)!.changes[0]!.before = { ...full, name: 'Legs', retiredField: 3 };
  await s.fails('undo_change', { changeId: rename.id }, 'conflict');
  // The same copy without that field goes back.
  s.log.find((c: any) => c.id === rename.id)!.changes[0]!.before = { ...full, name: 'Legs' };
  await s.run('undo_change', { changeId: rename.id });
  assert.equal((await s.run('get_template', { templateId: t.id })).out.template.name, 'Legs');
});
