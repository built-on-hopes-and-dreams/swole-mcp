/**
 * Opens one user's files (ADR 0058): `user-<id>.rel.db` with the device catalogue attached as `cat`,
 * brought to this build's layout, the engine over it, and the query cache's key-value file
 * `user-<id>.db`. Only the user data host (data/userData.ts) calls this, once per open of a user's
 * data; everything it opened is closed by `close`, or by itself when a step fails.
 *
 * The user's file gets a connection of its own (`useNewConnection`): expo-sqlite otherwise hands a
 * second open of a path its cached connection, the catalogue already attached, and the attach fails
 * ("database cat is already in use"). The host is the file's only opener, so it never wants a
 * connection someone else opened.
 *
 * The catalogue must be made already (data/deviceCatalog.ts, before sign-in): opening a user's file
 * does no catalogue work, so it takes milliseconds.
 */
import { catalogReady } from './catalog';
import type { Engine } from './engine';
import { prepareUserDb } from './schema';
import type { SqlDb, SqliteFiles } from './sqlite';

/** The query cache's key-value file (expo-sqlite/kv-store's SQLiteStorage), as the persister uses it. */
export interface KvStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  closeSync(): void;
}

/** A user's open files. */
export interface UserFiles {
  userId: string;
  engine: Engine;
  /** The query cache's file. */
  storage: KvStore;
  /**
   * Stops the engine and waits for the work under way (engine.stop), then closes the cache's file and
   * the user's file. Once: later calls get the same promise.
   */
  close(): Promise<void>;
}

export const userFileNames = (userId: string) => ({ data: `user-${userId}.rel.db`, cache: `user-${userId}.db` });
export const CATALOG_FILE = 'catalog.db';

export function openUserFiles(
  userId: string,
  deps: {
    files: SqliteFiles;
    /** The query cache's store over its file name (expo-sqlite/kv-store on the phone). */
    kv: (name: string) => KvStore;
    /** The engine over the prepared file. */
    engine: (sql: SqlDb, userId: string) => Engine;
  },
): UserFiles {
  const names = userFileNames(userId);
  const sql = deps.files.openSync(names.data, { useNewConnection: true });
  let engine: Engine | null = null;
  let storage: KvStore | null = null;
  /** Closes what was opened, in the reverse order; every close is tried, and the first failure is thrown after. */
  const closeOpened = () => {
    const failures: unknown[] = [];
    for (const close of [() => storage?.closeSync(), () => sql.closeSync()]) {
      try {
        close();
      } catch (e) {
        failures.push(e);
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, "Closing the user's files failed");
  };
  try {
    sql.execSync('PRAGMA journal_mode = WAL');
    sql.execSync(`ATTACH DATABASE '${`${deps.files.directory}/${CATALOG_FILE}`.replace(/'/g, "''")}' AS cat`);
    prepareUserDb(sql);
    if (!catalogReady(sql)) throw new Error('The device catalogue is not made yet: user data opens only after it (data/deviceCatalog.ts)');
    storage = deps.kv(names.cache);
    // Last: nothing after it can fail, so a failed open never leaves an engine to stop.
    engine = deps.engine(sql, userId);
  } catch (e) {
    try {
      closeOpened();
    } catch (c) {
      throw new AggregateError([e, c], "Opening the user's data failed, and closing what it had opened failed too");
    }
    throw e;
  }
  let closing: Promise<void> | null = null;
  const opened = engine;
  return {
    userId,
    engine: opened,
    storage,
    close: () =>
      (closing ??= (async () => {
        await opened.stop();
        closeOpened();
      })()),
  };
}
