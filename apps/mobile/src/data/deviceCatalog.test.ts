// The device catalogue made at launch (ADR 0058): the bundled exercise release and the food pack copied
// in by steps on expo-sqlite's async API (here the fake, which runs each call a turn later), each step
// one transaction that records itself, so a launch killed or failing halfway goes on from the step it
// was on. The result is the catalogue the synchronous path makes (tests and scripts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bundledExerciseRelease, prepareCatalogSync, type BundledExercises } from './catalog';
import { phoneKit } from '../../test/phone-kit';
import { nodeSqlite } from '../../test/node-sqlite';

const PACK = join(import.meta.dirname, '../../assets/foods/food-pack.db');
const SNAPSHOT = JSON.parse(readFileSync(join(import.meta.dirname, '../features/exercises/catalog-snapshot.json'), 'utf8')) as BundledExercises;
const release = bundledExerciseRelease(SNAPSHOT, null);

/** Every table's row count and the release numbers: what two catalogues must agree on. */
function contents(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '*_data' AND name NOT GLOB '*_idx' AND name NOT GLOB '*_content' AND name NOT GLOB '*_docsize' AND name NOT GLOB '*_config' ORDER BY name`).all() as { name: string }[]).map((t) => t.name);
    const counts = Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT count(*) AS n FROM "${t}"`).get() as { n: number }).n]));
    delete counts._meta;
    const meta = db.prepare(`SELECT key, value FROM _meta WHERE key <> 'device_id' ORDER BY key`).all();
    return { counts, meta };
  } finally {
    db.close();
  }
}

test('made once, by steps, with progress; the same catalogue the synchronous path makes; a made catalogue does no work', async () => {
  const k = phoneKit({ catalog: [release], packs: [{ path: PACK, domain: 'foods' }] });
  const seen: number[] = [];
  k.deviceCatalog.subscribe(() => seen.push(k.deviceCatalog.progress()?.done ?? -1));
  await k.deviceCatalog.ready();
  assert.ok(seen.length > 3 && seen.at(-1) === -1, 'progress heard step by step, cleared at the end');
  assert.equal(k.packsAsked(), 1);
  await k.deviceCatalog.ready();
  assert.equal(k.packsAsked(), 1, 'made: nothing asked again');

  const sync = phoneKit().files; // a second directory, made the synchronous way
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE '${sync.directory}/catalog.db' AS cat`);
  prepareCatalogSync(sql, () => [release], [{ path: PACK, domain: 'foods' }]);
  const made = contents(`${k.files.directory}/catalog.db`);
  assert.deepEqual(made, contents(`${sync.directory}/catalog.db`));
  assert.ok(made.counts.foods! > 1000 && made.counts.exercises! > 100, 'real rows');
  assert.deepEqual(k.files.open(), [], 'its connection is closed');
});

test('a step that fails rolls back alone; the next ready goes on from that step, not from the start', async () => {
  const k = phoneKit({ catalog: [release], packs: [{ path: PACK, domain: 'foods' }] });
  k.files.failNext(/INSERT INTO cat\."food_portions"/, 'the app was killed (on purpose)');
  await assert.rejects(k.deviceCatalog.ready(), /killed/);
  assert.deepEqual(k.files.open(), [], 'a failed run closes its connection too');
  const db = new DatabaseSync(`${k.files.directory}/catalog.db`, { readOnly: true });
  const done = Number((db.prepare(`SELECT value FROM _meta WHERE key GLOB 'prepare:*'`).get() as { value: string }).value);
  const exercises = (db.prepare('SELECT count(*) AS n FROM exercises').get() as { n: number }).n;
  const portions = (db.prepare('SELECT count(*) AS n FROM food_portions').get() as { n: number }).n;
  db.close();
  assert.ok(done > 1 && exercises > 100, 'the steps before it are kept');
  assert.equal(portions, 0, 'the failed step left nothing');
  const resumedAt: number[] = [];
  k.deviceCatalog.subscribe(() => {
    const p = k.deviceCatalog.progress();
    if (p && !resumedAt.length) resumedAt.push(p.done);
  });
  await k.deviceCatalog.ready();
  assert.deepEqual(resumedAt, [done], 'goes on from the step it was on');
  const sync = phoneKit().files;
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE '${sync.directory}/catalog.db' AS cat`);
  prepareCatalogSync(sql, () => [release], [{ path: PACK, domain: 'foods' }]);
  assert.deepEqual(contents(`${k.files.directory}/catalog.db`), contents(`${sync.directory}/catalog.db`));
});
