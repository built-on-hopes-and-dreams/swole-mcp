// Instant sync SQL (supabase/migrations/20261217083700_instant_sync.sql, ADR 0030) on a throwaway
// Postgres: per-user change numbers in commit order, a pull with no settle horizon, one live
// signal per transaction, a signal that can't fail a write, and who may hear a topic.
// Skips without Postgres binaries (pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PG_BIN, startPg, type As, type Pg } from './pg-harness.ts';
import { MIGRATIONS } from './pg-command-store.ts';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';
const tid = (n: number) => `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`;
const server: As = { role: 'service_role' };
const as = (uid: string, claims?: Record<string, unknown>): As => ({ role: 'authenticated', uid, claims });
const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
const q = (v: unknown) => lit(JSON.stringify(v));
const tpl = (id: string, name: string) => ({ id, name, exercises: [] });
const upsert = (n: number, id: string, name: string, at = '2026-12-17T10:00:00.000Z') =>
  ({ seq: n, entity: 'template', id, op: 'upsert', doc: tpl(id, name), updatedAt: at });

type Row = { entity: string; id: string; seq: number; key: string };
type Signal = { topic: string; event: string; payload: { seq: number }; private: boolean };

describe('instant sync SQL', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const push = (uid: string, changes: unknown[]) =>
    pg.json<{ status: string }[]>(`select public.sync_push(${q(changes)}::jsonb);`, as(uid));
  const pull = (uid: string, after: { seq: number; key: string } | null = null, max = 100) =>
    pg.json<Row[]>(
      `select coalesce(json_agg(r), '[]') from public.sync_pull(${after ? `${after.seq}, ${lit(after.key)}` : 'null, null'}, ${max}) r;`,
      as(uid),
    );
  const signals = (uid: string) =>
    pg.json<Signal[]>(`select coalesce(json_agg(m order by m.id), '[]') from realtime.messages m where topic = 'user:${uid}';`);
  const seqOf = (id: string) => Number(pg.sql(`select sync_seq from public.workout_templates where id = '${id}';`));

  before(async () => {
    pg = await startPg();
    for (const m of MIGRATIONS) pg.sql(m);
    pg.sql(`insert into auth.users (id) values ('${A}'), ('${B}');`);
  });
  after(async () => {
    await pg?.stop();
  });

  test('a push is pullable at once, in change order, and pages by (seq, key)', () => {
    assert.deepEqual(push(A, [upsert(1, tid(1), 'One'), upsert(2, tid(2), 'Two')]).map((r) => r.status), ['ok', 'ok']);
    assert.deepEqual(push(A, [upsert(3, tid(3), 'Three')]).map((r) => r.status), ['ok']);
    const all = pull(A);
    assert.deepEqual(all.map((r) => r.id), [tid(1), tid(2), tid(3)], 'no settle horizon, oldest change first');
    assert.equal(all[0]!.seq, all[1]!.seq, 'one transaction, one number');
    assert.ok(all[2]!.seq > all[1]!.seq);
    const page1 = pull(A, null, 2);
    const page2 = pull(A, { seq: page1.at(-1)!.seq, key: page1.at(-1)!.key }, 2);
    assert.deepEqual([...page1, ...page2].map((r) => r.key), all.map((r) => r.key));
    assert.equal(pull(A, { seq: all.at(-1)!.seq, key: all.at(-1)!.key }).length, 0);
    assert.equal(pull(B).length, 0, 'own rows only');
  });

  test('one private signal per transaction per user, carrying its change number', () => {
    const before = signals(A).length;
    push(A, [upsert(1, tid(4), 'Four'), upsert(2, tid(5), 'Five')]);
    const sent = signals(A).slice(before);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0]!.event, sent[0]!.private, sent[0]!.payload.seq], ['sync', true, seqOf(tid(4))]);
    assert.equal(signals(B).length, 0, 'nobody else hears it');
  });

  test('a rejected change in the batch leaves one number and one signal for the rest', () => {
    const before = signals(A).length;
    const r = push(A, [upsert(1, tid(6), 'Six'), { seq: 2, entity: 'template', id: tid(7), op: 'upsert', doc: { id: 'not-it', name: 'x', exercises: [] }, updatedAt: '2026-12-17T10:00:00.000Z' }, upsert(3, tid(8), 'Eight')]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'rejected', 'ok']);
    assert.equal(seqOf(tid(6)), seqOf(tid(8)));
    const sent = signals(A).slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.payload.seq, seqOf(tid(6)));
  });

  test("an agent's write through the server signals the owner too", () => {
    const before = signals(A).length;
    pg.sql(`insert into public.workout_templates (user_id, id, doc, updated_at) values ('${A}', '${tid(9)}', ${q(tpl(tid(9), 'Agent'))}::jsonb, now());`, server);
    assert.equal(signals(A).length, before + 1);
    assert.ok(pull(A).some((r) => r.id === tid(9)));
  });

  test("the pull says which agent wrote a version, and nobody for the user's own push", () => {
    pg.sql(
      `begin; select set_config('swole.sync_by', 'Claude', true);
       insert into public.workout_templates (user_id, id, doc, updated_at) values ('${A}', '${tid(41)}', ${q(tpl(tid(41), 'By agent'))}::jsonb, now()); commit;`,
      server,
    );
    push(A, [upsert(1, tid(42), 'By me')]);
    const rows = pull(A) as (Row & { by: string | null })[];
    assert.equal(rows.find((r) => r.id === tid(41))!.by, 'Claude');
    assert.equal(rows.find((r) => r.id === tid(42))!.by, null);
  });

  test('a failing signal never fails the write', () => {
    pg.sql(`create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
      language plpgsql as $$ begin raise exception 'realtime down'; end; $$;`);
    try {
      assert.deepEqual(push(A, [upsert(1, tid(10), 'Ten')]).map((r) => r.status), ['ok']);
      assert.ok(pull(A).some((r) => r.id === tid(10)));
    } finally {
      pg.sql(`create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
        language sql as $$ insert into realtime.messages (topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private) $$;`);
    }
  });

  test('numbers follow commit order: a second writer waits for the first', async () => {
    const first = pg.sqlAsync(
      `begin;\ninsert into public.workout_templates (user_id, id, doc, updated_at) values ('${A}', '${tid(11)}', ${q(tpl(tid(11), 'Slow'))}::jsonb, now());\nselect pg_sleep(1) \\g /dev/null\ncommit;`,
      server,
    );
    await new Promise((r) => setTimeout(r, 300));
    const second = pg.sqlAsync(
      `insert into public.workout_templates (user_id, id, doc, updated_at) values ('${A}', '${tid(12)}', ${q(tpl(tid(12), 'Fast'))}::jsonb, now());`,
      server,
    );
    await Promise.all([first, second]);
    assert.ok(seqOf(tid(12)) > seqOf(tid(11)), 'the later commit has the higher number');
  });

  test('only the user’s own app may hear their topic', () => {
    const count = (who: As, topic: string) =>
      Number(pg.sql(`select set_config('realtime.topic', '${topic}', false) \\g /dev/null\nselect count(*) from realtime.messages;`, who));
    assert.ok(count(as(A), `user:${A}`) > 0);
    assert.equal(count(as(B), `user:${A}`), 0, "someone else's topic");
    assert.equal(count(as(A, { client_id: 'c-1' }), `user:${A}`), 0, "an agent's token");
  });

  test('stamping is not callable by users', () => {
    assert.throws(() => pg.sql(`select public.sync_next_seq('${B}');`, as(B)), /permission denied/);
    assert.throws(() => pg.sql(`select public.live_signal('${B}', 'sync', '{}');`, as(B)), /permission denied/);
    assert.throws(() => pg.sql(`select public.sync_lock('${A}');`, as(B)), /not your sync state/);
  });

  test('a push waits for the counter lock before it touches any row (lock order: no deadlock with agents)', async () => {
    const held = pg.sqlAsync(`begin; select public.sync_lock('${A}'); select pg_sleep(0.8); commit;`, server);
    await new Promise((r) => setTimeout(r, 200));
    const t0 = Date.now();
    push(A, [upsert(1, tid(20), 'Waits')]);
    await held;
    assert.ok(Date.now() - t0 >= 400, 'the push waited for the held counter');
  });
});
