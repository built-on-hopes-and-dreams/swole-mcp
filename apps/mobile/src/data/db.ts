import { useMemo, useSyncExternalStore } from 'react';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { createLocalDb, type LocalDb, type Table } from './local';

export { createLocalDb, type LocalDb, type Table } from './local';

export function openLocalDb(userId: string): LocalDb {
  const sql = openDatabaseSync(`user-${userId}.data.db`);
  sql.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return createLocalDb(sql);
}

/** Read from the local db and re-render when any of `tables` changes. `read` must be cheap. */
export function useLocal<T>(db: LocalDb, tables: readonly Table[], read: (sql: SQLiteDatabase) => T, deps: readonly unknown[] = []): T {
  const key = tables.join(',');
  const subscribe = useMemo(() => (fn: () => void) => db.subscribe(tables, fn), [db, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useSyncExternalStore(subscribe, () => db.version(tables));
  return useMemo(() => read(db.sql), [db, version, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}
