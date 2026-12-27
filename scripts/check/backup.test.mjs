import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { ARCHIVE_VERSION, REWRITES, checkCounts, copyCounts, dueBackup } from '../deploy/backup.mjs';
import { rowsOf } from '../deploy/supabase.mjs';

test('a backup is due before a migration that moves or drops what people entered, and only then', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const versions = files.map((f) => f.split('_')[0]);
  const old = versions.filter((v) => v < ARCHIVE_VERSION);
  assert.equal(old.length, 12);
  assert.equal(dueBackup(old, 20), 'before-relational');
  assert.equal(dueBackup([], 20), 'before-relational', 'tables with no history: kept safe before anything runs');
  assert.equal(dueBackup([], 0), null);
  for (const r of REWRITES) assert.ok(versions.includes(r.version), r.version);
  assert.equal(dueBackup(versions.filter((v) => v < '20261225100000'), 90), 'before-body-measurements');
  assert.equal(dueBackup(versions.filter((v) => v < '20261227130000'), 90), 'before-workout-media');
  assert.equal(dueBackup(versions, 90), null);
  // Any migration of today's app that drops a table or a column needs its backup.
  const drops = files.filter((f) => f.split('_')[0] > ARCHIVE_VERSION && /^\s*(drop table app\.|alter table app\.\S+ drop column)/m.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(drops.map((f) => f.split('_')[0]).filter((v) => !REWRITES.some((r) => r.version === v)), []);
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
