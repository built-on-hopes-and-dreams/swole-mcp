/**
 * The user's database `user-<id>.rel.db` (build spec §6.1–6.3): the generated mirror of every
 * registered table, the engine's own tables, and the phone-only caches. Structure is checked by hash
 * on open. An update that changed the mirror moves the user's rows into the new one on the phone
 * (data/carry.ts), keeps the unsent commands, and asks for a fresh snapshot: the app opens on the
 * rows it had, with or without a connection. A new engine layout would start the file over and lose
 * what wasn't sent, so a test holds it still (carry.test.ts).
 */
import { AGGREGATES } from '@swole/shared';
import { MIRROR_DDL, MIRROR_SCHEMA_HASH, MIRROR_TABLES } from './mirror.gen';
import { keyColumns, storableColumns } from './rows';
import { carryOver, setAside } from './carry';
import { upgradeOutbox } from './outbox';
import type { SqlDb } from './sqlite';

/**
 * The engine's tables (§6.3). JSON appears only here: an outbox and a cache of messages, never domain
 * storage. Beyond the spec's list: `_pending.result` keeps a push's answer until a pull acknowledges
 * the mutation; `_changes` and `_undo.cols/after` let an app change be undone on the phone after its
 * acknowledgement too (90 days, as the server keeps it); `_authors` keeps who last changed each root
 * from elsewhere, so an editor tells another writer's change from its own save's echo;
 * `_rejected.undone_by_id` holds back a refusal of a change the user had undone, until that undo is answered.
 */
export const ENGINE_DDL: readonly string[] = [
  `CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE _pending (
     id INTEGER PRIMARY KEY,
     change_id TEXT NOT NULL UNIQUE, command TEXT NOT NULL, input TEXT NOT NULL, issued_at TEXT NOT NULL,
     group_id TEXT, coalesce_key TEXT, base_seq INTEGER NOT NULL,
     state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'sent', 'conflicted')),
     result TEXT)`,
  `CREATE TABLE _pending_writes (
     mutation_id INTEGER NOT NULL, ord INTEGER NOT NULL, tbl TEXT NOT NULL, row_key TEXT NOT NULL,
     op TEXT NOT NULL CHECK (op IN ('i', 'u', 'd')), cols TEXT,
     PRIMARY KEY (mutation_id, ord))`,
  `CREATE INDEX _pending_writes_key ON _pending_writes (tbl, row_key)`,
  `CREATE TABLE _shadow (tbl TEXT NOT NULL, row_key TEXT NOT NULL, row TEXT, PRIMARY KEY (tbl, row_key))`,
  `CREATE TABLE _changes (
     change_id TEXT PRIMARY KEY, mutation_id INTEGER NOT NULL, command TEXT NOT NULL, input TEXT NOT NULL,
     issued_at TEXT NOT NULL, group_id TEXT, undoes_id TEXT, undone_by_id TEXT, undone_at TEXT)`,
  `CREATE INDEX _changes_group ON _changes (group_id) WHERE group_id IS NOT NULL`,
  `CREATE TABLE _undo (
     change_id TEXT NOT NULL, ord INTEGER NOT NULL, tbl TEXT NOT NULL, row_key TEXT NOT NULL,
     op TEXT NOT NULL CHECK (op IN ('i', 'u', 'd')), cols TEXT, before TEXT, after TEXT,
     PRIMARY KEY (change_id, ord))`,
  `CREATE INDEX _undo_key ON _undo (tbl, row_key)`,
  `CREATE TABLE _rejected (change_id TEXT PRIMARY KEY, command TEXT NOT NULL, input TEXT NOT NULL, error TEXT NOT NULL, at TEXT NOT NULL, undone_by_id TEXT)`,
  `CREATE TABLE _authors (
     tbl TEXT NOT NULL, row_key TEXT NOT NULL, version INTEGER NOT NULL,
     by_kind TEXT NOT NULL, by_name TEXT NOT NULL, PRIMARY KEY (tbl, row_key))`,
];

/** A trigger condition: the workout a child row (`r`: NEW or OLD) belongs to is finished. */
const finished = (r: 'NEW' | 'OLD') => `(SELECT w.ended_at FROM workouts w WHERE w.owner_id = ${r}.owner_id AND w.id = ${r}.workout_id) IS NOT NULL`;
/** Child tables of a workout. */
const WORKOUT_CHILDREN = AGGREGATES.workout.children;

/**
 * Phone-only tables (never synced): the per-exercise stats cache and the exercises whose history
 * changed since (kept by triggers, so every way a workout is written marks its exercises), the
 * revision of the finished workouts (`finished_rev`, bumped by triggers for every write that touches
 * a finished workout: history, stats, medals and calendars read again on it, never on the running
 * workout's ticks), own exercises' meaning-search vectors, and editor drafts. The running workout is
 * rows too, so only finished workouts mark stats. A trigger's statements run under the conflict rule
 * of the statement that fired it (an upsert's ON CONFLICT turns OR IGNORE into ABORT), so each
 * inserts only what isn't marked yet.
 */
export const LOCAL_DDL: readonly string[] = [
  `CREATE TABLE exercise_stats (exercise_id TEXT PRIMARY KEY NOT NULL, input_key TEXT NOT NULL, summary TEXT NOT NULL)`,
  `CREATE TABLE stats_dirty (exercise_id TEXT PRIMARY KEY NOT NULL)`,
  `CREATE TABLE finished_rev (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL)`,
  `INSERT INTO finished_rev (id, n) VALUES (1, 0)`,
  ...WORKOUT_CHILDREN.flatMap((t) =>
    (['INSERT', 'UPDATE', 'DELETE'] as const).map((op) => {
      const r = op === 'DELETE' ? 'OLD' : 'NEW';
      return `CREATE TRIGGER ${t}_finished_${op.toLowerCase()} AFTER ${op} ON ${t} WHEN ${finished(r)} BEGIN UPDATE finished_rev SET n = n + 1; END`;
    }),
  ),
  `CREATE TRIGGER workouts_finished_insert AFTER INSERT ON workouts WHEN NEW.ended_at IS NOT NULL BEGIN UPDATE finished_rev SET n = n + 1; END`,
  `CREATE TRIGGER workouts_finished_update AFTER UPDATE ON workouts WHEN OLD.ended_at IS NOT NULL OR NEW.ended_at IS NOT NULL BEGIN UPDATE finished_rev SET n = n + 1; END`,
  `CREATE TRIGGER workouts_finished_delete AFTER DELETE ON workouts WHEN OLD.ended_at IS NOT NULL BEGIN UPDATE finished_rev SET n = n + 1; END`,
  `CREATE TRIGGER workout_exercises_stats_insert AFTER INSERT ON workout_exercises WHEN ${finished('NEW')} BEGIN
     INSERT INTO stats_dirty (exercise_id) SELECT NEW.exercise_id WHERE NEW.exercise_id NOT IN (SELECT exercise_id FROM stats_dirty);
   END`,
  `CREATE TRIGGER workout_exercises_stats_update AFTER UPDATE ON workout_exercises WHEN ${finished('NEW')} BEGIN
     INSERT INTO stats_dirty (exercise_id) SELECT x FROM (SELECT OLD.exercise_id AS x UNION SELECT NEW.exercise_id)
       WHERE x NOT IN (SELECT exercise_id FROM stats_dirty);
   END`,
  `CREATE TRIGGER workout_exercises_stats_delete AFTER DELETE ON workout_exercises WHEN ${finished('OLD')} BEGIN
     INSERT INTO stats_dirty (exercise_id) SELECT OLD.exercise_id WHERE OLD.exercise_id NOT IN (SELECT exercise_id FROM stats_dirty);
   END`,
  ...(['INSERT', 'UPDATE', 'DELETE'] as const).map(
    (op) => `CREATE TRIGGER workout_sets_stats_${op.toLowerCase()} AFTER ${op} ON workout_sets WHEN ${finished(op === 'DELETE' ? 'OLD' : 'NEW')} BEGIN
     INSERT INTO stats_dirty (exercise_id) SELECT DISTINCT e.exercise_id FROM workout_exercises e
       WHERE e.owner_id = ${op === 'DELETE' ? 'OLD' : 'NEW'}.owner_id AND e.id = ${op === 'DELETE' ? 'OLD' : 'NEW'}.workout_exercise_id
         AND e.exercise_id NOT IN (SELECT exercise_id FROM stats_dirty);
   END`,
  ),
  `CREATE TRIGGER workouts_stats_update AFTER UPDATE OF started_at, ended_at, body_mass_kg ON workouts WHEN OLD.ended_at IS NOT NULL OR NEW.ended_at IS NOT NULL BEGIN
     INSERT INTO stats_dirty (exercise_id) SELECT DISTINCT e.exercise_id FROM workout_exercises e
       WHERE e.owner_id = NEW.owner_id AND e.workout_id = NEW.id AND e.exercise_id NOT IN (SELECT exercise_id FROM stats_dirty);
   END`,
  `CREATE TABLE exercise_vectors (exercise_id TEXT PRIMARY KEY NOT NULL, model TEXT NOT NULL, text_hash TEXT NOT NULL, vector TEXT NOT NULL)`,
  // The user's own foods' MiniLM vectors, made on this phone (lifestyle 2.5 layer 2): a cache, never synced.
  `CREATE TABLE food_vectors (food_id TEXT PRIMARY KEY NOT NULL, model TEXT NOT NULL, text_hash TEXT NOT NULL, vector TEXT NOT NULL)`,
  `CREATE TABLE drafts (kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, id))`,
];

export const LOCAL_TABLES = ['exercise_stats', 'stats_dirty', 'finished_rev', 'exercise_vectors', 'food_vectors', 'drafts'] as const;

/** Changes whenever the engine's or the phone-only tables' layout does. */
function layoutHash(ddl: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of ddl.join('\n')) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16);
}
export const ENGINE_SCHEMA_HASH = layoutHash(ENGINE_DDL);
const LOCAL_SCHEMA_HASH = layoutHash(LOCAL_DDL);

const meta = (sql: SqlDb, key: string) => sql.getFirstSync<{ value: string | null }>('SELECT value FROM _meta WHERE key = ?', key)?.value ?? null;
const setMeta = (sql: SqlDb, key: string, value: string | null) =>
  value == null ? sql.runSync('DELETE FROM _meta WHERE key = ?', key) : sql.runSync('INSERT INTO _meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);

function dropAll(sql: SqlDb) {
  const objects = sql.getAllSync<{ type: string; name: string }>(`SELECT type, name FROM main.sqlite_master WHERE type IN ('table', 'trigger') AND name NOT LIKE 'sqlite_%'`);
  for (const o of objects.filter((x) => x.type === 'trigger')) sql.execSync(`DROP TRIGGER IF EXISTS main."${o.name}"`);
  for (const o of objects.filter((x) => x.type === 'table')) sql.execSync(`DROP TABLE IF EXISTS main."${o.name}"`);
}

const LOCAL = new Set<string>(LOCAL_TABLES);
/** The mirror's tables in the file, whichever version made them. */
const mirrorTables = (sql: SqlDb) =>
  sql
    .getAllSync<{ name: string }>(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*'`)
    .map((x) => x.name)
    .filter((x) => !LOCAL.has(x));

/** Drops these mirror tables and the caches computed from them. `keepDrafts` leaves what only this phone holds (unsaved edits, the health store's link). */
function dropMirror(sql: SqlDb, tables: readonly string[], keepDrafts: boolean) {
  dropSnapshotStaging(sql);
  for (const t of [...LOCAL_TABLES.filter((x) => !keepDrafts || x !== 'drafts'), ...tables]) sql.execSync(`DROP TABLE IF EXISTS main."${t}"`);
}

// ── snapshot staging (build spec §5.4) ─────────────────────────────────────────────────────────

/**
 * The table a snapshot fills for a mirror table: the stored columns and the key, nothing else (the
 * mirror's constraints hold at the swap). The mirror keeps showing its rows while pages download; the
 * swap replaces them in one transaction (engine.ts snapshot).
 */
export const stagingTable = (t: string) => `_snap_${t}`;

/** Empty staging tables for every mirror table (an interrupted snapshot's leftovers go). */
export function createSnapshotStaging(sql: SqlDb): void {
  dropSnapshotStaging(sql);
  for (const t of MIRROR_TABLES)
    sql.execSync(`CREATE TABLE "${stagingTable(t)}" (${storableColumns(t).map((c) => `"${c}"`).join(', ')}, PRIMARY KEY (${keyColumns(t).map((c) => `"${c}"`).join(', ')}))`);
}

export function dropSnapshotStaging(sql: SqlDb): void {
  for (const { name } of sql.getAllSync<{ name: string }>(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name GLOB '_snap_*'`)) sql.execSync(`DROP TABLE main."${name}"`);
}

/**
 * Makes the file what this build expects. Foreign keys are switched on (they are per connection and
 * can't change inside a transaction). A file with no cursor, or with rows an update carried over
 * (`carried`), takes a snapshot at its next sync.
 */
export function prepareUserDb(sql: SqlDb): void {
  try {
    prepare(sql, true);
  } catch (e) {
    if (!(e instanceof NotCarried)) throw e;
    // The rows wouldn't move (a full phone, a file no version should have left): the server has them, and what wasn't
    // sent stays in the queue, so the new mirror starts empty and the next sync fills it. Never an app that won't open.
    console.warn('[sync] the rows could not be carried over', e.cause);
    prepare(sql, false);
  }
}

/** An update that was moving rows failed, whichever statement it was: a full phone may say so only at COMMIT. */
class NotCarried extends Error {}

/** `carry`: move an older mirror's rows into the new one. */
function prepare(sql: SqlDb, carry: boolean): void {
  sql.execSync('PRAGMA foreign_keys = OFF');
  const hasMeta = sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM main.sqlite_master WHERE type = 'table' AND name = '_meta'`)!.n > 0;
  const engineOk = hasMeta && meta(sql, 'engine_hash') === ENGINE_SCHEMA_HASH;
  let moving = false;
  sql.execSync('BEGIN');
  try {
    if (!engineOk) {
      dropAll(sql);
      for (const s of ENGINE_DDL) sql.execSync(s);
      setMeta(sql, 'engine_hash', ENGINE_SCHEMA_HASH);
    }
    if (meta(sql, 'mirror_hash') !== MIRROR_SCHEMA_HASH || meta(sql, 'local_hash') !== LOCAL_SCHEMA_HASH) {
      // The unsent commands stay, in this version's words (pushing needs only their input); what they showed on the old mirror goes.
      const keepDrafts = meta(sql, 'local_hash') === LOCAL_SCHEMA_HASH;
      const before = mirrorTables(sql);
      moving = carry && before.length > 0;
      if (moving) setAside(sql, before);
      dropMirror(sql, before, keepDrafts);
      for (const t of ['_shadow', '_pending_writes', '_undo', '_changes', '_authors']) sql.execSync(`DELETE FROM ${t}`);
      for (const s of [...MIRROR_DDL, ...LOCAL_DDL.filter((d) => !keepDrafts || !d.startsWith('CREATE TABLE drafts '))]) sql.execSync(s);
      setMeta(sql, 'mirror_hash', MIRROR_SCHEMA_HASH);
      setMeta(sql, 'local_hash', LOCAL_SCHEMA_HASH);
      if (moving) carryOver(sql);
      // The rows are as of the cursor, but the server's own version of the new tables is still to come.
      if (!carry) setMeta(sql, 'cursor', null);
      else if (meta(sql, 'cursor') != null) setMeta(sql, 'carried', '1');
      // What each waiting command wrote went with the overlay, so a new one can no longer tell whether it may merge into it.
      sql.execSync('UPDATE _pending SET coalesce_key = NULL');
      upgradeOutbox(sql, () => {
        const id = Number(meta(sql, 'mutation_id') ?? 0) + 1;
        setMeta(sql, 'mutation_id', String(id));
        return id;
      });
    }
    sql.execSync('COMMIT');
  } catch (e) {
    try {
      sql.execSync('ROLLBACK');
    } catch {
      // SQLite has rolled back already (a full disk does that).
    }
    throw moving ? new NotCarried('the rows could not be moved', { cause: e }) : e;
  } finally {
    sql.execSync('PRAGMA foreign_keys = ON');
  }
}

export { meta as readMeta, setMeta as writeMeta };
