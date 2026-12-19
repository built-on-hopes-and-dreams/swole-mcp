// The generated vectors seed stores each catalogue row's vector in app.exercise_search_vectors,
// which GET /v1/catalog/exercises sends with a changed row (apps/api/src/catalog). Runs on a
// throwaway Postgres with the shipped catalogue; skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EMBEDDING_MODEL, exerciseSearchText, packVector, textHash, type Exercise, type VectorPack } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { vectorSeed } from './vectors.ts';

const root = join(import.meta.dirname, '..', '..');
const seedFile = readdirSync(join(root, 'supabase/seeds')).find((f) => /^10_exercises_v\d+\.sql$/.test(f))!;
const version = Number(/v(\d+)/.exec(seedFile)![1]);
const snapshot = JSON.parse(readFileSync(join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json'), 'utf8')) as { exercises: Exercise[] };

const A = '00000000-0000-4000-8000-00000000000a';
const vec = (seedValue: number) => Array.from({ length: EMBEDDING_MODEL.dims }, (_, i) => Math.sin(i * seedValue));
const ids = ['cat-3-4-sit-up', 'cat-ab-roller'];
const pack: VectorPack = {
  model: EMBEDDING_MODEL.id,
  dims: EMBEDDING_MODEL.dims,
  version,
  rows: Object.fromEntries(
    ids.map((id, i) => {
      const e = snapshot.exercises.find((x) => x.id === id)!;
      return [id, { ...packVector(vec(i + 1)), textHash: textHash(exerciseSearchText(e)) }];
    }),
  ),
  probes: [],
};

describe('vectors seed', () => {
  test('is named after its version and contents, and sorts after the catalogue seed', () => {
    const s = vectorSeed(pack);
    assert.match(s.name, new RegExp(`^10_exercises_v${version}\\.vectors-[0-9a-f]{8}\\.sql$`));
    assert.ok(s.name > seedFile, `${s.name} must run after ${seedFile}`);
    const other = vectorSeed({ ...pack, rows: { [ids[0]!]: pack.rows[ids[0]!]! } });
    assert.notEqual(other.name, s.name, 'new contents need a new file name (applied seeds never re-run)');
  });
});

describe('vectors seed SQL', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  before(async () => {
    pg = await startPg();
    pg.sql(`insert into auth.users (id) values ('${A}');`);
  });
  after(() => pg?.stop());

  test('stores the vectors as rows and is safe to re-run', () => {
    const { sql } = vectorSeed(pack);
    pg.sql(sql);
    const stamp = pg.sql(`select string_agg(xmin::text, ',' order by exercise_id) from app.exercise_search_vectors;`);
    pg.sql(sql);
    assert.equal(pg.sql(`select string_agg(xmin::text, ',' order by exercise_id) from app.exercise_search_vectors;`), stamp, 're-run touched rows');
    const row = pg.json<{ model: string; text_hash: string; scale: number; data: string }>(
      `select json_build_object('model', model, 'text_hash', text_hash, 'scale', scale, 'data', translate(encode(data, 'base64'), E'\\n', '')) from app.exercise_search_vectors where exercise_id = 'cat-3-4-sit-up';`,
    );
    const want = pack.rows['cat-3-4-sit-up']!;
    assert.deepEqual({ ...row, scale: Math.fround(row.scale) }, { model: EMBEDDING_MODEL.id, text_hash: want.textHash, scale: Math.fround(want.scale), data: want.data });
  });

  test("a user's own exercise cannot hold a server vector", () => {
    assert.throws(
      () => pg.sql(`insert into app.exercise_search_vectors (owner_id, exercise_id, model, text_hash, scale, data) values ('${A}', 'x', 'm', 'h', 1, '\\x00');`),
      /check constraint/,
    );
  });
});
