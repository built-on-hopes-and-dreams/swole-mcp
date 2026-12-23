import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { ARCHIVE_VERSION, checkCounts, copyCounts, isDue } from '../deploy/backup.mjs';
import { rowsOf } from '../deploy/supabase.mjs';

test('a backup is due only while the old app is in place: never on a new project, nor once it is set aside', () => {
  const versions = readdirSync(new URL('../../supabase/migrations', import.meta.url)).filter((f) => f.endsWith('.sql')).map((f) => f.split('_')[0]).sort();
  assert.ok(versions.includes(ARCHIVE_VERSION));
  const old = versions.filter((v) => v < ARCHIVE_VERSION);
  assert.equal(old.length, 12);
  assert.equal(isDue(old, 20), true);
  assert.equal(isDue([], 20), true, 'tables with no history: kept safe before anything runs');
  assert.equal(isDue([], 0), false);
  assert.equal(isDue([...old, ARCHIVE_VERSION], 0), false);
  assert.equal(isDue(versions, 3), false);
});

const DUMP = [
  'SET session_replication_role = replica;',
  'COPY "auth"."users" ("id", "email") FROM stdin;', '1\ta@x', '2\tb@x', '\\.', '',
  'COPY "public"."profiles" ("id") FROM stdin;', '\\.', '',
  'COPY public.sets (id, note) FROM stdin;', '1\tCOPY "a"."b" ("c") FROM stdin;', '\\.', '',
].join('\n');

test('the backup counts as good only with every row the database has, table by table', () => {
  assert.deepEqual([...copyCounts(DUMP)], [['auth.users', 2], ['public.profiles', 0], ['public.sets', 1]]);
  const live = [{ table: 'auth.users', rows: '2' }, { table: 'public.profiles', rows: '0' }, { table: 'public.sets', rows: 1 }];
  checkCounts(copyCounts(DUMP), live);
  assert.throws(() => checkCounts(copyCounts(DUMP), [...live, { table: 'public.missing', rows: '0' }]), /public\.missing/);
  assert.throws(() => checkCounts(copyCounts(DUMP), [{ table: 'auth.users', rows: '3' }]), /auth\.users/);
  assert.throws(() => checkCounts(copyCounts(DUMP), []));
  assert.throws(() => copyCounts(DUMP.split('\n').slice(0, 3).join('\n')), /middle of auth\.users/, 'a dump cut short');
});

test("the CLI's query output is read in both its shapes, and anything else stops the run", () => {
  assert.deepEqual(rowsOf('[{"a":1}]'), [{ a: 1 }]);
  assert.deepEqual(rowsOf('{"boundary":"x","rows":[{"a":1}]}'), [{ a: 1 }]);
  for (const bad of ['{"message":"no"}', '{}', '"x"']) assert.throws(() => rowsOf(bad));
});
