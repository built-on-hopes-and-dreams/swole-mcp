// The old app's tables are set aside, not dropped (20261219000000_archive_old_app.sql): with people in
// them, every row must still be there after the move, out of everyone's reach, and still go when its
// owner's account is deleted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { PG_BIN, schemaFiles, startPg, type Pg } from './pg-harness.js';

const ARCHIVE = '20261219000000';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';

describe('the old app set aside', { skip: PG_BIN ? false : 'no Postgres binaries' }, () => {
  let pg: Pg;
  let was: Record<string, number>;
  const counts = (schema: string) =>
    Object.fromEntries(
      pg.sql(`select c.relname from pg_class c where c.relnamespace = '${schema}'::regnamespace and c.relkind = 'r' order by 1;`).split('\n').filter(Boolean)
        .map((t) => [t, Number(pg.sql(`select count(*) from ${schema}.${t};`))]),
    );

  before(async () => {
    pg = await startPg({ schema: false });
    const files = schemaFiles().filter((f) => f.includes('/migrations/'));
    const old = files.filter((f) => basename(f) < ARCHIVE);
    assert.equal(old.length, 12);
    for (const f of old) pg.sql(readFileSync(f, 'utf8'));
    // The sign-up trigger makes each profile; the rest as the old API wrote it.
    pg.sql(`insert into auth.users (id, email) values ('${A}', 'a@x.y'), ('${B}', 'b@x.y');
      insert into public.workouts (user_id, id, doc, started_at, updated_at) select u, gen_random_uuid(), '{"name":"Push"}', now(), now() from unnest(array['${A}', '${A}', '${B}']::uuid[]) u;
      insert into public.workout_templates (user_id, id, doc, updated_at) values ('${A}', gen_random_uuid(), '{}', now());`);
    was = counts('public');
    for (const f of schemaFiles().filter((f) => !old.includes(f))) pg.sql(readFileSync(f, 'utf8'));
  });
  after(() => pg?.stop());

  test('every table and row is kept, nothing is left in public, and each account has its app account', () => {
    assert.equal(Object.keys(was).length, 20);
    assert.deepEqual([was.profiles, was.workouts, was.workout_templates], [2, 3, 1]);
    assert.deepEqual(counts('old_app'), was);
    assert.equal(pg.sql(`select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e');`), '0');
    assert.equal(pg.sql(`select count(*) from app.accounts where id in ('${A}', '${B}');`), '2');
  });

  test('nobody but the owner can use it, and none of its triggers runs', () => {
    for (const role of ['anon', 'authenticated', 'service_role', 'swole_api']) {
      assert.equal(pg.sql(`select has_schema_privilege('${role}', 'old_app', 'usage');`), 'f', role);
      assert.equal(pg.sql(`select count(*) from pg_class c where c.relnamespace = 'old_app'::regnamespace and c.relkind = 'r' and has_table_privilege('${role}', c.oid, 'select, insert, update, delete');`), '0', role);
      assert.equal(pg.sql(`select count(*) from pg_proc p where p.pronamespace = 'old_app'::regnamespace and has_function_privilege('${role}', p.oid, 'execute');`), '0', role);
    }
    assert.equal(pg.sql(`select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'old_app'::regnamespace and not t.tgisinternal and t.tgenabled <> 'D';`), '0');
    assert.equal(pg.sql(`select count(*) from pg_publication_tables where schemaname = 'old_app';`), '0');
    assert.equal(pg.sql(`select tgfoid::regproc::text from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;`), 'app.handle_new_user', 'one sign-up trigger, the new one');
  });

  test("deleting an account, as the API does it, takes its old rows along and leaves everyone else's", () => {
    pg.sql(`begin; set local role swole_api; select sync.begin('${A}', 'app', '00000000-0000-4000-8000-0000000000c1', 'app', null, null, null); select app.delete_account(); commit;`);
    pg.sql(`delete from auth.users where id = '${A}';`);
    const now = counts('old_app');
    assert.deepEqual([now.profiles, now.workouts, now.workout_templates], [1, 1, 0]);
  });
});
