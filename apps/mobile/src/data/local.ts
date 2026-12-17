import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * The user's local database (ADR 0008). Source of truth for everything the user creates.
 * Opened once per signed-in user by UserScope; no other code opens databases.
 *
 * Reads are synchronous (expo-sqlite sync API): a screen renders its data on the first frame.
 * Writers call `changed(table)`; `useLocal` re-reads only when a table it reads changed.
 */

/** Append-only. Each entry runs once, in order; `PRAGMA user_version` remembers where we are. */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE workouts (
     id TEXT PRIMARY KEY NOT NULL,
     started_at TEXT NOT NULL,
     ended_at TEXT,
     doc TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     deleted_at TEXT
   );
   CREATE INDEX workouts_started_at ON workouts (started_at DESC);
   CREATE TABLE outbox (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     entity TEXT NOT NULL,
     entity_id TEXT NOT NULL,
     op TEXT NOT NULL,
     doc TEXT,
     updated_at TEXT NOT NULL,
     attempts INTEGER NOT NULL DEFAULT 0,
     next_try_at INTEGER NOT NULL DEFAULT 0,
     last_error TEXT
   );
   CREATE TABLE active_workout (
     slot INTEGER PRIMARY KEY NOT NULL CHECK (slot = 1),
     doc TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Exercise library (ADR 0021).
  `CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
   -- Catalogue rows newer than the snapshot bundled with the app (GET /exercises?since=).
   CREATE TABLE catalog_rows (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
   -- The user's own exercises. Deleted ones keep their doc: old workouts still name them.
   CREATE TABLE exercises (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
   CREATE TABLE exercise_prefs (exercise_id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
   -- Cached per-exercise summaries (features/exercises/stats.ts). input_key = the exercise facts
   -- and body mass the summary was made with; a different key means it is stale.
   CREATE TABLE exercise_stats (exercise_id TEXT PRIMARY KEY NOT NULL, input_key TEXT NOT NULL, summary TEXT NOT NULL);
   -- Exercises whose workouts changed since their summary was made. Kept by triggers, so every
   -- way a workout is written (finish, sync pull, a future edit) marks its exercises.
   CREATE TABLE stats_dirty (exercise_id TEXT PRIMARY KEY NOT NULL);
   CREATE TRIGGER workouts_stats_insert AFTER INSERT ON workouts BEGIN
     INSERT OR IGNORE INTO stats_dirty (exercise_id)
       SELECT json_extract(e.value, '$.exerciseId') FROM json_each(NEW.doc, '$.exercises') e
       WHERE json_extract(e.value, '$.exerciseId') IS NOT NULL;
   END;
   CREATE TRIGGER workouts_stats_update AFTER UPDATE ON workouts BEGIN
     INSERT OR IGNORE INTO stats_dirty (exercise_id)
       SELECT json_extract(e.value, '$.exerciseId') FROM json_each(OLD.doc, '$.exercises') e
       WHERE json_extract(e.value, '$.exerciseId') IS NOT NULL
       UNION SELECT json_extract(e.value, '$.exerciseId') FROM json_each(NEW.doc, '$.exercises') e
       WHERE json_extract(e.value, '$.exerciseId') IS NOT NULL;
   END;
   CREATE TRIGGER workouts_stats_delete AFTER DELETE ON workouts BEGIN
     INSERT OR IGNORE INTO stats_dirty (exercise_id)
       SELECT json_extract(e.value, '$.exerciseId') FROM json_each(OLD.doc, '$.exercises') e
       WHERE json_extract(e.value, '$.exerciseId') IS NOT NULL;
   END;
   INSERT OR IGNORE INTO stats_dirty (exercise_id)
     SELECT DISTINCT json_extract(e.value, '$.exerciseId') FROM workouts w, json_each(w.doc, '$.exercises') e
     WHERE json_extract(e.value, '$.exerciseId') IS NOT NULL;`,
  // Workout templates (ADR 0023). Deleted ones keep their doc: workouts done from them still name them.
  `CREATE TABLE templates (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);`,
  // The stats triggers again, without OR IGNORE. SQLite runs a trigger's statements under the
  // conflict rule of the statement that fired it, so an upsert (ON CONFLICT DO UPDATE) re-saving a
  // workout turned the triggers' OR IGNORE into ABORT and failed on exercises already marked.
  // Each trigger now inserts only ids not yet marked, each once: nothing can conflict.
  `DROP TRIGGER workouts_stats_insert;
   DROP TRIGGER workouts_stats_update;
   DROP TRIGGER workouts_stats_delete;
   CREATE TRIGGER workouts_stats_insert AFTER INSERT ON workouts BEGIN
     INSERT INTO stats_dirty (exercise_id)
       SELECT DISTINCT ex FROM (SELECT json_extract(e.value, '$.exerciseId') AS ex FROM json_each(NEW.doc, '$.exercises') e)
       WHERE ex IS NOT NULL AND ex NOT IN (SELECT exercise_id FROM stats_dirty);
   END;
   CREATE TRIGGER workouts_stats_update AFTER UPDATE ON workouts BEGIN
     INSERT INTO stats_dirty (exercise_id)
       SELECT ex FROM (
         SELECT json_extract(e.value, '$.exerciseId') AS ex FROM json_each(OLD.doc, '$.exercises') e
         UNION SELECT json_extract(e.value, '$.exerciseId') FROM json_each(NEW.doc, '$.exercises') e
       ) WHERE ex IS NOT NULL AND ex NOT IN (SELECT exercise_id FROM stats_dirty);
   END;
   CREATE TRIGGER workouts_stats_delete AFTER DELETE ON workouts BEGIN
     INSERT INTO stats_dirty (exercise_id)
       SELECT DISTINCT ex FROM (SELECT json_extract(e.value, '$.exerciseId') AS ex FROM json_each(OLD.doc, '$.exercises') e)
       WHERE ex IS NOT NULL AND ex NOT IN (SELECT exercise_id FROM stats_dirty);
   END;`,
  // Workout routines (ADR 0025). Deleted ones keep their doc: workouts done for them still name them.
  `CREATE TABLE routines (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);`,
  // Meaning-search vectors (ADR 0027): own exercises embedded on this phone, and catalogue rows that
  // changed after the app was built, as the server sent them. Keyed to the model and the text they
  // were made from, so a renamed exercise or a new model is never matched with an old vector.
  `CREATE TABLE exercise_vectors (exercise_id TEXT PRIMARY KEY NOT NULL, model TEXT NOT NULL, text_hash TEXT NOT NULL, vector TEXT NOT NULL);`,
  // Shares (ADR 0029): the user's posts of a workout, an exercise or a set. Unsharing keeps a
  // tombstone until the server has it, like every synced record.
  `CREATE TABLE shares (id TEXT PRIMARY KEY NOT NULL, workout_id TEXT NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
   CREATE INDEX shares_workout ON shares (workout_id);`,
  // Instant sync (ADR 0030): the server pulls by change number now and refuses a timestamp cursor,
  // so the one this phone holds goes; the next pull starts from the beginning (last write wins).
  `DELETE FROM meta WHERE key = 'pull_cursor';`,
  // Live editors (ADR 0030): a template draft names the stored version it was copied from. A draft
  // kept by an older app has none: it takes the stored template's version now (null for a template
  // never saved), so the editor reads it strictly and follows changes from here on. A draft of a
  // saved template this phone no longer has, or holds only as deleted, is a new template again:
  // saving it brings it back.
  `UPDATE meta SET value = json_set(value,
     '$.baseVersion', (SELECT t.updated_at FROM templates t WHERE t.id = json_extract(meta.value, '$.id') AND t.deleted_at IS NULL AND NOT json_extract(meta.value, '$.isNew')),
     '$.isNew', json(CASE WHEN json_extract(value, '$.isNew') OR NOT EXISTS (SELECT 1 FROM templates t WHERE t.id = json_extract(meta.value, '$.id') AND t.deleted_at IS NULL) THEN 'true' ELSE 'false' END))
   WHERE key = 'template_draft' AND json_type(value, '$.baseVersion') IS NULL;`,
];

export type Table =
  | 'workouts'
  | 'outbox'
  | 'active_workout'
  | 'meta'
  | 'catalog_rows'
  | 'exercises'
  | 'exercise_prefs'
  | 'exercise_stats'
  | 'templates'
  | 'routines'
  | 'exercise_vectors'
  | 'shares';

export interface LocalDb {
  sql: SQLiteDatabase;
  /** Tell readers a table changed. Inside `write`, readers hear once the whole write has committed. */
  changed: (...tables: Table[]) => void;
  /**
   * Runs `task` in one transaction: all of it is saved, or none of it. Writes nest: a write inside
   * another joins it, so two stores' changes (a template update and the workout it came from) can
   * be made atomic by wrapping both. Readers are told of changes after the outermost commit, never
   * of a write that rolled back. Use this instead of `sql.withTransactionSync`, which can't nest.
   */
  write: <T>(task: () => T) => T;
  /** Runs `fn` once the write in progress commits (dropped if it rolls back); at once outside a write.
   *  For side effects that must not see, or announce, uncommitted rows: a sync push, a store update. */
  afterCommit: (fn: () => void) => void;
  subscribe: (tables: readonly Table[], fn: () => void) => () => void;
  version: (tables: readonly Table[]) => string;
}

/** Migrates `sql` and wraps it. Pure: tests pass an in-memory database (test/node-sqlite.ts). */
export function createLocalDb(sql: SQLiteDatabase): LocalDb {
  const { user_version: at } = sql.getFirstSync<{ user_version: number }>('PRAGMA user_version')!;
  MIGRATIONS.slice(at).forEach((m, i) =>
    sql.withTransactionSync(() => {
      sql.execSync(m);
      sql.execSync(`PRAGMA user_version = ${at + i + 1}`);
    }),
  );

  const versions = new Map<Table, number>();
  const listeners = new Map<Table, Set<() => void>>();
  // A listener or follow-up that throws must not make a committed write look failed, or skip the rest.
  const safely = (f: () => void) => {
    try {
      f();
    } catch (e) {
      console.error('[db] after-write callback failed:', e);
    }
  };
  const notify = (tables: Iterable<Table>) => {
    const fns = new Set<() => void>();
    for (const t of tables) {
      versions.set(t, (versions.get(t) ?? 0) + 1);
      listeners.get(t)?.forEach((f) => fns.add(f));
    }
    fns.forEach(safely);
  };
  // The write in progress: tables it changed and what runs after it commits; null when none is.
  let open: { tables: Set<Table>; after: (() => void)[]; depth: number } | null = null;
  return {
    sql,
    changed: (...tables) => {
      if (open) tables.forEach((t) => open!.tables.add(t));
      else notify(tables);
    },
    afterCommit: (fn) => {
      if (open) open.after.push(fn);
      else safely(fn);
    },
    write: <T,>(task: () => T): T => {
      if (open) {
        // Nested: a savepoint, so a failure the outer task catches undoes only this part.
        const w = open;
        const mark = `w${++w.depth}`;
        const tables = new Set(w.tables);
        const after = w.after.length;
        sql.execSync(`SAVEPOINT ${mark}`);
        try {
          const out = task();
          sql.execSync(`RELEASE ${mark}`);
          return out;
        } catch (e) {
          sql.execSync(`ROLLBACK TO ${mark}`);
          sql.execSync(`RELEASE ${mark}`);
          w.tables = tables;
          w.after.length = after;
          throw e;
        } finally {
          w.depth--;
        }
      }
      const mine = { tables: new Set<Table>(), after: [] as (() => void)[], depth: 0 };
      open = mine;
      let out!: T;
      try {
        sql.withTransactionSync(() => {
          out = task();
        });
      } finally {
        open = null;
      }
      notify(mine.tables);
      mine.after.forEach(safely);
      return out;
    },
    subscribe: (tables, fn) => {
      for (const t of tables) (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(fn);
      return () => tables.forEach((t) => listeners.get(t)?.delete(fn));
    },
    version: (tables) => tables.map((t) => versions.get(t) ?? 0).join('.'),
  };
}

