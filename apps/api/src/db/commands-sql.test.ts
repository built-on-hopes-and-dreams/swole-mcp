// The MCP command layer's SQL (supabase/migrations/20261214155654_mcp_commands.sql) on a throwaway
// Postgres: agents' tokens can read but never write directly, command_commit is all-or-nothing with
// version checks, read-back, idempotency and undo marks, and only the server key may call it.
// Skips without Postgres binaries (pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PG_BIN, startPg, type As, type Pg } from './pg-harness.ts';

const root = join(import.meta.dirname, '../../../..');
const migrations = [
  '20261214072621_exercise_library.sql',
  '20261214102919_workout_templates.sql',
  '20261214135720_workout_routines.sql',
  '20261214155654_mcp_commands.sql',
].map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8'));

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const phone: As = { role: 'authenticated', uid: A };
const agent: As = { role: 'authenticated', uid: A, claims: { client_id: 'c-1' } };
const server: As = { role: 'service_role' };
const W1 = '11111111-1111-4111-8111-111111111111';
const W2 = '22222222-2222-4222-8222-222222222222';
const T1 = '33333333-3333-4333-8333-333333333333';
const X1 = '44444444-4444-4444-8444-444444444444';

const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'`;
let n = 0;
const changeId = () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`;

type Change = { entity: string; id: string; op: 'put' | 'delete'; expect: string | null; doc?: unknown };
type CommitArgs = { changes: Change[]; now: string; idempotencyKey?: string; undo?: string; input?: unknown; output?: unknown; user?: string; id?: string; clientId?: string | null };
const commitBody = (p: CommitArgs) => ({
  changeId: p.id ?? changeId(),
  user: p.user ?? A,
  clientId: p.clientId === undefined ? 'c-1' : p.clientId,
  clientName: 'Test agent',
  command: 'test',
  input: p.input ?? {},
  output: p.output ?? { ok: true },
  idempotencyKey: p.idempotencyKey ?? null,
  undo: p.undo ?? null,
  now: p.now,
  changes: p.changes,
});
/** Waits until another connection is inside its held transaction (its pg_sleep), so a race starts on time. */
async function holding(pg: Pg) {
  for (let i = 0; i < 100; i++) {
    const n = pg.sql(`select count(*) from pg_stat_activity where state = 'active' and query like '%pg_sleep(1)%' and pid <> pg_backend_pid();`);
    if (n !== '0') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('the held transaction never started');
}

function commit(pg: Pg, p: CommitArgs, as: As = server) {
  const body = commitBody(p);
  return pg.json<{ replayed: boolean; output: unknown; stored?: unknown[] }>(`select public.command_commit(${q(body)}::jsonb);`, as);
}
function load(pg: Pg, entities: string[], withDeleted = false) {
  return pg.json<{ entity: string; id: string; doc: Record<string, unknown>; version: string; deleted: boolean }[]>(
    `select public.command_load('${A}', array[${entities.map((e) => `'${e}'`).join(',')}], null, ${withDeleted});`,
    server,
  );
}
const workout = (id: string, at: string, note = '') => ({ id, startedAt: '2026-12-01T10:00:00.000Z', endedAt: '2026-12-01T11:00:00.000Z', updatedAt: at, note });
const throwsCode = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: Error & { stderr?: string }) => new RegExp(`command:${code}`).test(String(e.stderr ?? e.message)));

describe('MCP command SQL', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  before(async () => {
    pg = await startPg();
    pg.sql(`insert into auth.users (id) values ('${A}'), ('${B}');`);
    for (const m of migrations) pg.sql(m);
  });
  after(() => pg?.stop());

  test('an agent token reads own rows but cannot write any of them directly', () => {
    pg.sql(`insert into public.workouts (user_id, id, doc, started_at, updated_at) values ('${A}', '${W1}', ${q(workout(W1, '2026-12-01T11:00:00.000Z'))}, '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z');`, phone);
    // Not connected (no permissions row): its token reads nothing.
    assert.equal(pg.sql(`select count(*) from public.workouts;`, agent), '0');
    pg.sql(`insert into public.agent_access (user_id, client_id, scopes) values ('${A}', 'c-1', '{read,write:workouts}');`, server);
    assert.equal(pg.sql(`select count(*) from public.workouts;`, agent), '1');
    // Another agent of the same user, never connected, still reads nothing; the phone reads all.
    assert.equal(pg.sql(`select count(*) from public.workouts;`, { ...agent, claims: { client_id: 'c-9' } }), '0');
    assert.equal(pg.sql(`select count(*) from public.workouts;`, phone), '1');
    assert.throws(() => pg.sql(`insert into public.workouts (user_id, id, doc, started_at, updated_at) values ('${A}', '${W2}', ${q(workout(W2, '2026-12-01T11:00:00.000Z'))}, now(), now());`, agent), /row-level security/);
    assert.equal(pg.sql(`update public.workouts set doc = doc || '{"note":"x"}' returning 1;`, agent), '');
    let pushed: string;
    try {
      pushed = pg.sql(`select public.sync_push(${q([{ seq: 1, entity: 'workout', id: W2, op: 'upsert', updatedAt: '2026-12-01T11:00:00.000Z', doc: workout(W2, '2026-12-01T11:00:00.000Z') }, { seq: 2, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-09T00:00:00.000Z', doc: workout(W1, '2026-12-09T00:00:00.000Z', 'agent') }])}::jsonb);`, agent);
    } catch {
      pushed = 'error';
    }
    assert.ok(pushed === 'error' || !pushed.includes('"ok"'), pushed);
    assert.equal(pg.sql(`select doc ->> 'note' from public.workouts where id = '${W1}';`, server), '');
    assert.equal(pg.sql(`select count(*) from public.workouts where id = '${W2}';`, server), '0');
    // The phone still writes as before.
    assert.equal(pg.sql(`update public.workouts set doc = doc returning 1;`, phone), '1');
  });

  test('only the server key may call the command functions, and agents read neither log', () => {
    for (const who of [phone, agent]) {
      assert.throws(() => commit(pg, { now: '2026-12-02T00:00:00.000Z', changes: [] }, who), /permission denied/);
      assert.throws(() => pg.sql(`select public.command_load('${A}', array['workout']);`, who), /permission denied/);
    }
    assert.throws(() => pg.sql(`insert into public.agent_access (user_id, client_id) values ('${A}', 'x');`, phone), /permission denied/);
    assert.equal(pg.sql(`select count(*) from public.agent_access;`, phone), '1');
    assert.equal(pg.sql(`select count(*) from public.agent_access;`, agent), '0');
    assert.equal(pg.sql(`select count(*) from public.agent_access;`, { role: 'authenticated', uid: B }), '0');
    assert.throws(() => pg.sql(`insert into public.agent_access (user_id, client_id, scopes) values ('${A}', 'c-2', '{write:workouts}');`, server), /agent_access_scopes/);
    assert.throws(() => pg.sql(`insert into public.agent_access (user_id, client_id, scopes) values ('${A}', 'c-2', '{read,admin}');`, server), /agent_access_scopes/);
  });

  test('a new record must not exist; an edit must match the version it read', () => {
    const [w] = load(pg, ['workout']);
    assert.equal(w!.version, '2026-12-01T11:00:00.000Z');
    // Creating an id that already exists is stale.
    throwsCode(() => commit(pg, { now: '2026-12-02T00:00:00.000Z', changes: [{ entity: 'workout', id: W1, op: 'put', expect: null, doc: workout(W1, '2026-12-02T00:00:00.000Z') }] }), 'stale');
    // An edit against an older version is stale and writes nothing.
    throwsCode(() => commit(pg, { now: '2026-12-02T00:00:00.000Z', changes: [{ entity: 'workout', id: W1, op: 'put', expect: '2026-12-01T10:59:00.000Z', doc: workout(W1, '2026-12-02T00:00:00.000Z', 'x') }] }), 'stale');
    assert.equal(load(pg, ['workout'])[0]!.doc.note, '');
    const doc = workout(W1, '2026-12-02T00:00:00.000Z', 'edited');
    const r = commit(pg, { now: '2026-12-02T00:00:00.000Z', output: { done: 1 }, changes: [{ entity: 'workout', id: W1, op: 'put', expect: w!.version, doc }] });
    // The answer carries what is stored now, read back from the table.
    assert.deepEqual(r, { replayed: false, output: { done: 1 }, stored: [{ entity: 'workout', id: W1, doc, deleted: false, version: '2026-12-02T00:00:00.000Z' }] });
    const [after1] = load(pg, ['workout']);
    assert.equal(after1!.doc.note, 'edited');
    assert.equal(after1!.version, '2026-12-02T00:00:00.000Z');
  });

  test('all or nothing: one failing change rolls back the ones before it', () => {
    const v = load(pg, ['workout'])[0]!.version;
    throwsCode(
      () =>
        commit(pg, {
          now: '2026-12-03T00:00:00.000Z',
          changes: [
            { entity: 'template', id: T1, op: 'put', expect: null, doc: { id: T1, name: 'Push', updatedAt: '2026-12-03T00:00:00.000Z' } },
            { entity: 'workout', id: W1, op: 'put', expect: '2000-01-01T00:00:00.000Z', doc: workout(W1, '2026-12-03T00:00:00.000Z') },
          ],
        }),
      'stale',
    );
    assert.equal(load(pg, ['template']).length, 0);
    assert.equal(load(pg, ['workout'])[0]!.version, v);
  });

  test('a document whose id differs, or an unknown entity, is invalid', () => {
    throwsCode(() => commit(pg, { now: '2026-12-03T00:00:00.000Z', changes: [{ entity: 'template', id: T1, op: 'put', expect: null, doc: { id: W2, updatedAt: '2026-12-03T00:00:00.000Z' } }] }), 'invalid');
    throwsCode(() => commit(pg, { now: '2026-12-03T00:00:00.000Z', changes: [{ entity: 'profile', id: A, op: 'put', expect: null, doc: { id: A } }] }), 'invalid');
    throwsCode(() => commit(pg, { now: '2026-12-03T00:00:00.000Z', changes: [{ entity: 'template', id: T1, op: 'delete', expect: null }] }), 'invalid');
  });

  test('the catalogue and other users’ exercises are never written', () => {
    pg.sql(`insert into public.exercises (id, owner_id, doc, rev, updated_at) values ('cat-bench', null, '{"id":"cat-bench"}', 1, now());`, server);
    throwsCode(() => commit(pg, { now: '2026-12-03T00:00:00.000Z', changes: [{ entity: 'exercise', id: 'cat-bench', op: 'put', expect: null, doc: { id: 'cat-bench', updatedAt: '2026-12-03T00:00:00.000Z' } }] }), 'conflict');
    pg.sql(`insert into public.exercises (id, owner_id, doc, updated_at) values ('${X1}', '${B}', '{"id":"${X1}"}', now());`, server);
    throwsCode(() => commit(pg, { now: '2026-12-03T00:00:00.000Z', changes: [{ entity: 'exercise', id: X1, op: 'delete', expect: '2000-01-01T00:00:00.000Z' }] }), 'conflict');
    assert.equal(pg.sql(`select deleted_at is null from public.exercises where id = '${X1}';`, server), 't');
  });

  test('idempotency: the same key returns the first answer; reused for another call it conflicts', () => {
    const doc = { id: T1, name: 'Pull', updatedAt: '2026-12-04T00:00:00.000Z' };
    const first = commit(pg, { now: '2026-12-04T00:00:00.000Z', idempotencyKey: 'k1', input: { name: 'Pull' }, output: { templateId: T1 }, changes: [{ entity: 'template', id: T1, op: 'put', expect: null, doc }] });
    assert.equal(first.replayed, false);
    assert.deepEqual(first.output, { templateId: T1 });
    const again = commit(pg, { now: '2026-12-04T00:00:01.000Z', idempotencyKey: 'k1', input: { name: 'Pull' }, output: { other: 1 }, changes: [{ entity: 'template', id: T1, op: 'put', expect: null, doc }] });
    assert.deepEqual(again, { replayed: true, output: { templateId: T1 } });
    throwsCode(() => commit(pg, { now: '2026-12-04T00:00:02.000Z', idempotencyKey: 'k1', input: { name: 'Legs' }, changes: [] }), 'conflict');
    assert.equal(pg.sql(`select count(*) from public.agent_changes where idempotency_key = 'k1';`, server), '1');
    // The key is the caller's own: another agent, or the app, may use the same one.
    const T2 = '33333333-3333-4333-8333-000000000002';
    const T3 = '33333333-3333-4333-8333-000000000003';
    const other = commit(pg, { clientId: 'c-2', now: '2026-12-04T00:00:03.000Z', idempotencyKey: 'k1', input: { name: 'Legs' }, output: { templateId: T2 }, changes: [{ entity: 'template', id: T2, op: 'put', expect: null, doc: { id: T2, name: 'Legs', updatedAt: '2026-12-04T00:00:03.000Z' } }] });
    assert.equal(other.replayed, false);
    const app = commit(pg, { clientId: null, now: '2026-12-04T00:00:04.000Z', idempotencyKey: 'k1', input: { name: 'Arms' }, output: { templateId: T3 }, changes: [{ entity: 'template', id: T3, op: 'put', expect: null, doc: { id: T3, name: 'Arms', updatedAt: '2026-12-04T00:00:04.000Z' } }] });
    assert.equal(app.replayed, false);
    assert.equal(pg.sql(`select count(*) from public.agent_changes where idempotency_key = 'k1';`, server), '3');
    for (const id of [T2, T3]) pg.sql(`delete from public.workout_templates where id = '${id}';`, server);
  });

  test('two calls with the same key at once: the second waits and replays the first', async () => {
    const T4 = '33333333-3333-4333-8333-000000000004';
    const T5 = '33333333-3333-4333-8333-000000000005';
    const call = (id: string) =>
      `select public.command_commit(${q(commitBody({ now: '2026-12-04T01:00:00.000Z', idempotencyKey: 'race', input: { name: 'Race' }, output: { templateId: id }, changes: [{ entity: 'template', id, op: 'put', expect: null, doc: { id, name: 'Race', updatedAt: '2026-12-04T01:00:00.000Z' } }] }))}::jsonb);`;
    const first = pg.sqlAsync(`begin;\n${call(T4)}\nselect pg_sleep(1) \\g /dev/null\ncommit;`, server);
    await holding(pg);
    const second = pg.sqlAsync(call(T5), server);
    const [a, b] = await Promise.all([first, second]);
    assert.equal(JSON.parse(a).replayed, false);
    assert.deepEqual(JSON.parse(b), { replayed: true, output: { templateId: T4 } });
    assert.equal(pg.sql(`select count(*) from public.workout_templates where id in ('${T4}', '${T5}');`, server), '1');
    assert.equal(pg.sql(`select count(*) from public.agent_changes where idempotency_key = 'race';`, server), '1');
    pg.sql(`delete from public.workout_templates where id = '${T4}';`, server);
  });

  test('a new record the phone wrote a moment before is stale, not overwritten', async () => {
    const W3 = '77777777-7777-4777-8777-777777777777';
    // The phone's insert is not committed yet when the command looks, so there is nothing to lock.
    const phoneWrite = pg.sqlAsync(
      `begin;\ninsert into public.workouts (user_id, id, doc, started_at, updated_at) values ('${A}', '${W3}', ${q(workout(W3, '2026-12-08T00:00:00.000Z', 'phone'))}, '2026-12-01T10:00:00Z', '2026-12-08T00:00:00Z');\nselect pg_sleep(1) \\g /dev/null\ncommit;`,
      phone,
    );
    await holding(pg);
    const agentWrite = pg.sqlAsync(
      `select public.command_commit(${q(commitBody({ now: '2026-12-08T00:00:01.000Z', changes: [{ entity: 'workout', id: W3, op: 'put', expect: null, doc: workout(W3, '2026-12-08T00:00:01.000Z', 'agent') }] }))}::jsonb);`,
      server,
    );
    const refused = assert.rejects(agentWrite, (e: Error & { stderr?: string }) => /command:stale/.test(String(e.stderr)));
    await phoneWrite;
    await refused;
    assert.equal(pg.sql(`select doc ->> 'note' from public.workouts where id = '${W3}';`, server), 'phone');
    pg.sql(`delete from public.workouts where id = '${W3}';`, server);
  });

  test('the log keeps each document before and after; a delete keeps the document', () => {
    const v = load(pg, ['template'])[0]!.version;
    const id = changeId();
    commit(pg, { id, now: '2026-12-05T00:00:00.000Z', changes: [{ entity: 'template', id: T1, op: 'delete', expect: v }] });
    const [t] = load(pg, ['template'], true);
    assert.equal(t!.deleted, true);
    assert.equal(t!.doc.name, 'Pull');
    assert.equal(load(pg, ['template']).length, 0);
    const log = pg.json<{ changes: { before: { name: string }; beforeDeleted: boolean; afterDeleted: boolean; beforeVersion: string; afterVersion: string }[] }>(
      `select row_to_json(c) from public.agent_changes c where id = '${id}';`,
      server,
    );
    assert.equal(log.changes[0]!.before.name, 'Pull');
    assert.equal(log.changes[0]!.beforeDeleted, false);
    assert.equal(log.changes[0]!.afterDeleted, true);
    assert.equal(log.changes[0]!.beforeVersion, v);
    assert.equal(log.changes[0]!.afterVersion, '2026-12-05T00:00:00.000Z');
    // Undo marks the original once.
    commit(pg, { undo: id, now: '2026-12-05T00:01:00.000Z', changes: [{ entity: 'template', id: T1, op: 'put', expect: '2026-12-05T00:00:00.000Z', doc: { id: T1, name: 'Pull', updatedAt: '2026-12-05T00:01:00.000Z' } }] });
    assert.equal(load(pg, ['template'])[0]!.doc.name, 'Pull');
    assert.equal(pg.sql(`select undone_at is not null from public.agent_changes where id = '${id}';`, server), 't');
    throwsCode(() => commit(pg, { undo: id, now: '2026-12-05T00:02:00.000Z', changes: [] }), 'conflict');
  });

  test('favourites go through exercise_prefs keyed by exercise id', () => {
    commit(pg, { now: '2026-12-06T00:00:00.000Z', changes: [{ entity: 'exercise_pref', id: 'cat-bench', op: 'put', expect: null, doc: { exerciseId: 'cat-bench', favorite: true, note: '', updatedAt: '2026-12-06T00:00:00.000Z' } }] });
    const [p] = load(pg, ['exercise_pref']);
    assert.equal(p!.id, 'cat-bench');
    assert.equal(p!.doc.favorite, true);
  });

  test('command_workouts finds the workouts that hold an exercise through the exercises index', () => {
    // On a near-empty table the planner prefers another index or a scan, so they are taken away
    // for this one transaction; the count says whether the function's own query used this one.
    const scans = pg.sql(
      `begin;
do $d$ declare r record; begin
  for r in select i.indexrelid::regclass as ix, c.conname from pg_index i left join pg_constraint c on c.conindid = i.indexrelid
           where i.indrelid = 'public.workouts'::regclass and i.indexrelid <> 'public.workouts_exercises'::regclass loop
    if r.conname is not null then execute format('alter table public.workouts drop constraint %I cascade', r.conname);
    else execute format('drop index %s', r.ix); end if;
  end loop;
end $d$;
set local enable_seqscan = off;
select public.command_workouts('${A}', p_exercise => 'cat-bench-press') \\g /dev/null
select pg_stat_get_xact_numscans('public.workouts_exercises'::regclass);
rollback;`,
    );
    assert.ok(Number(scans) > 0, `index scans: ${scans}`);
  });

  test('command_workouts filters and orders the log as the phone does, for the server key only', () => {
    const ids = ['55555555-5555-4555-8555-000000000001', '55555555-5555-4555-8555-000000000002', '55555555-5555-4555-8555-000000000003', '55555555-5555-4555-8555-000000000004'];
    const R = '66666666-6666-4666-8666-666666666666';
    const doc = (id: string, start: string, ex: string, ended: boolean, routine: string | null) => ({
      id,
      startedAt: start,
      endedAt: ended ? '2026-12-20T00:00:00.000Z' : null,
      updatedAt: '2026-12-07T00:00:00.000Z',
      scheduled: routine ? { routineId: routine, occurrence: 0 } : null,
      exercises: [{ exerciseId: ex, sets: [] }],
    });
    const docs = [
      doc(ids[0]!, '2026-12-10T10:00:00.000Z', 'cat-a', true, R),
      doc(ids[1]!, '2026-12-10T10:00:00.000Z', 'cat-a', true, null),
      doc(ids[2]!, '2026-12-11T10:00:00.000Z', 'cat-b', true, null),
      doc(ids[3]!, '2026-12-12T10:00:00.000Z', 'cat-a', false, null),
    ];
    commit(pg, { now: '2026-12-07T00:00:00.000Z', changes: docs.map((d) => ({ entity: 'workout', id: d.id, op: 'put' as const, expect: null, doc: d })) });
    const call = (args: string) => pg.json<{ id: string }[]>(`select public.command_workouts('${A}'${args});`, server).map((w) => w.id).filter((id) => ids.includes(id));
    assert.deepEqual(call(''), [ids[3], ids[2], ids[1], ids[0]]);
    assert.deepEqual(call(`, p_exercise => 'cat-a', p_finished_only => true`), [ids[1], ids[0]]);
    assert.deepEqual(call(`, p_before => '2026-12-11T10:00:00Z', p_after => '2026-12-10T10:00:00Z'`), [ids[1], ids[0]]);
    assert.deepEqual(call(`, p_routine => '${R}'`), [ids[0]]);
    assert.deepEqual(call(`, p_limit => 1`), [ids[3]]);
    assert.equal(pg.json<unknown[]>(`select public.command_workouts('${B}');`, server).length, 0);
    assert.throws(() => pg.sql(`select public.command_workouts('${A}');`, phone));
    assert.throws(() => pg.sql(`select public.command_workouts('${A}');`, agent));
  });

  test('commands write the change stamp the phone pulls by', () => {
    assert.equal(pg.sql(`select count(*) from public.workout_templates where changed_at > now() - interval '1 minute';`, server), '1');
  });
});
