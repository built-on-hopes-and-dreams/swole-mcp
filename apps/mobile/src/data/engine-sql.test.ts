// The phone engine against the real server (build spec §5.5, §5.6, §6.4, §14 "Phone engine"): every
// conflict rule of §5.6, the rebuild from shadow, refused commands leaving no ghost and reverting,
// a server-resolved difference flipping at acknowledgement, a row whose parent is gone marked
// "Waiting on sync", coalescing, cascades recorded, dry run, Undo before acknowledgement, the
// catalogue before the rows that need it, snapshot and reset, and a server-only command (set_username)
// as the client's next mutation, awaited. Each test has its own user; phones are
// Node SQLite files, the server the API on the harness Postgres. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE_ACCOUNT, CONSENT_NOTICES, CommandError, latestQuery, type Notice } from '@swole/shared';
import { toWire } from '../../../api/src/db/wire.ts';
import { PG_BIN, mirrorState, startSyncKit, type Phone, type SyncKit } from '../../test/sync-kit';
import { fromStored, keyText } from './rows';
import type { MutationAnswer } from './engine';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USERS = Array.from({ length: 32 }, (_, i) => u(i + 1));
const BENCH = 'cat-bench-press-powerlifting';
const SQUAT = 'cat-barbell-full-squat';

describe('the phone engine', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let k: SyncKit;
  let next = 0;
  const user = () => USERS[next++]!;
  before(async () => {
    k = await startSyncKit(USERS);
  });
  after(async () => {
    await k?.stop();
  });

  /** A phone that has taken its first sync. */
  const phone = async (owner: string) => {
    const p = await k.phone(owner);
    await p.engine.sync();
    assert.equal(p.engine.status().lastError, null);
    return p;
  };
  const converged = (p: Phone, owner: string) => {
    assert.equal(p.engine.status().pending, 0, 'nothing left to send');
    assert.deepEqual(mirrorState(p), k.serverState(owner), 'the mirror is the server');
    assert.equal(p.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _shadow')!.n, 0, 'no shadow left');
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const agentOk = async (owner: string, name: string, input: Record<string, unknown>): Promise<any> => {
    const r = await k.agent(owner, name, input);
    assert.ok(r.ok, `${name}: ${JSON.stringify(r.body)}`);
    return r.output;
  };
  const template = async (p: Phone, name: string) =>
    (await p.engine.run<{ template: { id: string } }>('create_template', { name, exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 60, reps: 5 } }] }] })).output.template.id;
  const answers = (p: Phone) => {
    const got: { changeId: string; answer: MutationAnswer }[] = [];
    p.engine.onAnswer((changeId, answer) => got.push({ changeId, answer }));
    return got;
  };
  const codes = (ns: readonly Notice[]) => ns.map((n) => n.code);
  const tpl = (p: Phone, id: string) => p.engine.read('templates', { id })[0];

  test('first sync is a snapshot; a command shows at once, is pushed once, and its echo leaves the mirror equal to the server', async () => {
    const me = user();
    const p = await phone(me);
    assert.ok(p.calls.includes('GET /v1/sync/snapshot'), 'snapshot first');
    assert.equal(p.engine.read('profiles').length, 1, 'the sign-up rows arrived');
    const id = await template(p, 'Push');
    assert.equal(tpl(p, id)?.name, 'Push', 'shown before any sync');
    assert.equal(p.engine.status().pending, 1);
    assert.ok(p.sql.getFirstSync('SELECT 1 FROM _shadow WHERE tbl = ?', 'templates'), 'the server row (none) is shadowed');
    await p.engine.sync();
    converged(p, me);
    assert.notEqual(tpl(p, id)?.version, 0, 'the server version arrived');
  });

  test('5.6: two writers change different columns of one row: both kept', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Legs');
    await p.engine.sync();
    await p.engine.run('update_template_note', { templateId: id, note: 'slow eccentrics' });
    await agentOk(me, 'rename_template', { templateId: id, version: String(tpl(p, id)!.version), name: 'Legs A' });
    await p.engine.sync();
    assert.equal(tpl(p, id)?.name, 'Legs A');
    assert.equal(tpl(p, id)?.note, 'slow eccentrics');
    converged(p, me);
  });

  test('5.6: two writers change the same column: server order wins, and the phone hears `overwrote` with who and what', async () => {
    const me = user();
    const p = await phone(me);
    const got = answers(p);
    const id = await template(p, 'Pull');
    await p.engine.sync();
    const version = String(tpl(p, id)!.version);
    // The phone renames against what it pulled; the agent's rename commits first.
    const mine = await p.engine.run('rename_template', { templateId: id, name: 'Pull (phone)' });
    await agentOk(me, 'rename_template', { templateId: id, version, name: 'Pull (Claude)' });
    await p.engine.sync();
    assert.equal(tpl(p, id)?.name, 'Pull (phone)');
    const answer = got.find((g) => g.changeId === mine.changeId)!.answer;
    const n = answer.notices.find((x) => x.code === 'overwrote' && x.detail?.column === 'name');
    assert.ok(n, JSON.stringify(answer.notices));
    assert.equal(n.detail!.previous, 'Pull (Claude)');
    assert.equal(n.detail!.by, 'Claude');
    converged(p, me);
  });

  test('5.6: an agent changing an aggregate it read at an old version is stale', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Arms');
    await p.engine.sync();
    const old = String(tpl(p, id)!.version);
    await p.engine.run('rename_template', { templateId: id, name: 'Arms 2x' });
    await p.engine.sync();
    const r = await k.agent(me, 'rename_template', { templateId: id, version: old, name: 'Arms (Claude)' });
    assert.equal(r.ok, false);
    assert.equal((r.body as { error: string }).error, 'stale');
  });

  test('5.6: the app edits a row another writer deleted: refused, listed under "Couldn\'t sync" with its input, the preview gone', async () => {
    const me = user();
    const p = await phone(me);
    const w = (await agentOk(me, 'log_workout', { name: 'Run', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T11:00:00Z', exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 50, reps: 5 } }] }] })).workout;
    await p.engine.sync();
    await p.engine.run('update_workout_details', { workoutId: w.id, note: 'felt good' });
    assert.equal(p.engine.read('workouts', { id: w.id })[0]?.note, 'felt good');
    await agentOk(me, 'delete_workout', { workoutId: w.id, version: w.version });
    await p.engine.sync();
    assert.equal(p.engine.read('workouts', { id: w.id }).length, 0, 'no ghost');
    const [rej] = p.engine.rejected();
    assert.equal(rej?.command, 'update_workout_details');
    assert.equal(rej?.error.error, 'not_found');
    assert.deepEqual(rej?.input, { workoutId: w.id, note: 'felt good' });
    converged(p, me);
    // Discard takes it off the list.
    p.engine.discard(rej!.changeId);
    await new Promise((r) => setImmediate(r));
    assert.equal(p.engine.rejected().length, 0);
  });

  test('5.6: the app adds a child under a parent deleted elsewhere: "Waiting on sync" until refused, then no ghost', async () => {
    const me = user();
    const p = await phone(me);
    const w = (await agentOk(me, 'log_workout', { name: 'Lift', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T11:00:00Z', exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 50, reps: 5 } }] }] })).workout;
    await p.engine.sync();
    const [inst] = p.engine.read('workout_exercises', { workout_id: w.id });
    const added = await p.engine.run<{ setId: string }>('add_workout_set', { instanceId: inst!.id as string, values: { load: 55, reps: 5 } });
    assert.equal(p.engine.read('workout_sets', { workout_id: w.id }).length, 2);
    await agentOk(me, 'delete_workout', { workoutId: w.id, version: w.version });
    // The push fails as a whole (the server is down for it); the pull still brings the delete.
    p.fail('error', 1, 'sync/push');
    await p.engine.sync();
    assert.equal(p.engine.status().conflicted, 1, 'its parent is gone: waiting on sync');
    assert.deepEqual(p.engine.conflicted().map((c) => c.changeId), [added.changeId]);
    assert.equal(p.engine.read('workout_sets', { id: added.output.setId }).length, 0, 'the preview row is out of the mirror');
    assert.equal(p.engine.read('workouts', { id: w.id }).length, 0);
    await p.engine.sync();
    assert.equal(p.engine.rejected()[0]?.command, 'add_workout_set');
    converged(p, me);
  });

  test('5.6: the same natural row made on two phones is one row', async () => {
    const me = user();
    const [a, b] = [await phone(me), await phone(me)];
    await a.engine.run('set_exercise_preference', { exerciseId: BENCH, favorite: true });
    await b.engine.run('set_exercise_preference', { exerciseId: BENCH, note: 'elbows in' });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    const rows = k.serverRows(me, 'exercise_preferences');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.favorite, true);
    assert.equal(rows[0]!.note, 'elbows in');
    converged(a, me);
    converged(b, me);
  });

  test('5.6: the same template name made on two phones: "Push" and "Push 2"; the second phone flips at acknowledgement', async () => {
    const me = user();
    const [a, b] = [await phone(me), await phone(me)];
    const got = answers(b);
    await template(a, 'Push');
    const second = await b.engine.run<{ template: { id: string; name: string } }>('create_template', { name: 'Push', exercises: [] });
    assert.equal(second.output.template.name, 'Push', 'the phone knew no other Push');
    await a.engine.sync();
    await b.engine.sync();
    assert.equal(tpl(b, second.output.template.id)?.name, 'Push 2', "flipped to the server's name");
    assert.ok(codes(got.find((g) => g.changeId === second.changeId)!.answer.notices).includes('renamed'));
    await a.engine.sync();
    converged(a, me);
    converged(b, me);
  });

  test('5.6: two workouts started on two devices are both running', async () => {
    const me = user();
    const [a, b] = [await phone(me), await phone(me)];
    await a.engine.run('start_workout', { name: 'Morning' });
    await b.engine.run('start_workout', { name: 'Gym' });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    for (const p of [a, b]) assert.deepEqual(p.engine.read('workouts', { ended_at: null }, [['name', 'asc']]).map((w) => w.name), ['Gym', 'Morning']);
    converged(a, me);
    converged(b, me);
  });

  test('5.6: concurrent inserts into one list: both kept, in the same order everywhere', async () => {
    const me = user();
    const [a, b] = [await phone(me), await phone(me)];
    const id = await template(a, 'Full body');
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.run('add_template_exercise', { templateId: id, exerciseId: SQUAT });
    await b.engine.run('add_template_exercise', { templateId: id, exerciseId: 'cat-barbell-deadlift' });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    const order = (p: Phone) => p.engine.read('template_exercises', { template_id: id }, [['position', 'asc']]).map((e) => e.exercise_id);
    assert.equal(order(a).length, 3);
    assert.deepEqual(order(a), order(b));
    converged(a, me);
    converged(b, me);
  });

  test('a refused update reverts to the server row', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Core');
    await p.engine.sync();
    const version = String(tpl(p, id)!.version);
    await p.engine.run('rename_template', { templateId: id, name: 'Core 2.0' });
    await agentOk(me, 'delete_template', { templateId: id, version });
    await p.engine.sync();
    assert.equal(tpl(p, id)?.name, 'Core', 'back to the server name');
    assert.notEqual(tpl(p, id)?.archived_at, null);
    assert.equal(p.engine.rejected()[0]?.command, 'rename_template');
    converged(p, me);
  });

  test('coalescing: unsent edits of one value are one mutation carrying the last input; a sent one is never merged into', async () => {
    const me = user();
    const p = await phone(me);
    const w = (await p.engine.run<{ workoutId: string }>('start_workout', {})).output.workoutId;
    const inst = (await p.engine.run<{ instanceId: string }>('add_workout_exercise', { workoutId: w, exerciseId: BENCH })).output.instanceId;
    await p.engine.sync();
    const [set] = p.engine.read('workout_sets', { workout_exercise_id: inst }, [['position', 'asc']]);
    const first = await p.engine.run('update_workout_set', { setId: set!.id as string, values: { load: 80 } });
    const second = await p.engine.run('update_workout_set', { setId: set!.id as string, values: { load: 82.5 } });
    const third = await p.engine.run('update_workout_set', { setId: set!.id as string, values: { load: 85 } });
    assert.equal(second.changeId, first.changeId);
    assert.equal(third.changeId, first.changeId);
    assert.equal(p.engine.status().pending, 1);
    assert.equal(p.engine.read('workout_sets', { id: set!.id as string })[0]?.m_load, 85);
    // Another column is another key: a new mutation.
    const reps = await p.engine.run('update_workout_set', { setId: set!.id as string, values: { reps: 8 } });
    assert.notEqual(reps.changeId, first.changeId);
    await p.engine.sync();
    assert.equal(k.serverRows(me, 'workout_sets').find((s) => s.id === set!.id)!.m_load, 85);
    converged(p, me);
  });

  test('cascades are recorded, children first; Undo before the acknowledgement restores the preview from _undo', async () => {
    const me = user();
    const p = await phone(me);
    const w = (await p.engine.run<{ workoutId: string }>('start_workout', {})).output.workoutId;
    const inst = (await p.engine.run<{ instanceId: string }>('add_workout_exercise', { workoutId: w, exerciseId: BENCH })).output.instanceId;
    await p.engine.sync();
    const before = mirrorState(p);
    const sets = p.engine.read('workout_sets', { workout_exercise_id: inst }).length;
    assert.ok(sets > 0);
    p.fail('offline', 100);
    const removed = await p.engine.run('remove_workout_exercise', { instanceId: inst });
    const writes = p.sql.getAllSync<{ tbl: string; op: string }>(
      'SELECT w.tbl, w.op FROM _pending_writes w JOIN _pending p ON p.id = w.mutation_id WHERE p.change_id = ? ORDER BY w.ord',
      removed.changeId!,
    );
    assert.equal(writes.filter((x) => x.tbl === 'workout_sets' && x.op === 'd').length, sets, 'every set recorded');
    const order = writes.map((x) => x.tbl);
    assert.ok(order.lastIndexOf('workout_sets') < order.indexOf('workout_exercises'), 'children before their parent');
    assert.equal(p.engine.read('workout_sets', { workout_exercise_id: inst }).length, 0);
    // Undo, still offline: the phone's own log has the before-images.
    await p.engine.undo(removed.changeId!);
    // The rows come back as they were; their change numbers are the server's to give at acknowledgement.
    const bare = (rows: string[] | undefined) => (rows ?? []).map((r) => JSON.stringify({ ...(JSON.parse(r) as object), seq: null, version: null }));
    const restored = mirrorState(p);
    for (const t of ['workout_exercises', 'workout_sets', 'workout_exercise_metrics', 'workout_exercise_set_types']) assert.deepEqual(bare(restored[t]), bare(before[t]), `${t} restored`);
    await assert.rejects(p.engine.undo(removed.changeId!), { code: 'conflict' }, 'an undone change is not undone twice');
    p.fail(null);
    await p.engine.sync();
    assert.equal(k.serverRows(me, 'workout_sets').length, sets);
    converged(p, me);
  });

  test('Undo of an editor save undoes the whole group, after acknowledgement too', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Upper');
    await p.engine.sync();
    const group = '7a1f0c2e-1111-4222-8333-944455556666';
    const a = await p.engine.run('rename_template', { templateId: id, name: 'Upper A' }, { groupId: group });
    await p.engine.run('update_template_note', { templateId: id, note: 'heavy' }, { groupId: group });
    await p.engine.sync();
    await p.engine.undo(a.changeId!);
    assert.equal(tpl(p, id)?.name, 'Upper');
    assert.equal(tpl(p, id)?.note, '');
    await p.engine.sync();
    assert.equal(p.engine.rejected().length, 0);
    converged(p, me);
  });

  test('dry run answers the notices and writes nothing, offline', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Push day');
    await p.engine.run('create_routine', { name: 'PPL', schedule: { kind: 'weekly', days: { mon: id } }, startDate: '2026-12-21', timeZone: 'Asia/Kolkata' });
    p.fail('offline', 100);
    const state = mirrorState(p);
    const pending = p.engine.status().pending;
    const dry = await p.engine.run('delete_template', { templateId: id }, { dryRun: true });
    assert.deepEqual(codes(dry.notices), ['used_by_routine']);
    assert.equal(dry.changeId, null);
    assert.deepEqual(mirrorState(p), state);
    assert.equal(p.engine.status().pending, pending);
  });

  test('a dropped push answer: the retry is a duplicate with the stored outcome, applied once', async () => {
    const me = user();
    const p = await phone(me);
    const id = await template(p, 'Once');
    p.fail('drop', 1, 'sync/push');
    await p.engine.sync();
    assert.ok(p.engine.status().lastError);
    assert.equal(p.engine.status().pending, 1, 'kept until an answer comes');
    await p.engine.sync();
    assert.equal(k.serverRows(me, 'templates').filter((t) => t.id === id).length, 1);
    converged(p, me);
  });

  test('the catalogue comes before the rows that need it, in a snapshot and in a page; the live signal of its own push is ignored', async () => {
    const me = user();
    const p = await k.phone(me, { bundle: [] });
    assert.equal(p.engine.read('exercises', { owner_id: CATALOGUE_ACCOUNT }).length, 0, 'an empty catalogue');
    await p.engine.sync();
    assert.ok(p.calls.indexOf('GET /v1/catalog/exercises') < p.calls.indexOf('GET /v1/sync/snapshot'), 'the release before the snapshot');
    assert.equal(p.engine.read('exercises', { owner_id: CATALOGUE_ACCOUNT, id: SQUAT }).length, 1);
    assert.equal(p.sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM cat.exercise_search WHERE exercise_search MATCH 'squat'`)!.n > 0, true, 'search follows the release');
    // A new release, and an agent's workout naming its new exercise: the page says so, and the release lands first.
    const CAT = CATALOGUE_ACCOUNT;
    const rev = Number(k.kit.pg.sql(`select max(rev) from app.catalog_releases where domain = 'exercises';`)) + 1;
    k.kit.pg.sql(`
      insert into app.catalog_releases (domain, rev) values ('exercises', ${rev});
      insert into app.exercises (owner_id, id, name, catalog_rev) values ('${CAT}', 'cat-engine-test-lift', 'Engine test lift', ${rev});
      insert into app.exercise_metrics (owner_id, exercise_id, metric_id, position) values ('${CAT}', 'cat-engine-test-lift', 'load', 0), ('${CAT}', 'cat-engine-test-lift', 'reps', 1);
      insert into app.exercise_set_types (owner_id, exercise_id, set_type_id) values ('${CAT}', 'cat-engine-test-lift', 'main');`);
    await agentOk(me, 'log_workout', { name: 'New lift', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T11:00:00Z', exercises: [{ exerciseId: 'cat-engine-test-lift', sets: [{ values: { load: 40, reps: 8 } }] }] });
    let seenWithExercise: boolean | null = null;
    p.engine.onApplied((rows) => {
      if (rows.some((r) => r.tbl === 'workout_exercises')) seenWithExercise = p.engine.read('exercises', { owner_id: CATALOGUE_ACCOUNT, id: 'cat-engine-test-lift' }).length === 1;
    });
    await p.engine.sync();
    assert.equal(seenWithExercise, true, 'the release was applied before the page that needs it');
    const n = p.calls.length;
    p.engine.signal({ seq: 1_000_000, clientId: p.engine.clientId });
    await new Promise((r) => setImmediate(r));
    assert.equal(p.calls.length, n, 'its own push: no pull');
    converged(p, me);
  });

  test('a cursor below the log horizon resets to a snapshot, keeping commands not yet sent', async () => {
    const me = user();
    const p = await phone(me);
    await template(p, 'Before');
    await p.engine.sync();
    const queued = await template(p, 'Queued');
    // Another writer moves on, and the server forgets the history before it: the phone's cursor is below the horizon.
    await agentOk(me, 'create_template', { name: 'Elsewhere', exercises: [] });
    k.kit.pg.sql(`update sync.state set min_seq = seq where owner_id = '${me}';`);
    p.fail('error', 1, 'sync/push');
    await p.engine.sync();
    assert.ok(p.calls.filter((c) => c === 'GET /v1/sync/snapshot').length > 1, 'a second snapshot');
    assert.equal(tpl(p, queued)?.name, 'Queued', 'the unsent command is laid over the snapshot');
    assert.equal(p.engine.read('templates', { name: 'Elsewhere' }).length, 1);
    await p.engine.sync();
    converged(p, me);
  });

  test('a snapshot fills staging: the mirror shows its rows until the swap, an interrupted one leaves them, a command run during it and refused leaves no ghost', async () => {
    const me = user();
    const p = await phone(me);
    await template(p, 'Before');
    const running = (await p.engine.run<{ workoutId: string }>('start_workout', { name: 'Garage' })).output.workoutId;
    const w = (await agentOk(me, 'log_workout', { name: 'Lift', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T11:00:00Z', exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 50, reps: 5 } }] }] })).workout;
    await p.engine.sync();
    const [inst] = p.engine.read('workout_exercises', { workout_id: w.id });
    // The workout goes elsewhere, and the server forgets the history before it: the next pull resets.
    await agentOk(me, 'delete_workout', { workoutId: w.id, version: w.version });
    k.kit.pg.sql(`update sync.state set min_seq = seq where owner_id = '${me}';`);
    const shown = () => ({ templates: p.engine.read('templates', { name: 'Before' }).length, running: p.engine.read('workouts', { id: running }).length });

    p.fail('offline', 1, 'sync/snapshot');
    await p.engine.sync();
    assert.match(p.engine.status().lastError ?? '', /^0/, 'the snapshot was cut off');
    assert.deepEqual(shown(), { templates: 1, running: 1 }, 'an interrupted snapshot leaves the mirror as it was');

    let pages = 0;
    let added: string | null = null;
    p.before = async (call) => {
      if (call !== 'GET /v1/sync/snapshot' || ++pages !== 1) return;
      assert.deepEqual(shown(), { templates: 1, running: 1 }, 'the mirror is usable while the snapshot downloads');
      added = (await p.engine.run<{ setId: string }>('add_workout_set', { instanceId: inst!.id as string, values: { load: 55, reps: 5 } })).output.setId;
    };
    await p.engine.sync();
    p.before = null;
    assert.equal(p.engine.status().lastError, null);
    assert.ok(added);
    assert.equal(p.engine.read('workouts', { id: w.id }).length, 0, 'the snapshot brought the delete');
    assert.equal(p.engine.read('workout_sets', { id: added }).length, 0, 'the set run during the snapshot has no parent: out of the mirror');
    assert.equal(p.engine.status().conflicted, 1, 'waiting on sync');
    await p.engine.sync();
    assert.equal(p.engine.rejected()[0]?.command, 'add_workout_set');
    converged(p, me);
  });

  test('an agent change lights the live marks with who and which columns; a first sync is quiet', async () => {
    const { createLiveMarks } = await import('./marks');
    const me = user();
    const p = await k.phone(me);
    const marks = createLiveMarks({ versionOf: () => null, setTimeout: () => 0 as never, clearTimeout: () => {} });
    p.engine.onApplied((rows, o) => marks.applied(rows, o));
    const id = (await agentOk(me, 'create_template', { name: 'From Claude', exercises: [] })).template.id as string;
    await p.engine.sync();
    assert.equal(marks.get('templates', id).edit, null, 'quiet on the first sync');
    const version = String(tpl(p, id)!.version);
    await agentOk(me, 'rename_template', { templateId: id, version, name: 'From Claude 2' });
    await p.engine.sync();
    const edit = marks.get('templates', id).edit!;
    assert.equal(edit.by, 'Claude');
    assert.deepEqual(edit.changes.find((c) => c.tbl === 'templates')?.cols, ['name', 'updated_at']);
    assert.equal(p.engine.foreignVersion('templates', { id })?.by.name, 'Claude');
  });

  test('times written at mixed offsets round-trip: the pushing phone, a pulling phone and the server hold the same strings', async () => {
    const me = user();
    const a = await phone(me);
    await a.engine.run('log_weight', { at: '2026-12-19T10:00:00+05:30', massKg: 80 });
    await a.engine.run('log_weight', { at: '2026-12-19T01:00:00.250-08:00', massKg: 81 });
    await a.engine.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
    await a.engine.run('log_water', { at: '2026-12-19T23:59:00+05:30', volumeM3: 0.00025 });
    // A sleep session: its segments are keyed by start_at, a timestamptz.
    await a.engine.run('log_sleep', { startAt: '2026-12-18T23:30:00+05:30', endAt: '2026-12-19T07:00:00+05:30' });
    await agentOk(me, 'log_weight', { at: '2026-12-19T12:00:00-03:30', massKg: 82 });
    const tables = ['body_measurements', 'water_entries', 'sleep_sessions', 'sleep_segments'] as const;
    const raw = (p: Phone, t: string) => p.sql.getAllSync<Record<string, unknown>>(`SELECT * FROM "${t}" WHERE owner_id = ?`, me).map((r) => fromStored(t, r));
    const byKey = (t: string) => (x: Record<string, unknown>, y: Record<string, unknown>) => keyText(t, x).localeCompare(keyText(t, y));
    const before = Object.fromEntries(tables.map((t) => [t, raw(a, t)]));
    await a.engine.sync();
    converged(a, me);
    const b = await phone(me);
    converged(b, me);
    for (const t of tables) {
      const server = k.serverRows(me, t).map((r) => toWire(t, r) as Record<string, unknown>).sort(byKey(t));
      assert.ok(server.length > 0, `${t} reached the server`);
      assert.deepEqual(raw(a, t).sort(byKey(t)), server, `${t}: the pushing phone holds the server's strings`);
      assert.deepEqual(raw(b, t).sort(byKey(t)), server, `${t}: a phone that pulled them holds the same`);
    }
    // The echo of its own push changed no value on the pushing phone (only the server's seq and version).
    const strip = (rows: Record<string, unknown>[]) => rows.map(({ seq: _s, version: _v, ...r }) => r);
    for (const t of tables) assert.deepEqual(strip(raw(a, t).filter((r) => before[t]!.some((x) => keyText(t, x) === keyText(t, r)))).sort(byKey(t)), strip(before[t]!).sort(byKey(t)), `${t}: no change from formatting`);
    assert.deepEqual(
      a.sql.getAllSync<{ at: string }>('SELECT at FROM body_measurements WHERE owner_id = ? ORDER BY at', me).map((r) => r.at),
      ['2026-12-19T04:30:00.000Z', '2026-12-19T09:00:00.250Z', '2026-12-19T15:30:00.000Z'],
    );
  });
  test('a server-only command is the next mutation, sent at once: set_username resolves with its row pulled, so onboarding can go on', async () => {
    const me = user();
    const p = await phone(me);
    await p.engine.run('update_profile', { displayName: 'Mike', birthDate: '1995-04-02', sex: 'male' });
    p.calls.length = 0;
    const r = await p.engine.online('set_username', { username: 'Phone_Mike' });
    assert.equal(p.engine.read('profiles')[0]!.username, 'phone_mike', 'the server ran it and the pull brought it before it resolved');
    assert.deepEqual(r.notices, []);
    assert.ok(!p.calls.some((c) => c.startsWith('POST /v1/commands')), 'not a command call: the app writes through its sync client');
    assert.equal(
      k.kit.pg.sql(`select string_agg(command || ':' || client_mutation_id, ',' order by client_mutation_id) from sync.change_sets where owner_id = '${me}' and client_id = '${p.engine.clientId}';`),
      'update_profile:1,set_username:2',
      'numbered after what was queued before it, in the change log as an app change set',
    );
    await p.engine.online('complete_onboarding', { birthDate: '1995-04-02', sex: 'male' as const, measurements: [{ kind: 'weight', value: 80 }, { kind: 'height', value: 1.8 }], at: '2026-12-19T08:00:00+05:30' });
    converged(p, me);
    assert.ok(k.serverRows(me, 'profiles')[0]!.onboarded_at, 'onboarded on the server too');
    assert.equal(p.engine.rejected().length, 0);
  });

  // Supabase writes a double with 15 digits unless asked for all (the harness does too), and 165 cm or 99 lb
  // need 16 or 17: the server saw another number than was sent and refused the save (ADR 0062).
  test('a height in cm and weights in pounds that need every digit are kept exactly, and no refusal follows', async () => {
    const me = user();
    const p = await phone(me);
    const LB = 0.45359237;
    const inexact = [165 * 0.01, 99 * LB, 105.5 * LB];
    for (const v of inexact) assert.notEqual(Number(v.toPrecision(15)), v, `${v} needs more than 15 digits`);
    const [height, weight, load] = inexact as [number, number, number];
    await p.engine.run('log_measurements', { readings: [{ kind: 'height', value: height }, { kind: 'weight', value: weight }], at: '2026-12-19T08:00:00+05:30' });
    await p.engine.run('create_template', { name: 'Pounds', exercises: [{ exerciseId: BENCH, sets: [{ values: { load, reps: 5 } }] }] });
    await p.engine.sync();
    assert.deepEqual(p.engine.rejected(), []);
    const latest = (e: typeof p.engine, kind: 'height' | 'weight') => e.read('body_measurements', latestQuery(kind).where, latestQuery(kind).order, 1)[0]!.value;
    assert.equal(latest(p.engine, 'height'), height);
    assert.equal(latest(p.engine, 'weight'), weight);
    assert.equal(p.engine.read('template_sets')[0]!.m_load, load);
    converged(p, me);
    // Another phone gets the same numbers from a snapshot, and an agent's read has them too.
    const other = await phone(me);
    assert.equal(latest(other.engine, 'height'), height);
    assert.equal((await agentOk(me, 'get_profile', {})).statureM, height);
  });

  test('onboarding finishes as one command the server confirms: refused, nothing of it is kept and nothing opened; accepted, all of it is', async () => {
    const me = user();
    const p = await phone(me);
    const last = { birthDate: '1995-04-02', sex: 'male' as const, measurements: [{ kind: 'weight' as const, value: 68 }, { kind: 'height' as const, value: 165 * 0.01 }], at: '2026-12-19T08:00:00+05:30' };
    // No username yet: refused as a whole, thrown to the screen, not listed under "Couldn't sync".
    await assert.rejects(p.engine.online('complete_onboarding', last), (e) => e instanceof CommandError && e.detail.reason === 'profile_incomplete');
    const row = p.engine.read('profiles')[0]!;
    assert.deepEqual([row.onboarded_at, row.birth_date, p.engine.read('body_measurements').length], [null, null, 0]);
    assert.equal(p.engine.rejected().length, 0);
    await p.engine.online('set_username', { username: 'one_step' });
    await p.engine.run('update_profile', { displayName: 'Mike' });
    await assert.rejects(p.engine.run('complete_onboarding', last), /server only/, 'the phone never marks it done by itself');
    await p.engine.online('complete_onboarding', last);
    const done = p.engine.read('profiles')[0]!;
    assert.ok(done.onboarded_at);
    assert.deepEqual([done.birth_date, done.sex, ...p.engine.read('body_measurements', {}, [['kind_id', 'asc']]).map((m) => m.value)], ['1995-04-02', 'male', 165 * 0.01, 68]);
    converged(p, me);
  });

  test('a first load is one snapshot request, and every refusal of a change the phone showed is told once', async () => {
    const me = user();
    const p = await k.phone(me);
    await p.engine.sync();
    assert.equal(p.calls.filter((c) => c === 'GET /v1/sync/snapshot').length, 1);
    const id = await template(p, 'Mine');
    await p.engine.sync();
    const told: string[] = [];
    p.engine.onRefused((r) => told.push(...r.map((x) => `${x.command}:${x.error.error}`)));
    // Deleted elsewhere, and the hint hasn't come: the rename shows here, then the server refuses it.
    const version = String(tpl(p, id)!.version);
    await agentOk(me, 'delete_template', { templateId: id, version });
    await p.engine.run('rename_template', { templateId: id, name: 'Mine 2' });
    await p.engine.sync();
    await p.engine.sync();
    assert.deepEqual(told, p.engine.rejected().map((r) => `${r.command}:${r.error.error}`), 'told as it is listed');
    assert.equal(told.length, 1);
  });

  test("a server-only command's refusal is thrown to its caller, not listed; unreachable before it is numbered, nothing is kept; lost after, the next sync settles it", async () => {
    const [a, b] = [user(), user()];
    const pa = await phone(a);
    const pb = await phone(b);
    await pa.engine.online('set_username', { username: 'same_name' });
    await assert.rejects(pb.engine.online('set_username', { username: 'same_name' }), (e) => e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken');
    assert.equal(pb.engine.status().pending, 0, 'acknowledged');
    assert.equal(pb.engine.rejected().length, 0, 'its caller showed the refusal: not under "Couldn\'t sync"');
    assert.equal(pb.engine.read('profiles')[0]!.username, null);

    pb.fail('offline');
    await assert.rejects(pb.engine.online('set_username', { username: 'b_name' }), (e) => (e as { status?: number }).status === 0);
    assert.equal(pb.engine.status().pending, 0, 'the server was out of reach before it was numbered: nothing kept');
    assert.equal(k.kit.pg.sql(`select count(*) from sync.change_sets where owner_id = '${b}' and command = 'set_username';`), '1', 'only the refused one');

    pb.fail('drop', 1, 'push');
    await assert.rejects(pb.engine.online('set_username', { username: 'b_name' }), (e) => (e as { status?: number }).status === 0);
    assert.equal(pb.engine.status().pending, 1, 'the server may have it: kept, numbered, to go with the next sync');
    await pb.engine.sync();
    assert.equal(pb.engine.status().pending, 0);
    assert.equal(pb.engine.read('profiles')[0]!.username, 'b_name', 'the retry of the same mutation answered with what the server kept');
    assert.equal(k.kit.pg.sql(`select count(*) from sync.change_sets where owner_id = '${b}' and command = 'set_username' and status = 'committed';`), '1', 'written once');
    converged(pb, b);
  });
});
