// An update from a real phone file of an earlier version (test/fixtures, made by that version's own code),
// with no connection: everything the user had is on the new version's screens at once (ADR 0089).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeSqlite, testEngine } from '../../test/node-sqlite';
import { QUANTITY_IDS } from '@swole/shared';
import { ENGINE_SCHEMA_HASH, UnknownLayoutError, prepareUserDb, readMeta } from './schema';
import type { SqlDb } from './sqlite';
import { MIRROR_TABLES } from './mirror.gen';

const ME = '00000000-0000-4000-8000-0000000000b1';

/** The phone as a build left it: synced to change 57, then a weight and a running workout it couldn't send. */
function left(by: number, file?: string) {
  const sql = nodeSqlite(file);
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  for (const s of JSON.parse(readFileSync(join(import.meta.dirname, `../../test/fixtures/phone-build-${by}.json`), 'utf8')) as string[]) sql.execSync(s);
  return sql;
}
const build11 = (file?: string) => left(11, file);
const build12 = (file?: string) => left(12, file);
const build13 = (file?: string) => left(13, file);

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

for (const [by, phone] of Object.entries({ 12: build12, 13: build13 })) test(`build ${by}'s file opens as it was, offline, with what it could not send`, async () => {
  const sql = phone();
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

/** Builds whose layout was another one. */
const FROM = { 11: build11, 12: build12 };
const TABLES = `SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name`;
const everything = (sql: SqlDb) => JSON.stringify([layout(sql), sql.getAllSync<{ name: string }>(TABLES).map(({ name }) => [name, sql.getAllSync(`SELECT * FROM main."${name}"`)])]);
const layout = (sql: SqlDb) => sql.getAllSync<{ type: string; name: string; sql: string }>(`SELECT type, name, sql FROM main.sqlite_master WHERE sql IS NOT NULL ORDER BY type, name`);

for (const [from, phone] of Object.entries(FROM)) {
  test(`from build ${from}: the file has the layout of a new one`, () => {
    const sql = phone();
    prepareUserDb(sql);
    const fresh = nodeSqlite();
    prepareUserDb(fresh);
    assert.deepEqual(layout(sql), layout(fresh));
  });

  test(`from build ${from}: whichever statement fails, the file is as it was, and the next try goes through`, () => {
    const steps: string[] = [];
    const watched = phone();
    prepareUserDb({ ...watched, execSync: (s) => (steps.push(s), watched.execSync(s)), runSync: (s, ...p) => (steps.push(s), watched.runSync(s, ...p)) });
    const begin = steps.indexOf('BEGIN');
    assert.ok(steps.length > begin + 5);
    for (let at = begin; at < steps.length - 1; at++) {
      const sql = phone();
      const before = everything(sql);
      let n = 0;
      const step = <T>(run: () => T): T => {
        if (n++ === at) throw new Error('database or disk is full');
        return run();
      };
      assert.throws(() => prepareUserDb({ ...sql, execSync: (s) => step(() => sql.execSync(s)), runSync: (s, ...p) => step(() => sql.runSync(s, ...p)) }), /full/, steps[at]);
      assert.equal(everything(sql), before, `as it was after: ${steps[at]}`);
      const { engine } = testEngine(ME, { sql });
      assert.equal(engine.read('workouts').length, 2);
      assert.equal(engine.status().pending, 2);
    }
  });

  test(`from build ${from}: a phone that is really full keeps its file whole`, () => {
    const sql = phone();
    const before = everything(sql);
    const { page_count: pages } = sql.getFirstSync<{ page_count: number }>('PRAGMA main.page_count')!;
    let refused = 0;
    for (let room = 0; ; room++) {
      sql.getFirstSync(`PRAGMA main.max_page_count = ${pages + room}`);
      try {
        prepareUserDb(sql);
        break;
      } catch (e) {
        refused++;
        assert.match(String(e), /full/);
        assert.equal(everything(sql), before);
      }
    }
    assert.ok(refused > 0);
    assert.equal(testEngine(ME, { sql }).engine.read('workouts').length, 2);
  });

  test(`from build ${from}: an app killed at any statement of it opens on everything the next time`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'swole-killed-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'phone.db');
    const sql = phone(file);
    // Pages go to the disk as they are written, not at the end: the worst a kill can leave.
    sql.execSync('PRAGMA journal_mode = WAL; PRAGMA cache_size = 1; PRAGMA cache_spill = 1');
    const before = everything(sql);
    let n = 0;
    const left: string[] = [];
    const killed = () => {
      const at = join(dir, `killed-${n++}.db`);
      for (const end of ['', '-wal']) copyFileSync(file + end, at + end);
      left.push(at);
    };
    prepareUserDb({
      ...sql,
      execSync: (s) => {
        sql.execSync(s);
        if (s !== 'COMMIT' && !s.startsWith('PRAGMA')) killed();
      },
      runSync: (s, ...p) => {
        const r = sql.runSync(s, ...p);
        killed();
        return r;
      },
    });
    assert.ok(left.length >= 5);
    for (const at of left) {
      const again = nodeSqlite(at);
      again.execSync(`ATTACH DATABASE ':memory:' AS cat`);
      assert.equal(everything(again), before);
      const { engine } = testEngine(ME, { sql: again });
      assert.equal(engine.read('profiles').length, 1);
      assert.equal(engine.read('workouts', { ended_at: null }).length, 1);
      assert.equal(engine.status().pending, 2);
    }
  });
}

test('from build 12 nothing the phone held is touched: not a row, nor what can still be undone', async () => {
  const sql = build12();
  const held = sql.getAllSync<{ name: string }>(TABLES).map((r) => r.name).filter((t) => t !== '_meta');
  const rows = () => held.map((t) => [t, sql.getAllSync(`SELECT * FROM main."${t}"`)]);
  const before = rows();
  prepareUserDb(sql);
  assert.deepEqual(rows(), before);
  const { engine } = testEngine(ME, { sql });
  const [weight] = engine.read('body_measurements', { value: 79 });
  const last = sql.getFirstSync<{ change_id: string }>(`SELECT change_id FROM _changes WHERE command = 'log_weight' ORDER BY mutation_id DESC`)!;
  await engine.undo(last.change_id);
  assert.equal(engine.read('body_measurements', { id: weight!.id as string }).length, 0);
});

test('a row this version has no place for stops the update: nothing is left out, the file is as it was', () => {
  const cases: Record<string, string> = {
    "a check refuses it": `ALTER TABLE workouts ADD COLUMN extra TEXT; PRAGMA ignore_check_constraints = ON; UPDATE workouts SET audience = 'nobody' WHERE name = 'Push'; PRAGMA ignore_check_constraints = OFF`,
    'its table is gone': `CREATE TABLE plans (id TEXT); INSERT INTO plans VALUES ('x')`,
  };
  for (const [why, change] of Object.entries(cases)) {
    const sql = build12();
    sql.execSync(change);
    const before = everything(sql);
    assert.throws(() => prepareUserDb(sql), why);
    assert.equal(everything(sql), before, why);
    assert.deepEqual(sql.getAllSync('PRAGMA legacy_alter_table'), nodeSqlite().getAllSync('PRAGMA legacy_alter_table'));
  }
});

test('a row that was without its parent before the update does not stop it', () => {
  const sql = build12();
  sql.execSync(`ALTER TABLE workouts ADD COLUMN extra TEXT; PRAGMA foreign_keys = OFF; DELETE FROM workout_exercises`);
  assert.equal(testEngine(ME, { sql }).engine.read('workouts').length, 2);
});

test('after an update that only added tables the next sync sends what waited, takes a snapshot once, and hides nothing when sending fails', async () => {
  const sql = build12();
  const calls: string[] = [];
  let down = true;
  let last = 0;
  const [profile] = sql.getAllSync<Record<string, unknown>>('SELECT * FROM profiles');
  const { engine } = testEngine(ME, {
    sql,
    transport: {
      push: async (b) => {
        calls.push('push');
        if (down) throw Object.assign(new Error('broken'), { status: 503 });
        last = b.mutations.at(-1)!.id;
        return { results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: 60, notices: [] })), lastMutationId: last };
      },
      catalog: async (domain, since) => ({ domain, rev: 0, since, tables: {} }),
      snapshot: async () => (calls.push('snapshot'), { s: 60, tables: [{ table: 'profiles', rows: [profile!] }], next: null }),
      pull: async ({ cursor }) => (calls.push('pull'), { rows: [], cursor, more: false, lastMutationId: last, catalog: { exercises: 0, foods: 0 } }),
    },
  });
  await engine.sync();
  assert.deepEqual(calls, ['push', 'snapshot', 'pull']);
  assert.deepEqual(engine.read('workouts').map((w) => w.name), ['Still going'], 'the unsent workout lies over the server’s rows');
  assert.equal(engine.status().pending, 2);
  down = false;
  await engine.sync();
  assert.deepEqual(calls.slice(3), ['push', 'pull'], 'one snapshot');
  assert.equal(engine.status().pending, 0);
});

test('a file of a layout this version doesn’t know is left alone', () => {
  const sql = build12();
  sql.execSync(`UPDATE _meta SET value = 'another' WHERE key = 'engine_hash'`);
  const before = everything(sql);
  assert.throws(() => prepareUserDb(sql), UnknownLayoutError);
  assert.equal(everything(sql), before);
});

test('the engine’s own tables stand still: phones in use hold unsent changes in them', () => {
  // A file with another layout is not opened. Before this value may change, prepareUserDb needs a step that moves
  // _pending, _rejected and _meta to the new one, tested on a phone file here.
  assert.equal(ENGINE_SCHEMA_HASH, 'b11168c7');
});
