// The slice of expo-sqlite's sync API our data layer uses, on Node's built-in SQLite, so the local
// database code (migrations, triggers, JSON queries) runs for real in unit tests.
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { createLocalDb, type LocalDb } from '../src/data/local';

type Param = string | number | null;
const flat = (params: unknown[]): Param[] =>
  (params.length === 1 && Array.isArray(params[0]) ? (params[0] as Param[]) : (params as Param[])).map((p) =>
    typeof p === 'boolean' ? Number(p) : (p as Param),
  );

export function nodeSqlite(): SQLiteDatabase {
  const db = new DatabaseSync(':memory:');
  const api = {
    execSync: (source: string) => db.exec(source),
    runSync: (source: string, ...params: unknown[]) => {
      const r = db.prepare(source).run(...flat(params));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getFirstSync: <T>(source: string, ...params: unknown[]) => (db.prepare(source).get(...flat(params)) ?? null) as T | null,
    getAllSync: <T>(source: string, ...params: unknown[]) => db.prepare(source).all(...flat(params)) as T[],
    // Like expo-sqlite: BEGIN, so a nested transaction fails here as it would on the phone.
    withTransactionSync: (task: () => void) => {
      db.exec('BEGIN');
      try {
        task();
        db.exec('COMMIT');
      } catch (e) {
        // Like expo-sqlite: a failing ROLLBACK (SQLite already rolled back) must not hide the real error.
        try {
          db.exec('ROLLBACK');
        } catch {}
        throw e;
      }
    },
  };
  return api as unknown as SQLiteDatabase;
}

export const testDb = (): LocalDb => createLocalDb(nodeSqlite());
