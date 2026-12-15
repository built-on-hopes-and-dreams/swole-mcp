// replacements.json is checked against the catalogue, and the seed writes a retired row's
// replacedBy into its doc so phones pull it. The SQL part runs on a throwaway Postgres; it skips
// without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { exerciseSchema, type Exercise } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { checkReplacements, seedSql } from './build.ts';

const root = join(import.meta.dirname, '..', '..');
const migrations = ['20261214072621_exercise_library.sql', '20261215012640_catalog_vectors_images.sql'].map((f) =>
  readFileSync(join(root, 'supabase/migrations', f), 'utf8'),
);
const A = '00000000-0000-4000-8000-00000000000a';
const asA = { role: 'authenticated' as const, uid: A };
const ex = (id: string, over: Partial<Exercise> = {}) => exerciseSchema.parse({ id, name: id, metrics: ['reps'], ...over });

describe('replacements.json', () => {
  const current = new Set(['cat-new-row']);
  const retired = new Set(['cat-old-row']);
  test('maps a retired exercise to a current one', () => {
    assert.deepEqual(checkReplacements({ 'cat-old-row': 'cat-new-row' }, current, retired), { 'cat-old-row': 'cat-new-row' });
  });
  test('refuses a current exercise, an unknown one, or a target that is not in the catalogue', () => {
    assert.throws(() => checkReplacements({ 'cat-new-row': 'cat-new-row' }, current, retired), /still in the catalogue/);
    assert.throws(() => checkReplacements({ 'cat-never': 'cat-new-row' }, current, retired), /never in the catalogue/);
    assert.throws(() => checkReplacements({ 'cat-old-row': 'cat-old-row' }, current, retired), /not in the catalogue/);
    assert.throws(() => checkReplacements(['cat-old-row'], current, retired), /must be an object/);
  });
});

describe('seed with retired rows', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  before(async () => {
    pg = await startPg();
    pg.sql(`insert into auth.users (id) values ('${A}');`);
    for (const m of migrations) pg.sql(m);
    pg.sql(seedSql(1, [ex('cat-old-row'), ex('cat-keep'), ex('cat-plain-gone')], []));
  });
  after(() => pg?.stop());

  test('a retired row carries its replacement, a re-run changes nothing, and the pull sends it', () => {
    const v2 = seedSql(2, [ex('cat-keep'), ex('cat-new-row')], [ex('cat-old-row', { replacedBy: 'cat-new-row' }), ex('cat-plain-gone')]);
    pg.sql(v2);
    const stamp = pg.sql(`select max(changed_at) from public.exercises;`);
    pg.sql(v2);
    assert.equal(pg.sql(`select max(changed_at) from public.exercises;`), stamp, 're-run touched rows');
    const delta = pg.json<{ exercises: { doc: Exercise; deleted: boolean }[] }>(`select public.catalog_pull(1);`, asA);
    assert.deepEqual(
      delta.exercises.map((e) => [e.doc.id, e.deleted, e.doc.replacedBy ?? null]),
      [
        ['cat-new-row', false, null],
        ['cat-old-row', true, 'cat-new-row'],
        ['cat-plain-gone', true, null],
      ],
    );
    // A later version that drops the replacement takes it out of the doc again.
    pg.sql(seedSql(3, [ex('cat-keep'), ex('cat-new-row')], [ex('cat-old-row'), ex('cat-plain-gone')]));
    const v3 = pg.json<{ exercises: { doc: Exercise }[] }>(`select public.catalog_pull(2);`, asA);
    assert.deepEqual(v3.exercises.map((e) => [e.doc.id, e.doc.replacedBy ?? null]), [['cat-old-row', null]]);
  });
});
