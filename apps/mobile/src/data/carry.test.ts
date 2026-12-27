// An update from a real phone file of an earlier version (test/fixtures, made by that version's own code),
// with no connection: everything the user had is on the new version's screens at once (ADR 0079).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nodeSqlite, testEngine } from '../../test/node-sqlite';
import { QUANTITY_IDS } from '@swole/shared';
import { ENGINE_SCHEMA_HASH, readMeta } from './schema';
import { MIRROR_TABLES } from './mirror.gen';

const ME = '00000000-0000-4000-8000-0000000000b1';

/** The phone as build 11 left it: synced to change 57, then a weight and a running workout it couldn't send. */
function build11() {
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  for (const s of JSON.parse(readFileSync(join(import.meta.dirname, '../../test/fixtures/phone-build-11.json'), 'utf8')) as string[]) sql.execSync(s);
  return sql;
}

test('the app opens on everything the old version held, offline', async () => {
  const sql = build11();
  const n = (t: string) => sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM "${t}"`)!.n;
  const kept = MIRROR_TABLES.filter((t) => !['body_measurements', 'tracked_measurements', 'unit_preferences', 'workout_media'].includes(t));
  const before = new Map(kept.map((t) => [t, n(t)]));
  const { engine } = testEngine(ME, { sql });
  for (const t of kept) assert.equal(n(t), before.get(t), `${t}: every row`);

  assert.ok(engine.read('profiles')[0]!.onboarded_at, 'past the gate');
  assert.deepEqual(engine.read('workouts', {}, [['started_at', 'asc']]).map((w) => [w.name, w.ended_at != null]), [['Push', true], ['Still going', false]]);
  assert.equal(engine.read('workout_sets').length, 1);
  assert.equal(engine.read('templates')[0]!.name, 'Push');
  // Weights, tape and the height are one table now, by the same ids.
  const at = (r: Record<string, unknown>) => [r.kind_id, r.side, r.pose, r.value, r.day];
  assert.deepEqual(engine.read('body_measurements', {}, [['at', 'asc'], ['kind_id', 'asc']]).map(at), [
    ['height', 'none', 'none', 1.8, '2026-12-01'],
    ['weight', 'none', 'none', 80, '2026-12-01'],
    ['weight', 'none', 'none', 79.4, '2026-12-20'],
    ['neck', 'none', 'none', 0.4, '2026-12-20'],
    ['upper_arm', 'left', 'flexed', 0.38, '2026-12-20'],
    ['weight', 'none', 'none', 79, '2026-12-24'],
  ]);
  assert.deepEqual(engine.read('tracked_measurements', {}, [['position', 'asc']]).map((r) => r.kind_id), ['neck', 'upper_arm']);
  // Every quantity still has its unit: the app draws nothing without one.
  assert.deepEqual(engine.read('unit_preferences').map((r) => r.quantity_id).sort(), [...QUANTITY_IDS].sort());

  // What wasn't sent still waits, the running workout goes on, and the health store's link stays.
  assert.equal(engine.status().pending, 2);
  assert.equal(engine.drafts.get<{ platform: string }>('health', 'link')?.platform, 'health_connect');
  const [running] = engine.read('workouts', { ended_at: null });
  await engine.run('finish_workout', { workoutId: running!.id });
  assert.equal(engine.read('workouts', { ended_at: null }).length, 0);
  assert.equal(engine.read('exercises')[0]!.name, 'Ring dip');

  // Nothing of the move is left, and it isn't done twice.
  assert.equal(sql.getAllSync(`SELECT 1 FROM sqlite_master WHERE name GLOB '_old_*'`).length, 0);
  assert.equal(testEngine(ME, { sql }).engine.read('workouts').length, 2);
});

test('the version before this one opens as it was, offline, with what it could not send', async () => {
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  for (const s of JSON.parse(readFileSync(join(import.meta.dirname, '../../test/fixtures/phone-build-12.json'), 'utf8')) as string[]) sql.execSync(s);
  const { engine } = testEngine(ME, { sql });
  assert.ok(engine.read('profiles')[0]!.onboarded_at, 'past the gate');
  assert.deepEqual(engine.read('workouts', {}, [['started_at', 'asc']]).map((w) => w.name), ['Push', 'Still going']);
  assert.equal(engine.read('sleep_sessions').length, 1);
  assert.equal(engine.read('body_measurements').length, 5);
  assert.equal(engine.status().pending, 2);
  await engine.run('finish_workout', { workoutId: engine.read('workouts', { ended_at: null })[0]!.id });
});

test('the next sync takes the server’s rows in place of the carried ones, once', async () => {
  const sql = build11();
  const calls: string[] = [];
  const [profile] = sql.getAllSync<Record<string, unknown>>('SELECT owner_id, username, display_name, birth_date, sex, unit_system, onboarded_at, created_at, version FROM profiles');
  let last = 0;
  const { engine } = testEngine(ME, {
    sql,
    transport: {
      push: async (b) => {
        calls.push(`push from ${b.baseSeq}`);
        last = b.mutations.at(-1)!.id;
        return { results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: 60, notices: [] })), lastMutationId: last };
      },
      catalog: async (domain, since) => ({ domain, rev: 0, since, tables: {} }),
      snapshot: async () => {
        calls.push('snapshot');
        assert.equal(engine.read('workouts').length, 2, 'the carried rows show until it is all here');
        return { s: 60, tables: [{ table: 'profiles', rows: [{ ...profile, display_name: 'From the server' }] }], next: null };
      },
      pull: async ({ cursor }) => {
        calls.push(`pull from ${cursor}`);
        return { rows: [], cursor, more: false, lastMutationId: last, catalog: { exercises: 0, foods: 0 } };
      },
    },
  });
  await engine.sync();
  assert.equal(engine.status().lastError, null);
  assert.equal(engine.status().pending, 0);
  assert.equal(engine.read('profiles')[0]!.display_name, 'From the server');
  assert.equal(engine.read('workouts').length, 0);
  assert.equal(readMeta(sql, 'carried'), null);
  await engine.sync();
  assert.deepEqual(calls, ['push from 57', 'snapshot', 'pull from 60', 'pull from 60']);
});

test('while what wasn’t sent can’t be, it stays on the screen; a new change never merges into one from before', async () => {
  const sql = build11();
  sql.execSync(`UPDATE _pending SET coalesce_key = 'name' WHERE command = 'start_workout'`);
  const fail = () => Promise.reject(Object.assign(new Error('broken'), { status: 500 }));
  const { engine } = testEngine(ME, { sql, transport: { push: fail, snapshot: () => assert.fail('the server’s rows would hide it') } });
  assert.equal(sql.getAllSync('SELECT 1 FROM _pending WHERE coalesce_key IS NOT NULL').length, 0);
  await engine.sync();
  assert.equal(engine.status().fault, 'server');
  assert.equal(engine.read('workouts', { ended_at: null }).length, 1);
});

test('rows that can’t be moved never keep the app shut: it starts empty with the queue kept', () => {
  const sql = build11();
  sql.execSync('ALTER TABLE circumference_readings RENAME TO gone');
  const { engine } = testEngine(ME, { sql });
  assert.equal(engine.read('workouts').length, 0);
  assert.equal(engine.status().pending, 2);
  assert.equal(readMeta(sql, 'cursor'), null);
});

test('a phone that fills up at any point of the move opens all the same', () => {
  for (const at of ['ALTER TABLE', 'CREATE TABLE profiles', 'INSERT OR IGNORE', 'COMMIT']) {
    const sql = build11();
    const exec = sql.execSync;
    let full = true;
    const failing = {
      ...sql,
      execSync(source: string) {
        if (full && source.includes(at)) {
          full = false;
          // As SQLite does it: the transaction is gone when the error arrives.
          exec('ROLLBACK');
          throw new Error('database or disk is full');
        }
        exec(source);
      },
    };
    const { engine } = testEngine(ME, { sql: failing });
    assert.equal(full, false, at);
    assert.equal(engine.status().pending, 2, at);
    assert.equal(readMeta(sql, 'cursor'), null);
  }
});

test('a row this version refuses, and what hangs on it, is left out; the rest still opens', () => {
  const sql = build11();
  sql.execSync(`PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON; UPDATE workouts SET audience = 'nobody' WHERE name = 'Push'; PRAGMA ignore_check_constraints = OFF`);
  const { engine } = testEngine(ME, { sql });
  assert.deepEqual(engine.read('workouts').map((w) => w.name), ['Still going']);
  assert.equal(engine.read('workout_sets').length, 0);
  assert.equal(engine.read('profiles').length, 1);
});

test('the engine’s own tables stand still: phones in use hold unsent changes in them', () => {
  // A new layout starts the file over. Before this value may change, prepareUserDb needs a step that moves
  // _pending, _rejected and _meta to the new one, tested on a phone file here.
  assert.equal(ENGINE_SCHEMA_HASH, 'b11168c7');
});
