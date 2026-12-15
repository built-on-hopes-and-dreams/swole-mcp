// The generated vectors seed stores each row's vector, and GET /exercises?since= (catalog_pull)
// sends it with a row that changed. Runs on a throwaway Postgres; skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EMBEDDING_MODEL, catalogVectorSchema, exerciseSearchText, packVector, textHash, type Exercise, type VectorPack } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { vectorSeed } from './vectors.ts';

const root = join(import.meta.dirname, '..', '..');
const migrations = ['20261214072621_exercise_library.sql', '20261215012640_catalog_vectors_images.sql'].map((f) =>
  readFileSync(join(root, 'supabase/migrations', f), 'utf8'),
);
const seedFile = readdirSync(join(root, 'supabase/seeds')).find((f) => /^exercises-v\d+\.sql$/.test(f))!;
const seed = readFileSync(join(root, 'supabase/seeds', seedFile), 'utf8');
const version = Number(/v(\d+)/.exec(seedFile)![1]);
const snapshot = JSON.parse(readFileSync(join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json'), 'utf8')) as { exercises: Exercise[] };

const A = '00000000-0000-4000-8000-00000000000a';
const asA = { role: 'authenticated' as const, uid: A };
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
    assert.match(s.name, new RegExp(`^exercises-v${version}\\.vectors-[0-9a-f]{8}\\.sql$`));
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
    for (const m of migrations) pg.sql(m);
    pg.sql(seed);
  });
  after(() => pg?.stop());

  test('stores the vectors, is safe to re-run, and catalog_pull sends them with changed rows', () => {
    const { sql } = vectorSeed(pack);
    pg.sql(sql);
    const stamp = pg.sql(`select max(changed_at) from public.exercises;`);
    pg.sql(sql);
    assert.equal(pg.sql(`select max(changed_at) from public.exercises;`), stamp, 're-run touched rows');
    assert.equal(pg.sql(`select count(*) from public.exercises where search_vector is not null;`), '2');

    // A row that changed after an app was built comes with its vector; one with none sends null.
    pg.sql(`update public.exercises set rev = ${version + 1} where id in ('cat-3-4-sit-up', 'cat-90-90-hamstring');`);
    const delta = pg.json<{ exercises: { doc: { id: string }; vector: unknown }[] }>(`select public.catalog_pull(${version});`, asA);
    const byId = new Map(delta.exercises.map((e) => [e.doc.id, e.vector]));
    const sent = catalogVectorSchema.parse(byId.get('cat-3-4-sit-up'));
    assert.deepEqual(sent, { model: EMBEDDING_MODEL.id, ...pack.rows['cat-3-4-sit-up']! });
    assert.equal(byId.get('cat-90-90-hamstring'), null);
  });

  test("a user's own exercise cannot hold a server vector", () => {
    pg.sql(`insert into public.exercises (id, owner_id, doc, updated_at) values ('11111111-1111-4111-8111-111111111111', '${A}', '{}', now());`);
    assert.throws(() =>
      pg.sql(`update public.exercises set search_vector = '{}' where id = '11111111-1111-4111-8111-111111111111';`),
      /exercises_search_vector_catalogue/,
    );
  });
});
