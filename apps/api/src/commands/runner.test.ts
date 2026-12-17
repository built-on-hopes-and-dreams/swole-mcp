// The command runner against every migration on a throwaway Postgres, through the same SQL the
// API calls with the server key: permissions, idempotent retries, version checks, the clock rule,
// running workouts, undo, and a change that lands between a command's read and its commit.
// Skips without Postgres binaries (db/pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import { UNNAMED_AGENT } from '@swole/shared';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGENT_SCOPES, commandByName } from '@swole/shared';
import { MIGRATIONS, TEST_CATALOG, pgCommandStore } from '../db/pg-command-store.js';
import { PG_BIN, startPg, type Pg } from '../db/pg-harness.js';
import { runCommand, sameJson, type Principal } from './runner.js';
import { catalogCache, type CommandStore } from './store.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

const agent = (scopes: Principal['scopes'], userId = A): Principal => ({ userId, clientId: 'claude', clientName: 'Claude', scopes, firstParty: false });
const phone: Principal = { userId: A, clientId: null, clientName: 'Swole app', scopes: AGENT_SCOPES, firstParty: true };
const bench = (load: number, reps: number) => ({ exerciseId: 'cat-bench-press', sets: [{ values: { load, reps } }] });
const at = (iso: string) => () => Date.parse(iso);
/** Writes require an idempotency key; tests that aren't about retries get a fresh one per call. */
const keyed = (name: string, input: unknown) =>
  'idempotencyKey' in commandByName(name)!.input.shape && input && typeof input === 'object' && !('idempotencyKey' in input) ? { ...input, idempotencyKey: randomUUID() } : input;

describe('command runner', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  let store: CommandStore;
  const run = (name: string, who: Principal, input: unknown, clock?: () => number) => runCommand(store, commandByName(name)!, who, keyed(name, input), { clock });
  const count = (table: string, where = `user_id = '${A}'`) => Number(pg.sql(`select count(*) from public.${table} where ${where};`));

  before(async () => {
    pg = await startPg();
    for (const m of MIGRATIONS) pg.sql(m);
    // Signing up makes the profile row (profiles migration trigger).
    pg.sql(`insert into auth.users (id) values ('${A}'), ('${B}');`);
    pg.sql(`update public.profiles set body_mass_kg = 82.5 where id = '${A}';`);
    store = pgCommandStore(pg);
  });
  after(() => pg?.stop());

  test('a write commits the workout and its audit row; a read sees the same version', async () => {
    const r = await run('log_workout', agent(['read', 'write:workouts']), {
      name: 'Push',
      startedAt: '2026-12-10T10:00:00Z',
      endedAt: '2026-12-10T11:00:00Z',
      exercises: [bench(60, 5)],
      idempotencyKey: 'log-push-1',
    }, at('2026-12-14T08:00:00.000Z'));
    assert.ok(r.ok, JSON.stringify(r));
    const w = (r.output as any).workout;
    assert.equal(w.version, '2026-12-14T08:00:00.000Z');
    assert.equal(w.bodyMassKg, 82.5);
    const g = await run('get_workout', agent(['read']), { workoutId: w.id });
    assert.ok(g.ok);
    assert.equal((g.output as any).workout.version, w.version);
    const changes = await run('list_changes', agent(['read']), {});
    assert.ok(changes.ok);
    assert.equal((changes.output as any).changes[0].command, 'log_workout');
    assert.equal(count('agent_changes'), 1);
  });

  test('a retry with the same key returns the first answer and writes nothing; another call with it conflicts', async () => {
    const input = { name: 'Pull', startedAt: '2026-12-11T10:00:00Z', endedAt: '2026-12-11T11:00:00Z', exercises: [bench(40, 8)], idempotencyKey: 'log-pull-1' };
    const first = await run('log_workout', agent(['write:workouts']), input, at('2026-12-14T08:01:00.000Z'));
    const again = await run('log_workout', agent(['write:workouts']), input, at('2026-12-14T08:02:00.000Z'));
    assert.ok(first.ok && again.ok);
    assert.equal(again.replayed, true);
    assert.ok(sameJson(first.output, again.output));
    assert.equal(count('workouts', `user_id = '${A}' and doc->>'name' = 'Pull'`), 1);
    const other = await run('log_workout', agent(['write:workouts']), { ...input, name: 'Other' }, at('2026-12-14T08:03:00.000Z'));
    assert.ok(!other.ok);
    assert.equal(other.status, 409);
    assert.equal(other.body.error, 'conflict');
  });

  test('an agent needs the permission; the app has them all; bad input says where', async () => {
    const input = { name: 'Legs', startedAt: '2026-12-12T10:00:00Z', endedAt: '2026-12-12T11:00:00Z', exercises: [bench(60, 5)] };
    const denied = await run('log_workout', agent(['read', 'write:templates']), input);
    assert.ok(!denied.ok);
    assert.equal(denied.status, 403);
    assert.deepEqual(denied.body.detail.needs, ['write:workouts']);
    const mine = await run('log_workout', phone, input, at('2026-12-14T08:04:00.000Z'));
    assert.ok(mine.ok, JSON.stringify(mine));
    const bad = await run('log_workout', agent(['write:workouts']), { ...input, exercises: [{ exerciseId: 'cat-bench-press', sets: [{ values: { load: 'heavy' } }] }] });
    assert.ok(!bad.ok);
    assert.equal(bad.status, 400);
    assert.deepEqual((bad.body.detail.path as unknown[]).slice(0, 2), ['exercises', 0]);
    const extra = await run('get_workout', agent(['read']), { workoutId: (mine.output as any).workout.id, sneaky: true });
    assert.ok(!extra.ok);
    assert.equal(extra.status, 400);
  });

  test('another user never sees or changes these documents', async () => {
    const list = await run('list_workouts', agent(['read'], B), {});
    assert.ok(list.ok);
    assert.equal((list.output as any).workouts.length, 0);
    const [w] = await store.workouts(A, { limit: 1 });
    const upd = await run('update_workout', agent(['write:workouts'], B), { workoutId: w!.id, version: w!.version, note: 'mine now' });
    assert.ok(!upd.ok);
    assert.equal(upd.status, 404);
  });

  test('an old version is refused as stale and nothing changes', async () => {
    const [w] = await store.workouts(A, { limit: 1 });
    const ok = await run('update_workout', agent(['write:workouts']), { workoutId: w!.id, version: w!.version, note: 'first' }, at('2026-12-14T08:10:00.000Z'));
    assert.ok(ok.ok, JSON.stringify(ok));
    const stale = await run('update_workout', agent(['write:workouts']), { workoutId: w!.id, version: w!.version, note: 'second' }, at('2026-12-14T08:11:00.000Z'));
    assert.ok(!stale.ok);
    assert.equal(stale.body.error, 'stale');
    assert.equal(stale.body.detail.version, '2026-12-14T08:10:00.000Z');
    assert.equal(pg.sql(`select doc->>'note' from public.workouts where id = '${w!.id}';`), 'first');
  });

  test('when the server clock is behind a stored version, the write is stamped just after it', async () => {
    const [w] = await store.workouts(A, { limit: 1 });
    // The phone pushed a change stamped in the future (its clock runs ahead).
    const ahead = '2026-12-20T00:00:00.000Z';
    pg.sql(`update public.workouts set doc = doc || jsonb_build_object('updatedAt', '${ahead}'), updated_at = '${ahead}' where id = '${w!.id}';`);
    const r = await run('update_workout', agent(['write:workouts']), { workoutId: w!.id, version: ahead, note: 'later' }, at('2026-12-14T08:20:00.000Z'));
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((r.output as any).workout.version, '2026-12-20T00:00:00.001Z');
    assert.equal(pg.sql(`select doc->>'updatedAt' from public.workouts where id = '${w!.id}';`), '2026-12-20T00:00:00.001Z');
  });

  test('a document that moves further ahead between runs is stamped after its newest version, or refused as stale', async () => {
    const [w] = await store.workouts(A, { limit: 1, finishedOnly: true });
    // Each read sees the phone push a change one more day ahead of the server clock.
    const moving = (times: number): CommandStore => {
      let left = times;
      return {
        ...store,
        async load(user, entities, ids, withDeleted) {
          if (left-- > 0) {
            const ahead = new Date(Date.parse('2027-01-01T00:00:00.000Z') + (times - left) * 86_400_000).toISOString();
            pg.sql(`update public.workouts set doc = doc || jsonb_build_object('updatedAt', '${ahead}'), updated_at = '${ahead}' where id = '${w!.id}';`);
          }
          return store.load(user, entities, ids, withDeleted);
        },
      };
    };
    const call = (s: CommandStore, version: string) =>
      runCommand(s, commandByName('update_workout')!, agent(['write:workouts']), keyed('update_workout', { workoutId: w!.id, version, note: 'moving' }), {
        clock: at('2026-12-14T08:30:00.000Z'),
      });
    // Moves before the first run's read (ahead of the clock, so it runs again) and again
    // between runs: the second run reads a version newer than the one sent.
    const r = await call(moving(2), '2027-01-02T00:00:00.000Z');
    assert.equal(r.ok, false, 'a change between runs is never written over');
    assert.equal(r.body.error, 'stale');
    const now = pg.sql(`select doc->>'updatedAt' from public.workouts where id = '${w!.id}';`);
    const ok = await call(moving(0), now);
    assert.ok(ok.ok, JSON.stringify(ok));
    assert.equal((ok.output as any).workout.version, new Date(Date.parse(now) + 1).toISOString());
    // Keeps moving on every read: refused, nothing written, never stamped behind it.
    const before = count('agent_changes');
    const r2 = await call(moving(10), (ok.output as any).workout.version);
    assert.equal(r2.ok, false);
    assert.equal(r2.body.error, 'stale');
    assert.equal(count('agent_changes'), before);
  });

  test('a workout running on the phone is left alone', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    const t = '2026-12-14T09:00:00.000Z';
    const doc = { id, name: 'Live', note: '', templateId: null, templateUpdatedAt: null, scheduled: null, startedAt: t, endedAt: null, bodyMassKg: null, exercises: [], records: [], updatedAt: t };
    pg.sql(`insert into public.workouts (user_id, id, doc, started_at, updated_at) values ('${A}', '${id}', ${q(doc)}, '${t}', '${t}');`);
    for (const [name, input] of [
      ['update_workout', { workoutId: id, version: t, note: 'x' }],
      ['delete_workout', { workoutId: id, version: t }],
    ] as const) {
      const r = await run(name, agent(['write:workouts']), input, at('2026-12-14T09:30:00.000Z'));
      assert.ok(!r.ok, name);
      assert.equal(r.body.error, 'in_progress', name);
    }
    assert.equal(pg.sql(`select doc->>'note' from public.workouts where id = '${id}';`), '');
  });

  test('a change that lands between the read and the commit fails the whole command as stale', async () => {
    const [w] = await store.workouts(A, { limit: 1, finishedOnly: true });
    const racing: CommandStore = {
      ...store,
      async commit(p) {
        pg.sql(`update public.workouts set doc = doc || '{"note":"phone"}', updated_at = updated_at + interval '1 ms' where id = '${w!.id}';`);
        return store.commit(p);
      },
    };
    const before = count('agent_changes');
    const r = await runCommand(racing, commandByName('update_workout')!, agent(['write:workouts']), keyed('update_workout', { workoutId: w!.id, version: w!.version, note: 'agent' }));
    assert.ok(!r.ok);
    assert.equal(r.body.error, 'stale');
    assert.equal(pg.sql(`select doc->>'note' from public.workouts where id = '${w!.id}';`), 'phone');
    assert.equal(count('agent_changes'), before);
  });

  test('undo puts the documents back once, and only when nothing changed since', async () => {
    const t = await run('create_template', agent(['write:templates']), { name: 'Arms', exercises: [bench(30, 10)] }, at('2026-12-14T10:00:00.000Z'));
    assert.ok(t.ok, JSON.stringify(t));
    const tpl = (t.output as any).template;
    const rename = await run('update_template', agent(['write:templates']), { templateId: tpl.id, version: tpl.version, name: 'Big arms' }, at('2026-12-14T10:01:00.000Z'));
    assert.ok(rename.ok, JSON.stringify(rename));
    const [change] = await store.changes(A, { limit: 1 });
    assert.equal(change!.command, 'update_template');
    // Undo needs write access to what it puts back.
    const denied = await run('undo_change', agent(['write:workouts']), { changeId: change!.id }, at('2026-12-14T10:02:00.000Z'));
    assert.ok(!denied.ok);
    assert.equal(denied.status, 403);
    const undo = await run('undo_change', agent(['write:templates']), { changeId: change!.id }, at('2026-12-14T10:03:00.000Z'));
    assert.ok(undo.ok, JSON.stringify(undo));
    assert.equal(pg.sql(`select doc->>'name' from public.workout_templates where id = '${tpl.id}';`), 'Arms');
    assert.ok(pg.sql(`select undone_at from public.agent_changes where id = '${change!.id}';`).length > 0);
    const twice = await run('undo_change', agent(['write:templates']), { changeId: change!.id }, at('2026-12-14T10:04:00.000Z'));
    assert.ok(!twice.ok);
    assert.equal(twice.body.error, 'conflict');
  });

  test('a key is the caller’s own: another agent with the same key makes its own change', async () => {
    const make = (who: Principal, name: string) =>
      run('create_template', who, { name, exercises: [bench(20, 10)], idempotencyKey: 'shared-key' }, at('2026-12-14T11:00:00.000Z'));
    const a = await make(agent(['write:templates']), 'Mine');
    const b = await make({ ...agent(['write:templates']), clientId: 'other-agent', clientName: 'Other' }, 'Theirs');
    const again = await make(agent(['write:templates']), 'Mine');
    assert.ok(a.ok && b.ok && again.ok);
    assert.equal(b.replayed, false);
    assert.equal(again.replayed, true);
    assert.notEqual((a.output as any).template.id, (b.output as any).template.id);
    assert.deepEqual(again.output, a.output);
  });

  test('the answer is checked against what the database says it stored', async () => {
    const lying: CommandStore = {
      ...store,
      async commit(p) {
        const r = await store.commit(p);
        return { ...r, stored: r.stored?.map((x) => ({ ...x, doc: { ...(x.doc as object), name: 'Something else' } })) };
      },
    };
    const r = await runCommand(lying, commandByName('create_template')!, agent(['write:templates']), keyed('create_template', { name: 'Checked', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:10:00.000Z') });
    assert.ok(!r.ok);
    assert.equal(r.body.error, 'integrity');
    assert.equal(r.body.detail.kept, true);
  });

  test("an agent's write names itself on every version it writes; the app's writes name nobody", async () => {
    const r = await runCommand(store, commandByName('create_template')!, agent(['write:templates']), keyed('create_template', { name: 'Named', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:20:00.000Z') });
    assert.ok(r.ok, JSON.stringify(r));
    const id = (r.output as any).template.id;
    assert.equal(pg.sql(`select sync_by from public.workout_templates where id = '${id}';`), 'Claude', 'the name the change log keeps');
    assert.equal(pg.sql(`select client_name from public.agent_changes where (changes -> 0 ->> 'id') = '${id}';`), 'Claude');
    const mine = await runCommand(store, commandByName('create_template')!, phone, keyed('create_template', { name: 'Mine', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:21:00.000Z') });
    assert.ok(mine.ok, JSON.stringify(mine));
    assert.equal(pg.sql(`select coalesce(sync_by, 'none') from public.workout_templates where id = '${(mine.output as any).template.id}';`), 'none');
  });

  test("an agent's write tells the user's apps it is editing before it commits, and only agents do", async () => {
    const order: string[] = [];
    const watching: CommandStore = {
      ...store,
      async signal(user, event, payload) {
        order.push(`signal:${event}`);
        assert.equal(user, A);
        assert.deepEqual(Object.keys(payload as object).sort(), ['by', 'docs']);
        assert.equal((payload as any).by, 'Claude');
        assert.equal((payload as any).docs[0].entity, 'template');
        assert.equal((payload as any).docs[0].base, null, 'a new document has no version yet');
      },
      async commit(p) {
        order.push('commit');
        return store.commit(p);
      },
    };
    const r = await runCommand(watching, commandByName('create_template')!, agent(['write:templates']), keyed('create_template', { name: 'Watched', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:30:00.000Z') });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(order, ['signal:editing', 'commit']);
    order.length = 0;
    const mine = await runCommand(watching, commandByName('create_template')!, phone, keyed('create_template', { name: 'Quiet', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:31:00.000Z') });
    assert.ok(mine.ok);
    assert.deepEqual(order, ['commit'], 'the app knows what it is doing');
  });

  test('an agent named "Unnamed agent" carries that name on its versions, its change log and its editing hint; a nameless call is refused', async () => {
    const said: unknown[] = [];
    const watching: CommandStore = { ...store, signal: async (_u, _e, payload) => void said.push(payload) };
    const nameless: Principal = { ...agent(['write:templates']), clientId: 'anon-client', clientName: UNNAMED_AGENT };
    const r = await runCommand(watching, commandByName('create_template')!, nameless, keyed('create_template', { name: 'Nameless', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:35:00.000Z') });
    assert.ok(r.ok, JSON.stringify(r));
    const id = (r.output as any).template.id;
    assert.equal(pg.sql(`select sync_by from public.workout_templates where id = '${id}';`), UNNAMED_AGENT);
    assert.equal(pg.sql(`select client_name from public.agent_changes where client_id = 'anon-client' limit 1;`), UNNAMED_AGENT);
    assert.equal((said[0] as any).by, UNNAMED_AGENT);
    const empty: Principal = { ...nameless, clientName: '' };
    const refused = await runCommand(store, commandByName('create_template')!, empty, keyed('create_template', { name: 'No name', exercises: [bench(20, 10)] }), { clock: at('2026-12-14T11:36:00.000Z') });
    assert.equal(refused.ok, false, 'the database refuses an agent call with no name');
  });

  test('a failing or hanging editing hint never fails or holds up the write', async () => {
    const reported: unknown[] = [];
    const failing: CommandStore = { ...store, signal: () => Promise.reject(new Error('realtime down')) };
    const throwing: CommandStore = {
      ...store,
      signal: () => {
        throw new Error('no client');
      },
    };
    const hanging: CommandStore = { ...store, signal: () => new Promise<void>(() => {}) };
    for (const [i, s] of [failing, throwing, hanging].entries()) {
      const r = await runCommand(s, commandByName('create_template')!, agent(['write:templates']), keyed('create_template', { name: `Hint ${i}`, exercises: [bench(20, 10)] }), {
        clock: at(`2026-12-14T11:4${i}:00.000Z`),
        report: (e) => reported.push(e),
      });
      assert.ok(r.ok, JSON.stringify(r));
    }
    await new Promise((r) => setImmediate(r));
    assert.equal(reported.length, 2, 'the failures are logged');
  });

  test('an unexpected failure is logged and answered as internal, without its message', async () => {
    const reported: unknown[] = [];
    const broken: CommandStore = {
      ...store,
      async load() {
        throw new Error('connection to db.internal:5432 refused');
      },
    };
    const r = await runCommand(broken, commandByName('list_templates')!, agent(['read']), {}, { report: (e) => reported.push(e) });
    assert.ok(!r.ok);
    assert.equal(r.status, 500);
    assert.equal(r.body.error, 'internal');
    assert.ok(!JSON.stringify(r.body).includes('5432'));
    assert.equal(reported.length, 1);
  });
});

test('the catalogue cache keeps valid rows, applies deletes and asks only for what changed', async () => {
  const calls: number[] = [];
  const bench = TEST_CATALOG[0]!;
  const pulls = [
    { version: 3, exercises: [{ doc: bench, deleted: false }, { doc: { id: 'broken' }, deleted: false }] },
    { version: 4, exercises: [{ doc: bench, deleted: true }] },
  ];
  let now = 0;
  const realNow = Date.now;
  Date.now = () => now;
  try {
    const get = catalogCache(async (since) => {
      calls.push(since);
      return pulls[calls.length - 1]!;
    }, 1000);
    now = 5000;
    assert.deepEqual((await get()).map((e) => e.id), ['cat-bench-press']);
    now = 5500;
    await get();
    assert.deepEqual(calls, [0]);
    now = 7000;
    assert.deepEqual(await get(), []);
    assert.deepEqual(calls, [0, 3]);
  } finally {
    Date.now = realNow;
  }
});
