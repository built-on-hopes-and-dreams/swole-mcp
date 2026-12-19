// replacements.json is checked against the catalogue, and the seed writes the catalogue as rows of
// app.exercises and its child tables (ADR 0051): changed exercises get the release's catalog_rev,
// a retired one keeps its row, archived, with its replacement, and a re-run changes nothing. The SQL
// part runs on a throwaway Postgres with the baseline and lookups (not the shipped catalogue seed);
// it skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema, type Exercise } from '@swole/shared';
import { PG_BIN, schemaFiles, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { checkReplacements, exerciseRows, seedSql } from './build.ts';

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

describe('exercise rows', () => {
  test('carry every part of the document, columns in order with their starting values', () => {
    const r = exerciseRows(ex('cat-x', { metrics: ['load', 'reps'], defaults: { reps: 10 }, aliases: ['x lift'] }), false);
    assert.deepEqual(r.metrics, [
      { exercise_id: 'cat-x', metric_id: 'load', position: 0, default_value: null },
      { exercise_id: 'cat-x', metric_id: 'reps', position: 1, default_value: 10 },
    ]);
    assert.deepEqual(r.aliases, [{ exercise_id: 'cat-x', alias: 'x lift' }]);
    assert.equal(r.exercise.retired, false);
  });
  test('refuse what the tables would silently lose', () => {
    assert.throws(() => exerciseRows(ex('cat-x', { aliases: ['a', 'a'] }), false), /twice/);
    assert.throws(() => exerciseRows({ ...ex('cat-x'), defaults: { load: 5 } }, false), /columns it doesn't have/);
  });
});

describe('seed with retired rows', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const rows = () =>
    pg.json<{ id: string; rev: number; archived: boolean; replaced: string | null }[]>(
      `select json_agg(json_build_object('id', id, 'rev', catalog_rev, 'archived', archived_at is not null, 'replaced', replaced_by_id) order by id) from app.exercises where id like 'cat-%';`,
    );
  const writes = () => pg.sql(`select string_agg(xmin::text, ',' order by id) from app.exercises where id like 'cat-%';`);
  before(async () => {
    pg = await startPg({ schema: false });
    for (const f of schemaFiles().filter((f) => !/10_exercises/.test(f))) pg.sql(readFileSync(f, 'utf8'));
    pg.sql(seedSql(1, [ex('cat-old-row'), ex('cat-keep'), ex('cat-plain-gone')], []));
  });
  after(() => pg?.stop());

  test('a retired row is archived with its replacement, a re-run changes nothing, and only changed rows move to the release', () => {
    const v2 = seedSql(2, [ex('cat-keep'), ex('cat-new-row')], [ex('cat-old-row', { replacedBy: 'cat-new-row' }), ex('cat-plain-gone')]);
    pg.sql(v2);
    assert.deepEqual(rows(), [
      { id: 'cat-keep', rev: 1, archived: false, replaced: null },
      { id: 'cat-new-row', rev: 2, archived: false, replaced: null },
      { id: 'cat-old-row', rev: 2, archived: true, replaced: 'cat-new-row' },
      { id: 'cat-plain-gone', rev: 2, archived: true, replaced: null },
    ]);
    const stamp = writes();
    pg.sql(v2);
    assert.equal(writes(), stamp, 're-run touched rows');
    assert.equal(pg.sql(`select string_agg(rev::text, ',' order by rev) from app.catalog_releases where domain = 'exercises';`), '1,2');

    // A later version that drops the replacement takes it out of the row again; a changed child moves its exercise.
    pg.sql(seedSql(3, [ex('cat-keep', { aliases: ['keeper'] }), ex('cat-new-row')], [ex('cat-old-row'), ex('cat-plain-gone')]));
    assert.deepEqual(
      rows().map((r) => [r.id, r.rev, r.replaced]),
      [
        ['cat-keep', 3, null],
        ['cat-new-row', 2, null],
        ['cat-old-row', 3, null],
        ['cat-plain-gone', 2, null],
      ],
    );
    assert.equal(pg.sql(`select alias from app.exercise_aliases where exercise_id = 'cat-keep';`), 'keeper');
  });

  test('an exercise that left the source without a retired entry is archived', () => {
    pg.sql(seedSql(4, [ex('cat-new-row')], [ex('cat-old-row'), ex('cat-plain-gone')]));
    assert.deepEqual(rows().find((r) => r.id === 'cat-keep'), { id: 'cat-keep', rev: 4, archived: true, replaced: null });
  });
});
