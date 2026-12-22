// expo-sqlite as its Android module behaves (node_modules/expo-sqlite/android/.../SQLiteModule.kt), on
// Node's built-in SQLite, so the real open path runs in tests with the native rules that broke it on
// the phone (smoke test, Dec 22):
// - one cached connection per path: an open of a path that is still open returns that connection
//   (reference counted, `openConnection`), unless the open asks for `useNewConnection`, which gets a
//   connection of its own (also cached, so it blocks a delete until it closes);
// - a close releases one reference and closes the connection at the last (`closeDatabaseIfNeeded`);
//   a closed connection throws on use ("Access to closed resource");
// - `deleteDatabase` refuses a path any cached connection has open (`DeleteDatabaseException`) and a
//   file that isn't there (`DatabaseNotFoundException`);
// - ATTACH is per connection, so attaching `cat` twice on the cached connection fails as SQLite says:
//   "database cat is already in use".
// `:memory:` is a path like any other: two plain opens of it share one database, as on the phone.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AsyncSqlDb, SqliteFiles, SqliteConnection, SqlValue } from '../src/data/sqlite';
import type { KvStore } from '../src/data/userFiles';

interface Connection {
  path: string;
  newConnection: boolean;
  db: DatabaseSync;
  refs: number;
  closed: boolean;
}

const params = (p: unknown[]): SqlValue[] => (p.length === 1 && Array.isArray(p[0]) ? (p[0] as SqlValue[]) : (p as SqlValue[]));

export interface FakeExpoSqlite extends SqliteFiles {
  /** Connections open now, by path relative to the directory (`:memory:` as is). */
  open(): { path: string; refs: number; newConnection: boolean }[];
  /** Opens, closes and deletes so far, in order: what a test asserts the app did. */
  log: string[];
  /** Makes the next statement matching `pattern` throw, once: a step that fails partway. */
  failNext(pattern: RegExp, message?: string): void;
  /** Makes the next close of `name` throw and leave the connection open, once (SQLite's close refused while statements are live). */
  failNextClose(name: string, message?: string): void;
  /** Closes everything, as the module's onDestroy does on a reload. */
  destroy(): void;
}

export function fakeExpoSqlite(directory: string): FakeExpoSqlite {
  mkdirSync(directory, { recursive: true });
  const cache: Connection[] = [];
  const log: string[] = [];
  const failures: { pattern: RegExp; message: string }[] = [];
  const pathOf = (name: string) => (name === ':memory:' ? name : join(directory, name));
  const short = (path: string) => (path === ':memory:' ? path : path.slice(directory.length + 1));

  const check = (source: string) => {
    const i = failures.findIndex((f) => f.pattern.test(source));
    if (i >= 0) throw new Error(failures.splice(i, 1)[0]!.message);
  };
  const use = (c: Connection) => {
    if (c.closed) throw new Error('Access to closed resource');
    return c.db;
  };

  const connect = (name: string, o: { useNewConnection?: boolean }): Connection => {
    const path = pathOf(name);
    const cached = o.useNewConnection ? undefined : cache.find((c) => c.path === path && !c.newConnection);
    if (cached) {
      cached.refs++;
      log.push(`reuse ${short(path)}`);
      return cached;
    }
    const c: Connection = { path, newConnection: !!o.useNewConnection, db: new DatabaseSync(path), refs: 1, closed: false };
    cache.push(c);
    log.push(`open ${short(path)}${o.useNewConnection ? ' (new connection)' : ''}`);
    return c;
  };
  const closeFailures: { path: string; message: string }[] = [];
  const release = (c: Connection) => {
    if (c.closed) throw new Error('Access to closed resource');
    const f = closeFailures.findIndex((x) => x.path === c.path);
    if (f >= 0) throw new Error(closeFailures.splice(f, 1)[0]!.message);
    if (--c.refs > 0) return;
    c.db.close();
    c.closed = true;
    cache.splice(cache.indexOf(c), 1);
    log.push(`close ${short(c.path)}`);
  };

  const syncHandle = (c: Connection): SqliteConnection => ({
    execSync: (source) => {
      check(source);
      use(c).exec(source);
    },
    runSync: (source, ...p) => {
      check(source);
      const r = use(c).prepare(source).run(...params(p));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getFirstSync: <T>(source: string, ...p: SqlValue[]) => {
      check(source);
      return (use(c).prepare(source).get(...params(p)) ?? null) as T | null;
    },
    getAllSync: <T>(source: string, ...p: SqlValue[]) => {
      check(source);
      return use(c).prepare(source).all(...params(p)) as T[];
    },
    closeSync: () => release(c),
  });
  // The async API runs each call on the module's thread; here a turn later, so callers really wait.
  const later = <T>(fn: () => T) => new Promise<T>((resolve, reject) => setImmediate(() => {
    try {
      resolve(fn());
    } catch (e) {
      reject(e);
    }
  }));
  const asyncHandle = (c: Connection): AsyncSqlDb => {
    const s = syncHandle(c);
    return {
      execAsync: (source) => later(() => s.execSync(source)),
      runAsync: (source, ...p) => later(() => s.runSync(source, ...p)),
      getFirstAsync: <T>(source: string, ...p: SqlValue[]) => later(() => s.getFirstSync<T>(source, ...p)),
      getAllAsync: <T>(source: string, ...p: SqlValue[]) => later(() => s.getAllSync<T>(source, ...p)),
      closeAsync: () => later(() => release(c)),
    };
  };

  return {
    directory,
    openSync: (name, o) => syncHandle(connect(name, o)),
    openAsync: (name, o) => later(() => asyncHandle(connect(name, o))),
    exists: async (name) => existsSync(pathOf(name)),
    deleteSync: (name) => {
      const path = pathOf(name);
      if (cache.some((c) => c.path === path)) throw new Error(`Unable to delete database '${path}' that is currently open. Close it prior to deletion.`);
      if (!existsSync(path)) throw new Error(`Database '${path}' not found`);
      for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(path + suffix, { force: true });
      log.push(`delete ${name}`);
    },
    open: () => cache.map((c) => ({ path: short(c.path), refs: c.refs, newConnection: c.newConnection })),
    log,
    failNext: (pattern, message = `fails on purpose: ${pattern}`) => void failures.push({ pattern, message }),
    failNextClose: (name, message = `unable to close ${name} (on purpose)`) => void closeFailures.push({ path: pathOf(name), message }),
    destroy: () => {
      for (const c of [...cache]) {
        c.refs = 1;
        release(c);
      }
    },
  };
}

/**
 * expo-sqlite/kv-store's SQLiteStorage over the fake: it opens its file lazily with a plain open, and
 * after `closeSync` the next call opens it again (Storage.ts), as on the phone.
 */
export function fakeKvStore(files: SqliteFiles, name: string): KvStore {
  let db: SqliteConnection | null = null;
  const get = () => {
    if (!db) {
      db = files.openSync(name, { useNewConnection: false });
      db.execSync('CREATE TABLE IF NOT EXISTS storage (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
    }
    return db;
  };
  const later = <T>(fn: () => T) => new Promise<T>((resolve, reject) => setImmediate(() => {
    try {
      resolve(fn());
    } catch (e) {
      reject(e);
    }
  }));
  return {
    getItem: (key) => later(() => get().getFirstSync<{ value: string }>('SELECT value FROM storage WHERE key = ?', key)?.value ?? null),
    setItem: (key, value) => later(() => void get().runSync('INSERT INTO storage (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value)),
    removeItem: (key) => later(() => void get().runSync('DELETE FROM storage WHERE key = ?', key)),
    closeSync: () => {
      db?.closeSync();
      db = null;
    },
  };
}
