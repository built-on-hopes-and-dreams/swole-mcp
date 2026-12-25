// The server runner on the harness Postgres (build spec §7.3, §8): agents' writes with idempotency,
// versions as change numbers, stale and forbidden, one naming rule, undo, the audit log, effects as
// jobs, and the app's mutations with the 24-hour rule. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGENT_COMMANDS, agentOutputSchema, AGENT_SCOPES, APP_ACTOR_NAME, commandByName, commandUuid, type AgentScope } from '@swole/shared';
import { PG_BIN } from '../db/pg-harness.js';
import { u, weighIn } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { runCommand, runMutation, type Principal } from './runner.js';

const USER = u(1);
const OTHER = u(2);
const CLIENT = u(0xc1);
const DEVICE = u(0xd1);
const BENCH = 'cat-bench-press-powerlifting';

const agent = (scopes: readonly AgentScope[] = AGENT_SCOPES, userId = USER): Principal => ({ userId, kind: 'agent', clientId: 'claude', name: 'Claude', scopes });
const app: Principal = { userId: USER, kind: 'app', clientId: null, name: APP_ACTOR_NAME, scopes: [] };

describe('the runner on Postgres', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let mutation = 0;
  const call = async (name: string, input: Record<string, unknown>, who: Principal = agent()) => {
    const def = commandByName(name)!;
    const keyed = who.kind === 'agent' && !def.annotations.readOnlyHint && !('idempotencyKey' in input) ? { ...input, idempotencyKey: randomUUID() } : input;
    return runCommand(kit.db, def, who, keyed, { report: (e) => console.error(e) });
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = async (name: string, input: Record<string, unknown>, who?: Principal): Promise<any> => {
    const r = await call(name, input, who);
    assert.ok(r.ok, `${name}: ${JSON.stringify(!r.ok && r.body)}`);
    return r.output;
  };
  let lastChange = '';
  const push = (command: string, input: unknown, o: { issuedAt?: string; baseSeq?: number; groupId?: string } = {}) =>
    runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++mutation, changeId: (lastChange = randomUUID()), command, input, issuedAt: o.issuedAt ?? new Date().toISOString(), groupId: o.groupId }, o.baseSeq ?? 0, {
      commands: commandByName,
    });
  const bench = (load: number, reps: number) => ({ exerciseId: BENCH, sets: [{ values: { load, reps } }] });
  const logged = (name = 'Push') => ({ name, startedAt: '2026-12-18T10:00:00+05:30', endedAt: '2026-12-18T11:00:00+05:30', exercises: [bench(60, 5)] });

  before(async () => {
    kit = await startKit([USER, OTHER]);
    kit.pg.sql(`
      insert into app.devices (owner_id, id, platform, app_version) values ('${USER}', '${DEVICE}', 'android', '1.0');
      insert into sync.clients (id, owner_id, device_id, protocol) values ('${CLIENT}', '${USER}', '${DEVICE}', 1);`);
  });
  after(async () => {
    await kit?.stop();
  });

  test('an agent logs a workout: its version is the change number, and a retry with the same key replays it', async () => {
    const key = randomUUID();
    const first = await call('log_workout', { ...logged(), idempotencyKey: key });
    assert.ok(first.ok);
    const w = (first.output as { workout: { id: string; version: string } }).workout;
    assert.equal(w.version, String(first.seq));
    assert.equal(w.version, kit.pg.sql(`select version from app.workouts where id = '${w.id}';`));
    const again = await call('log_workout', { ...logged(), idempotencyKey: key });
    assert.ok(again.ok && again.replayed);
    assert.deepEqual(again.output, first.output);
    assert.equal(kit.pg.sql(`select count(*) from sync.change_sets where idempotency_key = '${key}';`), '1');
    const other = await call('log_workout', { ...logged('Pull'), idempotencyKey: key });
    assert.ok(!other.ok && other.body.error === 'conflict');
    const unkeyed = await runCommand(kit.db, commandByName('log_workout')!, agent(), logged());
    assert.ok(!unkeyed.ok && unkeyed.body.error === 'invalid' && (unkeyed.body.detail.path as string[])[0] === 'idempotencyKey');
    // The friend_record effect is a job, queued in the same transaction.
    assert.equal(kit.pg.sql(`select count(*) from private.jobs where kind = 'friend_record' and payload ->> 'workoutId' = '${w.id}';`), '1');
    // Every change is logged under the agent's change set, kept 2 years.
    assert.equal(kit.pg.sql(`select actor_name || ' ' || (keep_until > now() + interval '700 days') from sync.change_sets where seq = ${first.seq} and owner_id = '${USER}';`), 'Claude true');
  });

  test("an agent's write answers with what the database holds, whatever was sent, and nothing is refused for a difference (ADR 0062)", async () => {
    // The database has the last word: here it rounds a weight and a load, as nothing in Swole does today.
    kit.pg.sql(`
      create function app.test_round() returns trigger language plpgsql as $$ begin new.value := round(new.value); return new; end $$;
      create trigger a_test_round before insert or update on app.body_measurements for each row execute function app.test_round();
      create function app.test_round_set() returns trigger language plpgsql as $$ begin new.m_load := round(new.m_load); return new; end $$;
      create trigger a_test_round before insert or update on app.workout_sets for each row execute function app.test_round_set();`);
    try {
      const at = '2026-12-10T08:00:00+05:30';
      const weighed = await ok('log_weight', { massKg: 80.4, at });
      assert.deepEqual([weighed.saved.length, weighed.savedMore], [1, 0]);
      const [saved] = weighed.saved;
      assert.deepEqual([saved.entity, saved.id, saved.version], ['body_measurement', weighed.weighIn.id, weighed.weighIn.version]);
      assert.equal(saved.document.value, 80, 'what is stored, not the 80.4 sent');
      const w = await ok('log_workout', { ...logged('Rounded'), exercises: [bench(60.4, 5)] });
      assert.equal(w.workout.exercises[0].sets[0].values.load, 60);
      assert.ok(!('saved' in w), 'the workout itself is the stored document');
      assert.equal((await push('log_weight', { massKg: 70.4, at: '2026-12-11T08:00:00+05:30' })).status, 'committed', "the app's save is not compared either");
      const gone = await ok('delete_measurement', { readingId: saved.id, version: saved.version });
      assert.deepEqual(gone.saved.find((x: { id: string }) => x.id === saved.id), { entity: 'body_measurement', id: saved.id, version: null, document: null });
      assert.ok(gone.saved.every((x: { id: string; entity: string }) => x.id === saved.id || x.entity === 'workout'), 'and the workouts that took their weight from it');
      const renamed = await ok('rename_template', await ok('create_template', { name: 'Saved', exercises: [bench(60, 5)] }).then((t) => ({ templateId: t.template.id, version: t.template.version, name: 'Saved 2' })));
      assert.deepEqual([renamed.saved[0].entity, renamed.saved[0].document.name], ['template', 'Saved 2']);
    } finally {
      kit.pg.sql('drop trigger a_test_round on app.body_measurements; drop trigger a_test_round on app.workout_sets; drop function app.test_round(); drop function app.test_round_set();');
    }
  });

  test('every write an agent can make promises the stored documents', () => {
    for (const c of AGENT_COMMANDS.filter((x) => !x.annotations.readOnlyHint)) {
      const keys = Object.keys(agentOutputSchema(c).shape);
      assert.ok(c.stored || (keys.includes('saved') && keys.includes('savedMore')), c.name);
    }
  });

  test('stale, forbidden and refused calls write nothing and are kept in the audit log as rejected', async () => {
    const w = (await ok('log_workout', logged('Legs'))).workout;
    const renamed = (await ok('update_workout', { workoutId: w.id, version: w.version, name: 'Leg day' })).workout;
    assert.notEqual(renamed.version, w.version);
    const stale = await call('update_workout', { workoutId: w.id, version: w.version, name: 'Again' });
    assert.ok(!stale.ok && stale.body.error === 'stale' && stale.body.detail.version === renamed.version);
    const forbidden = await call('update_workout', { workoutId: w.id, version: renamed.version, name: 'X' }, agent(['read']));
    assert.ok(!forbidden.ok && forbidden.body.error === 'forbidden');
    const noVersion = await call('update_workout', { workoutId: w.id, name: 'X' });
    assert.ok(!noVersion.ok && noVersion.body.error === 'invalid');
    assert.equal(kit.pg.sql(`select name from app.workouts where id = '${w.id}';`), 'Leg day');
    assert.ok(Number(kit.pg.sql(`select count(*) from sync.change_sets where owner_id = '${USER}' and status = 'rejected' and command = 'update_workout';`)) >= 2);
  });

  test('a value outside the limits (O5) is refused by the database with the column in detail.path', async () => {
    const r = await call('log_workout', { ...logged(), exercises: [bench(60, 1001)] });
    assert.ok(!r.ok && r.body.error === 'invalid', JSON.stringify(r));
  });

  test('one naming rule: a duplicate template name is numbered, with a notice', async () => {
    const a = (await ok('create_template', { name: 'Push', exercises: [bench(60, 5)] })).template;
    const b = await ok('create_template', { name: 'Push', exercises: [] });
    assert.equal(a.name, 'Push');
    assert.equal(b.template.name, 'Push 2');
    assert.ok(b.notices.some((n: { code: string }) => n.code === 'renamed'));
  });

  test('undo puts an agent change back, and refuses once something changed since', async () => {
    const t = (await ok('create_template', { name: 'Arms', exercises: [bench(40, 10)] })).template;
    const changes = (await ok('list_changes', { limit: 5 })).changes;
    const created = changes.find((c: { command: string; documents: { id: string }[] }) => c.command === 'create_template' && c.documents.some((d: { id: string }) => d.id === t.id));
    assert.ok(created);
    await ok('rename_template', { templateId: t.id, version: t.version, name: 'Big arms' });
    const renamed = kit.pg.sql(`select version from app.templates where id = '${t.id}';`);
    const blocked = await call('undo_change', { changeId: created.id });
    assert.ok(!blocked.ok && blocked.body.error === 'conflict', JSON.stringify(blocked));
    const rename = (await ok('list_changes', { limit: 1 })).changes[0];
    await ok('undo_change', { changeId: rename.id });
    assert.equal(kit.pg.sql(`select name from app.templates where id = '${t.id}';`), 'Arms');
    assert.equal(kit.pg.sql(`select undone_by_id is not null from sync.change_sets where id = '${rename.id}';`), 't');
    assert.notEqual(renamed, kit.pg.sql(`select version from app.templates where id = '${t.id}';`));
  });

  test("undo of an agent's create refuses once the app put rows under it (review 1, findings 1 and 11)", async () => {
    // The agent creates a preference; the app adds a unit under it (the root's columns don't change, only its version).
    await ok('set_exercise_preference', { exerciseId: BENCH, version: null, favorite: true });
    const created = (await ok('list_changes', { limit: 1 })).changes[0];
    const units = await push('set_exercise_preference', { exerciseId: BENCH, units: { load: 'lb' } });
    assert.equal(units.status, 'committed', JSON.stringify(units));
    const undo = await call('undo_change', { changeId: created.id });
    assert.ok(!undo.ok && undo.body.error === 'conflict', JSON.stringify(undo));
    assert.equal(kit.pg.sql(`select count(*) from app.exercise_preference_units where owner_id = '${USER}';`), '1');
  });

  test('undo across the retention horizon compares the stored rows (review 1, findings 2 and 11)', async () => {
    const t = (await ok('create_template', { name: 'Core', exercises: [] })).template;
    await ok('rename_template', { templateId: t.id, version: t.version, name: 'Core A' });
    const rename = (await ok('list_changes', { limit: 1 })).changes[0];
    const appRename = await push('rename_template', { templateId: t.id, name: 'Core B' });
    assert.equal(appRename.status, 'committed', JSON.stringify(appRename));
    // Retention drops the app's change set (90 days) while the agent's (2 years) stays.
    kit.pg.sql(`update sync.change_sets set keep_until = now() - interval '1 day' where owner_id = '${USER}' and id = '${lastChange}';`);
    assert.equal(kit.pg.sql(`select sync.purge_expired(100);`), '1');
    assert.equal(kit.pg.sql(`select min_seq from sync.state where owner_id = '${USER}';`), String(appRename.seq));
    const undo = await call('undo_change', { changeId: rename.id });
    assert.ok(!undo.ok && undo.body.error === 'conflict', JSON.stringify(undo));
    assert.equal(kit.pg.sql(`select name from app.templates where id = '${t.id}';`), 'Core B');
  });

  test("an agent can't undo part of a change: one that wrote rows it can't read is not its to undo (review 1, finding 8)", async () => {
    const mixed = randomUUID();
    kit.pg.api({ owner: USER, kind: 'app', id: CLIENT, changeSet: mixed }, `
      insert into app.templates (owner_id, id, name, created_at, updated_at) values ('${USER}', '${u(0x7e1)}', 'Mixed', now(), now());
      ${weighIn(USER, u(0x7e2))}`);
    const undo = await call('undo_change', { changeId: mixed }, agent(['read', 'write:templates']));
    assert.ok(!undo.ok && undo.body.error === 'not_found', JSON.stringify(undo));
    assert.equal(kit.pg.sql(`select count(*) from app.templates where id = '${u(0x7e1)}';`), '1');
    assert.equal(kit.pg.sql(`select count(*) from app.body_measurements where id = '${u(0x7e2)}';`), '1');
  });

  test("an agent's undo of a saved group refuses when a member is one it can't read, and undoes nothing", async () => {
    const group = randomUUID();
    const tpl = await push('create_template', { name: 'Grouped', exercises: [bench(50, 5)] }, { groupId: group });
    assert.equal(tpl.status, 'committed', JSON.stringify(tpl));
    const created = lastChange;
    const weight = await push('log_weight', { massKg: 81, at: '2026-12-19T08:00:00+05:30' }, { groupId: group });
    assert.equal(weight.status, 'committed', JSON.stringify(weight));
    const plain = agent(['read', 'write:templates']);
    const undo = await call('undo_change', { changeId: created }, plain);
    assert.ok(!undo.ok && undo.body.error === 'forbidden', JSON.stringify(undo));
    assert.equal(kit.pg.sql(`select count(*) from app.templates where owner_id = '${USER}' and name = 'Grouped';`), '1');
    assert.equal(kit.pg.sql(`select count(*) from sync.change_sets where group_id = '${group}' and undone_by_id is not null;`), '0');
    // With read:health (and the body scope) the whole save is undone.
    await ok('undo_change', { changeId: created }, agent(['read', 'read:health', 'write:templates', 'write:body']));
    assert.equal(kit.pg.sql(`select count(*) from sync.change_sets where group_id = '${group}' and undone_by_id is not null;`), '2');
  });

  test("the app's mutations: in order, exactly once, and a refused one is recorded and passes", async () => {
    const start = await push('start_workout', { name: 'Morning' });
    assert.equal(start.status, 'committed', JSON.stringify(start));
    const w = commandUuid(lastChange, 1);
    const bad = await push('add_workout_exercise', { workoutId: w, exerciseId: 'cat-nope' });
    assert.equal(bad.status, 'rejected');
    assert.equal(kit.pg.sql(`select status || ' ' || client_mutation_id from sync.change_sets where client_id = '${CLIENT}' and client_mutation_id = ${bad.id};`), `rejected ${bad.id}`);
    assert.equal(kit.pg.sql(`select last_mutation_id from sync.clients where id = '${CLIENT}';`), String(bad.id));
    const discard = await push('discard_workout', { workoutId: w });
    assert.equal(discard.status, 'committed', JSON.stringify(discard));
  });

  test('finishing a workout left running past 24 hours ends it at its last done set (O6), and the result says so', async () => {
    const started = new Date(Date.now() - 30 * 3600_000);
    assert.equal((await push('start_workout', { name: 'Forgot' }, { issuedAt: started.toISOString() })).status, 'committed');
    const w = commandUuid(lastChange, 1);
    const added = await push('add_workout_exercise', { workoutId: w, exerciseId: BENCH }, { issuedAt: new Date(started.getTime() + 60_000).toISOString() });
    assert.equal(added.status, 'committed', JSON.stringify(added));
    const set = kit.pg.sql(`select s.id from app.workout_sets s where s.owner_id = '${USER}' and s.workout_id = '${w}' order by position limit 1;`);
    const doneAt = new Date(started.getTime() + 20 * 60_000).toISOString();
    const done = await push('complete_workout_set', { setId: set, done: true }, { issuedAt: doneAt });
    assert.equal(done.status, 'committed', JSON.stringify(done));
    const fin = await push('finish_workout', { workoutId: w });
    assert.equal(fin.status, 'committed', JSON.stringify(fin));
    assert.ok(fin.notices.some((n) => n.code === 'ended_at_last_set'), JSON.stringify(fin.notices));
    assert.equal(kit.pg.sql(`select ended_at = done from app.workouts w, (select max(done_at) as done from app.workout_sets where workout_id = '${w}') d where w.id = '${w}';`), 't');
  });

  test("an agent never reads another user's data or a private table", async () => {
    const other = await call('list_workouts', { limit: 10 }, agent(AGENT_SCOPES, OTHER));
    assert.ok(other.ok);
    assert.equal((other.output as { workouts: unknown[] }).workouts.length, 0);
    const appWrite = await call('update_profile', { displayName: 'X' }, app);
    assert.ok(!appWrite.ok && appWrite.body.error === 'forbidden');
  });
});
