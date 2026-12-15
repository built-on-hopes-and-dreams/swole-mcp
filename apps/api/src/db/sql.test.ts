// Runs the exercise-library migration and the generated catalogue seed on a throwaway Postgres
// and checks RLS, last-write-wins push, the pull cursor and the catalogue delta. Skips without
// Postgres binaries (pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PG_BIN, startPg, type Pg } from './pg-harness.ts';

const root = join(import.meta.dirname, '../../../..');
const migration = readFileSync(join(root, 'supabase/migrations/20261214072621_exercise_library.sql'), 'utf8');
const templatesMigration = readFileSync(join(root, 'supabase/migrations/20261214102919_workout_templates.sql'), 'utf8');
const routinesMigration = readFileSync(join(root, 'supabase/migrations/20261214135720_workout_routines.sql'), 'utf8');
const catalogExtrasMigration = readFileSync(join(root, 'supabase/migrations/20261215012640_catalog_vectors_images.sql'), 'utf8');
const seedDir = join(root, 'supabase/seeds');
const seedFile = readdirSync(seedDir).find((f) => /^exercises-v\d+\.sql$/.test(f))!;
const seed = readFileSync(join(seedDir, seedFile), 'utf8');
const seedVersion = Number(/v(\d+)/.exec(seedFile)![1]);

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const asA = { role: 'authenticated' as const, uid: A };
const asB = { role: 'authenticated' as const, uid: B };
const W1 = '11111111-1111-4111-8111-111111111111';
const X1 = '22222222-2222-4222-8222-222222222222';
const X2 = '33333333-3333-4333-8333-333333333333';

type PushResult = { seq: number; status: 'ok' | 'rejected'; error?: string }[];
type PullRow = { entity: string; id: string; doc: Record<string, unknown>; deleted: boolean; key: string; changed_at: string };

const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'`;
const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
function push(pg: Pg, as: typeof asA, changes: unknown[]): PushResult {
  return pg.json<PushResult>(`select public.sync_push(${q(changes)}::jsonb);`, as);
}
function pull(pg: Pg, as: typeof asA, after: { at: string; key: string } | null = null, max = 200): PullRow[] {
  const args = after ? `${lit(after.at)}::timestamptz, ${lit(after.key)}` : 'null, null';
  return pg.json<PullRow[]>(
    `select coalesce(json_agg(r), '[]') from public.sync_pull(${args}, ${max}) r;`,
    as,
  );
}
/** Move every own row's server stamp back past the settle horizon (triggers off). */
function settle(pg: Pg) {
  pg.sql(`set session_replication_role = replica;
    update public.workouts set changed_at = changed_at - interval '1 minute';
    update public.exercises set changed_at = changed_at - interval '1 minute' where owner_id is not null;
    update public.exercise_prefs set changed_at = changed_at - interval '1 minute';
    update public.workout_templates set changed_at = changed_at - interval '1 minute';
    update public.workout_routines set changed_at = changed_at - interval '1 minute';`);
}
const workout = (id: string, note: string) => ({ id, startedAt: '2026-12-01T10:00:00.000Z', note });
const custom = (id: string, name: string) => ({ id, name, forkedFromId: null });

describe('exercise library SQL', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  before(async () => {
    pg = await startPg();
    pg.sql(`insert into auth.users (id) values ('${A}'), ('${B}');`);
    pg.sql(migration);
    pg.sql(templatesMigration);
    pg.sql(routinesMigration);
    pg.sql(catalogExtrasMigration);
    pg.sql(seed);
  });
  after(() => pg?.stop());

  test('seed loads the catalogue at its version and is safe to re-run', () => {
    const n = Number(pg.sql(`select count(*) from public.exercises where owner_id is null and deleted_at is null;`));
    assert.equal(n, 868);
    const before = pg.sql(`select max(changed_at) from public.exercises;`);
    pg.sql(seed);
    assert.equal(pg.sql(`select max(changed_at) from public.exercises;`), before, 're-run touched rows');
    const cat = pg.json<{ version: number; exercises: unknown[] }>(`select public.catalog_pull(0);`, asA);
    assert.equal(cat.version, seedVersion);
    assert.equal(cat.exercises.length, 868);
    assert.equal(pg.json<{ exercises: unknown[] }>(`select public.catalog_pull(${seedVersion});`, asA).exercises.length, 0);
  });

  test('a later catalogue version sends only what changed, including removals', () => {
    pg.sql(`create table public.catalog_backup as select * from public.exercises where owner_id is null;`);
    const next = seed
      .replaceAll(`, ${seedVersion}, now()`, `, ${seedVersion + 1}, now()`)
      .replaceAll(`rev = ${seedVersion}`, `rev = ${seedVersion + 1}`)
      .replace('"name":"3/4 Sit-Up"', '"name":"Three-Quarter Sit-Up"')
      .replace(/\{"id":"cat-ab-roller".*?\},(?=\{"id":)/, '');
    assert.notEqual(next, seed);
    pg.sql(next);
    const delta = pg.json<{ version: number; exercises: { doc: { id: string; name: string }; deleted: boolean }[] }>(
      `select public.catalog_pull(${seedVersion});`,
      asA,
    );
    assert.equal(delta.version, seedVersion + 1);
    assert.deepEqual(
      delta.exercises.map((e) => [e.doc.id, e.deleted]),
      [['cat-3-4-sit-up', false], ['cat-ab-roller', true]],
    );
    assert.equal(delta.exercises[0]!.doc.name, 'Three-Quarter Sit-Up');
    // Put it back so later tests see the plain seed.
    pg.sql(`update public.exercises e set doc = v.doc, rev = v.rev, deleted_at = null from public.catalog_backup v where e.id = v.id;
      drop table public.catalog_backup;`);
  });

  test('users cannot write the catalogue or read each other', () => {
    assert.equal(pg.sql(`update public.exercises set doc = doc where id = 'cat-3-4-sit-up' returning id;`, asA), '', 'catalogue row updated');
    const r = push(pg, asA, [
      { seq: 1, entity: 'exercise', id: X1, op: 'upsert', doc: custom(X1, 'My curl'), updatedAt: '2026-12-01T10:00:00.000Z' },
      { seq: 2, entity: 'exercise', id: 'cat-3-4-sit-up', op: 'upsert', doc: { id: 'cat-3-4-sit-up' }, updatedAt: '2026-12-01T10:00:00.000Z' },
    ]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'rejected']);
    assert.equal(pg.sql(`select count(*) from public.exercises where owner_id is not null;`, asB), '0');
    assert.equal(pg.sql(`select count(*) from public.exercises where owner_id is not null;`, asA), '1');
    // B cannot take over A's row by reusing its id.
    push(pg, asB, [{ seq: 1, entity: 'exercise', id: X1, op: 'upsert', doc: custom(X1, 'Stolen'), updatedAt: '2026-12-02T10:00:00.000Z' }]);
    assert.equal(pg.sql(`select doc->>'name' || ':' || owner_id from public.exercises where id = '${X1}';`), `My curl:${A}`);
    assert.throws(() => pg.sql(`select public.sync_push('[]');`, { role: 'anon' }));
  });

  test('push: last write wins, deletes keep the document, bad changes fail alone', () => {
    let r = push(pg, asA, [
      { seq: 1, entity: 'workout', id: W1, op: 'upsert', doc: workout(W1, 'second'), updatedAt: '2026-12-01T10:05:00.000Z' },
      { seq: 2, entity: 'workout', id: W1, op: 'upsert', doc: workout(W1, 'first'), updatedAt: '2026-12-01T10:01:00.000Z' },
      { seq: 3, entity: 'workout', id: 'not-a-uuid', op: 'upsert', doc: workout('not-a-uuid', 'x'), updatedAt: '2026-12-01T10:01:00.000Z' },
      { seq: 4, entity: 'exercise_pref', id: 'cat-3-4-sit-up', op: 'upsert', doc: { exerciseId: 'cat-3-4-sit-up', favorite: true }, updatedAt: '2026-12-01T10:00:00.000Z' },
    ]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'ok', 'rejected', 'ok']);
    assert.equal(pg.sql(`select doc->>'note' from public.workouts where id = '${W1}';`, asA), 'second');
    r = push(pg, asA, [
      { seq: 5, entity: 'exercise', id: X1, op: 'delete', doc: null, updatedAt: '2026-12-01T11:00:00.000Z' },
      { seq: 6, entity: 'workout', id: W1, op: 'delete', doc: null, updatedAt: '2026-12-01T09:00:00.000Z' },
      // Made and deleted offline: the server never saw it, the delete brings the last doc.
      { seq: 7, entity: 'exercise', id: X2, op: 'delete', doc: custom(X2, 'Offline press'), updatedAt: '2026-12-01T11:00:00.000Z' },
    ]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'ok', 'ok']);
    // Someone else's id with a doc: must not take it over or delete it again.
    r = push(pg, asB, [{ seq: 8, entity: 'exercise', id: X1, op: 'delete', doc: custom(X1, 'Hijack'), updatedAt: '2026-12-09T11:00:00.000Z' }]);
    assert.equal(pg.sql(`select doc->>'name' || ':' || owner_id || ':' || updated_at::date from public.exercises where id = '${X1}';`), `My curl:${A}:2026-12-01`);
    assert.equal(pg.sql(`select doc->>'name' || ':' || (deleted_at is not null) from public.exercises where id = '${X2}';`, asA), 'Offline press:true');
    assert.equal(pg.sql(`select doc->>'name' || ':' || (deleted_at is not null) from public.exercises where id = '${X1}';`, asA), 'My curl:true');
    assert.equal(pg.sql(`select (deleted_at is null)::text from public.workouts where id = '${W1}';`, asA), 'true', 'stale delete applied');
  });

  test('pull: own rows only, oldest first, after the cursor, nothing inside the settle window', () => {
    assert.equal(pull(pg, asA).length, 0, 'fresh rows must wait for the horizon');
    settle(pg);
    const all = pull(pg, asA);
    assert.deepEqual(all.map((x) => x.entity).sort(), ['exercise', 'exercise', 'exercise_pref', 'workout']);
    for (let i = 1; i < all.length; i++) assert.ok(all[i - 1]!.changed_at <= all[i]!.changed_at, 'not oldest first');
    assert.equal(pull(pg, asB).length, 0);
    const page1 = pull(pg, asA, null, 2);
    assert.equal(page1.length, 2);
    const last = page1.at(-1)!;
    const page2 = pull(pg, asA, { at: last.changed_at, key: last.key }, 2);
    assert.deepEqual([...page1, ...page2].map((x) => x.key), all.map((x) => x.key));
    const exercise = all.find((x) => x.entity === 'exercise' && x.id === X1)!;
    assert.equal(exercise.deleted, true);
    assert.equal(exercise.doc.name, 'My curl');
  });

  test('templates: own only, last write wins, a delete keeps the document, pull returns it', () => {
    const T1 = '44444444-4444-4444-8444-444444444444';
    const tpl = (name: string) => ({ id: T1, name, exercises: [] });
    let r = push(pg, asA, [
      { seq: 1, entity: 'template', id: T1, op: 'upsert', doc: tpl('Push v2'), updatedAt: '2026-12-02T10:05:00.000Z' },
      { seq: 2, entity: 'template', id: T1, op: 'upsert', doc: tpl('Push v1'), updatedAt: '2026-12-02T10:01:00.000Z' },
    ]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'ok']);
    assert.equal(pg.sql(`select doc->>'name' from public.workout_templates where id = '${T1}';`, asA), 'Push v2');
    // Another user's push to the same id lands in their own row, never in A's.
    push(pg, asB, [{ seq: 1, entity: 'template', id: T1, op: 'upsert', doc: tpl('B'), updatedAt: '2026-12-03T10:00:00.000Z' }]);
    assert.equal(pg.sql(`select doc->>'name' from public.workout_templates where id = '${T1}';`, asA), 'Push v2');
    assert.equal(pg.sql(`select count(*) from public.workout_templates;`, asB), '1');
    r = push(pg, asA, [{ seq: 3, entity: 'template', id: T1, op: 'delete', doc: tpl('Push v2'), updatedAt: '2026-12-02T11:00:00.000Z' }]);
    assert.deepEqual(r.map((x) => x.status), ['ok']);
    settle(pg);
    const row = pull(pg, asA).find((x) => x.entity === 'template')!;
    assert.equal(row.id, T1);
    assert.equal(row.deleted, true);
    assert.equal(row.doc.name, 'Push v2');
  });

  test('routines: own only, last write wins, a delete keeps the document, templates still sync', () => {
    const R1 = '55555555-5555-4555-8555-555555555555';
    const routine = (name: string) => ({ id: R1, name });
    let r = push(pg, asA, [
      { seq: 1, entity: 'routine', id: R1, op: 'upsert', doc: routine('PPL v2'), updatedAt: '2026-12-04T10:05:00.000Z' },
      { seq: 2, entity: 'routine', id: R1, op: 'upsert', doc: routine('PPL v1'), updatedAt: '2026-12-04T10:01:00.000Z' },
    ]);
    assert.deepEqual(r.map((x) => x.status), ['ok', 'ok']);
    assert.equal(pg.sql(`select doc->>'name' from public.workout_routines where id = '${R1}';`, asA), 'PPL v2');
    push(pg, asB, [{ seq: 1, entity: 'routine', id: R1, op: 'upsert', doc: routine('B'), updatedAt: '2026-12-05T10:00:00.000Z' }]);
    assert.equal(pg.sql(`select doc->>'name' from public.workout_routines where id = '${R1}';`, asA), 'PPL v2');
    assert.equal(pg.sql(`select count(*) from public.workout_routines;`, asB), '1');
    r = push(pg, asA, [{ seq: 3, entity: 'routine', id: R1, op: 'delete', doc: routine('PPL v2'), updatedAt: '2026-12-04T11:00:00.000Z' }]);
    assert.deepEqual(r.map((x) => x.status), ['ok']);
    settle(pg);
    const rows = pull(pg, asA);
    const row = rows.find((x) => x.entity === 'routine')!;
    assert.equal(row.id, R1);
    assert.equal(row.deleted, true);
    assert.equal(row.doc.name, 'PPL v2');
    assert.ok(rows.some((x) => x.entity === 'template'));
  });
});
