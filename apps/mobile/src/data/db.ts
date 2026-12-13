import { useMemo, useSyncExternalStore } from 'react';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * The user's local database (ADR 0008). Source of truth for everything the user creates.
 * Opened once per signed-in user by UserScope; no other code opens databases.
 *
 * Reads are synchronous (expo-sqlite sync API): a screen renders its data on the first frame.
 * Writers call `changed(table)`; `useLocal` re-reads only when a table it reads changed.
 */

/** Append-only. Each entry runs once, in order; `PRAGMA user_version` remembers where we are. */
const MIGRATIONS: readonly string[] = [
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
];

export type Table = 'workouts' | 'outbox' | 'active_workout';

export interface LocalDb {
  sql: SQLiteDatabase;
  /** Tell readers a table changed (call after the transaction commits). */
  changed: (...tables: Table[]) => void;
  subscribe: (tables: readonly Table[], fn: () => void) => () => void;
  version: (tables: readonly Table[]) => string;
}

export function openLocalDb(userId: string): LocalDb {
  const sql = openDatabaseSync(`user-${userId}.data.db`);
  sql.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const { user_version: at } = sql.getFirstSync<{ user_version: number }>('PRAGMA user_version')!;
  MIGRATIONS.slice(at).forEach((m, i) =>
    sql.withTransactionSync(() => {
      sql.execSync(m);
      sql.execSync(`PRAGMA user_version = ${at + i + 1}`);
    }),
  );

  const versions = new Map<Table, number>();
  const listeners = new Map<Table, Set<() => void>>();
  return {
    sql,
    changed: (...tables) => {
      const fns = new Set<() => void>();
      for (const t of tables) {
        versions.set(t, (versions.get(t) ?? 0) + 1);
        listeners.get(t)?.forEach((f) => fns.add(f));
      }
      fns.forEach((f) => f());
    },
    subscribe: (tables, fn) => {
      for (const t of tables) (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(fn);
      return () => tables.forEach((t) => listeners.get(t)?.delete(fn));
    },
    version: (tables) => tables.map((t) => versions.get(t) ?? 0).join('.'),
  };
}

/** Read from the local db and re-render when any of `tables` changes. `read` must be cheap. */
export function useLocal<T>(db: LocalDb, tables: readonly Table[], read: (sql: SQLiteDatabase) => T, deps: readonly unknown[] = []): T {
  const key = tables.join(',');
  const subscribe = useMemo(() => (fn: () => void) => db.subscribe(tables, fn), [db, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useSyncExternalStore(subscribe, () => db.version(tables));
  return useMemo(() => read(db.sql), [db, version, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}
