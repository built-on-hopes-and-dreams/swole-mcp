// The device catalogue made at launch (ADR 0058): the bundled exercise release (vectors included) and
// the food pack copied in by steps on expo-sqlite's async API (here the fake, which runs each call a
// turn later), each step one transaction that records itself under the plan it belongs to, so a
// launch killed or failing halfway goes on from the step it was on, and an app update that bundles
// something else starts again. The result is, table by table and row by row, the catalogue the
// per-row path (applyRelease, as releases from the server are applied) makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CATALOGUE_ACCOUNT } from '@swole/shared';
import {
  applyRelease,
  bundledExerciseRelease,
  bundledExercises,
  bundledRelease,
  prepareCatalogAsync,
  prepareCatalogSync,
  SLICE_MS,
  type BundledExercises,
  type BundledRelease,
  type BundledVectors,
} from './catalog';
import { fakeExpoSqlite } from '../../test/fake-expo-sqlite';
import { phoneKit } from '../../test/phone-kit';
import { nodeSqlite } from '../../test/node-sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const PACK = join(import.meta.dirname, '../../assets/foods/food-pack.db');
const SNAPSHOT = JSON.parse(readFileSync(join(import.meta.dirname, '../features/exercises/catalog-snapshot.json'), 'utf8')) as BundledExercises;
const VECTORS = JSON.parse(readFileSync(join(import.meta.dirname, '../features/exercises/catalog-vectors.json'), 'utf8')) as BundledVectors;
assert.equal(VECTORS.version, SNAPSHOT.version, 'the bundled vectors are the bundled release’s');
const release = bundledExerciseRelease(SNAPSHOT, VECTORS);
const packs = [{ path: PACK, domain: 'foods' as const }];

/**
 * Every table's rows (FTS tables by their visible columns; their shadow tables hold rowids, which
 * differ between equal catalogues), each value quoted as SQLite holds it (its type and its bytes),
 * in order; `_meta` without the device's id and progress records.
 */
function contents(path: string): Map<string, string[]> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '*_data' AND name NOT GLOB '*_idx' AND name NOT GLOB '*_content' AND name NOT GLOB '*_docsize' AND name NOT GLOB '*_config' ORDER BY name`).all() as { name: string }[]).map((t) => t.name);
    const out = new Map<string, string[]>();
    for (const t of tables) {
      const cols = (db.prepare(`SELECT name FROM pragma_table_xinfo(?) WHERE hidden IN (0, 2, 3)`).all(t) as { name: string }[]).map((c) => `quote("${c.name}")`);
      const where = t === '_meta' ? ` WHERE key <> 'device_id' AND key NOT GLOB 'prepare:*'` : '';
      const rows = db.prepare(`SELECT ${cols.join(" || '|' || ")} AS r FROM "${t}"${where} ORDER BY 1`).all() as { r: string }[];
      out.set(t, rows.map((r) => r.r));
    }
    return out;
  } finally {
    db.close();
  }
}

/** The two catalogues hold the same tables with the same rows; the first difference is named. */
function assertSameCatalogue(made: Map<string, string[]>, expected: Map<string, string[]>) {
  assert.deepEqual([...made.keys()], [...expected.keys()], 'the same tables');
  for (const [t, rows] of expected) {
    const got = made.get(t)!;
    const i = rows.findIndex((r, j) => got[j] !== r);
    assert.ok(i < 0 && got.length === rows.length, `${t}: ${got.length} rows, expected ${rows.length}; first difference at row ${i}: ${got[i]} ≠ ${rows[i]}`);
  }
}

/** The catalogue the per-row path makes: the pack copied, then the bundled release applied row by row as a release from the server is. */
function perRowCatalogue(r = release) {
  const dir = mkdtempSync(join(tmpdir(), 'swole-per-row-'));
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE '${dir}/catalog.db' AS cat`);
  prepareCatalogSync(sql, () => [], packs);
  sql.execSync('PRAGMA foreign_keys = OFF');
  sql.execSync('BEGIN');
  applyRelease(sql, r);
  sql.execSync('COMMIT');
  return contents(`${dir}/catalog.db`);
}

test('made once, by steps, with progress: row for row the catalogue the per-row path makes, vectors included; a made catalogue does no work', async () => {
  const k = phoneKit({ catalog: [release], packs });
  const seen: number[] = [];
  k.deviceCatalog.subscribe(() => seen.push(k.deviceCatalog.progress()?.done ?? -1));
  await k.deviceCatalog.ready();
  assert.ok(seen.length > 3 && seen.at(-1) === -1, 'progress heard step by step, cleared at the end');
  assert.equal(k.packsAsked(), 1);
  await k.deviceCatalog.ready();
  assert.equal(k.packsAsked(), 1, 'made: nothing asked again');
  const made = contents(`${k.files.directory}/catalog.db`);
  assert.ok(made.get('exercise_search_vectors')!.length > 800, 'the vectors are in');
  assert.ok(made.get('foods')!.length > 1000 && made.get('exercises')!.length > 100, 'real rows');
  assertSameCatalogue(made, perRowCatalogue());
  assert.deepEqual(k.files.open(), [], 'its connection is closed');
});

test('bundled rows carry strings, numbers and null only: a byte array is refused, not written as JSON text', () => {
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  const bytes: BundledRelease = {
    domain: 'exercises',
    rev: 1,
    items: () => [
      {
        exercises: [{ owner_id: CATALOGUE_ACCOUNT, id: 'cat-x', name: 'X', catalog_rev: 1 }],
        exercise_search_vectors: [{ owner_id: CATALOGUE_ACCOUNT, exercise_id: 'cat-x', model: 'm', text_hash: 'h', scale: 1, data: new Uint8Array([1, 2, 3]) }],
      },
    ],
  };
  assert.throws(() => prepareCatalogSync(sql, () => [bytes], []), /exercise_search_vectors\.data holds a byte array/);
});

test('a step that fails rolls back alone; the next ready goes on from that step, not from the start', async () => {
  const k = phoneKit({ catalog: [release], packs });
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
  assertSameCatalogue(contents(`${k.files.directory}/catalog.db`), perRowCatalogue());
});

test('an app update that bundles another release starts again from the first step, even with the same layout', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-update-'));
  const files = fakeExpoSqlite(dir);
  const make = async (r: BundledRelease, fail?: RegExp) => {
    const db = await files.openAsync(':memory:', { useNewConnection: true });
    await db.execAsync(`ATTACH DATABASE '${dir}/catalog.db' AS cat`);
    const started: number[] = [];
    if (fail) files.failNext(fail, 'the app was killed (on purpose)');
    try {
      await prepareCatalogAsync(db, () => [r], async () => packs, { progress: (p) => started.length || started.push(p.done) });
    } finally {
      await db.closeAsync();
    }
    return started[0];
  };
  // The old app gets as far as the food portions, then is killed.
  await assert.rejects(make(bundledExercises(SNAPSHOT, VECTORS), /INSERT INTO cat\."food_portions"/), /killed/);
  // The new app bundles the next exercise release (and so other rows): it starts from the layout, not from the old app's step.
  const next = { ...SNAPSHOT, version: SNAPSHOT.version + 1 };
  assert.equal(await make(bundledExercises(next, null)), 0);
  assertSameCatalogue(contents(`${dir}/catalog.db`), perRowCatalogue(bundledExerciseRelease(next, null)));
});

test(`making rows gives the JS thread back at least every ${SLICE_MS} ms: a turn between exercises, never one slice for the whole release`, async () => {
  const k = phoneKit();
  const db = await k.files.openAsync(':memory:', { useNewConnection: true });
  await db.execAsync(`ATTACH DATABASE ':memory:' AS cat`);
  // A clock where making one exercise's rows takes 1 ms: a turn is due every SLICE_MS exercises.
  let clock = 0;
  let made = 0;
  let sinceTurn = 0;
  let longest = 0;
  const counted = bundledExercises(SNAPSHOT, VECTORS);
  const r: BundledRelease = {
    ...counted,
    *items() {
      for (const item of counted.items()) {
        clock += 1;
        made++;
        longest = Math.max(longest, ++sinceTurn);
        yield item;
      }
    },
  };
  let turns = 0;
  // A statement awaited is a turn too (its call runs on the module's thread).
  const turning = <A extends unknown[], T>(f: (...a: A) => Promise<T>) => async (...a: A) => {
    const out = await f(...a);
    sinceTurn = 0;
    return out;
  };
  const watched = { ...db, runAsync: turning(db.runAsync), getAllAsync: turning(db.getAllAsync), execAsync: turning(db.execAsync) };
  await prepareCatalogAsync(watched, () => [r], async () => [], {
    now: () => clock,
    nextTurn: async () => {
      turns++;
      sinceTurn = 0;
    },
  });
  await db.closeAsync();
  assert.equal(made, SNAPSHOT.exercises.length + (SNAPSHOT.retired?.length ?? 0));
  assert.ok(longest <= SLICE_MS + 1, `at most ${SLICE_MS + 1} exercises between turns (was ${longest})`);
  assert.ok(turns >= made / (SLICE_MS + 1), `${turns} turns`);
});

test('a catalogue connection that fails to close after a failed step: both failures are thrown, the step’s first', async () => {
  const k = phoneKit({ catalog: [release], packs });
  k.files.failNext(/INSERT INTO cat\."food_portions"/, 'the app was killed (on purpose)');
  k.files.failNextClose(':memory:', 'the close failed (on purpose)');
  await assert.rejects(k.deviceCatalog.ready(), (e: unknown) => e instanceof AggregateError && /killed/.test(String((e.errors[0] as Error).message)) && /close failed/.test(String((e.errors[1] as Error).message)));
  k.files.destroy();
});
