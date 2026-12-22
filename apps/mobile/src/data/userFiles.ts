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

/**
 * Closing a user's files failed (`errors` says why, an engine stop's failure first): a connection may
 * still be open, so the host opens nothing more for this user until the app restarts (ADR 0058).
 */
export class FilesLeftOpenError extends AggregateError {
  constructor(errors: readonly unknown[], message: string) {
    super(errors, message);
    this.name = 'FilesLeftOpenError';
  }
}

/** A user's open files. */
export interface UserFiles {
  userId: string;
  engine: Engine;
  /** The query cache's file. */
  storage: KvStore;
  /**
   * Stops the engine and waits for the work under way (engine.stop), then closes the cache's file and
   * the user's file, even when the stop failed. Rejects with the stop's failure once both files closed,
   * or with FilesLeftOpenError when a file didn't close. Once: later calls get the same promise.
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
  /**
   * Closes what was opened, in the reverse order; every close is tried. Returns why each failed close
   * failed (none: everything is closed).
   */
  const closeOpened = (): unknown[] => {
    const failures: unknown[] = [];
    for (const close of [() => storage?.closeSync(), () => sql.closeSync()]) {
      try {
        close();
      } catch (e) {
        failures.push(e);
      }
    }
    return failures;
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
    const left = closeOpened();
    if (left.length) throw new FilesLeftOpenError([e, ...left], "Opening the user's data failed, and closing what it had opened failed too");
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
        let stopFailed: { error: unknown } | null = null;
        try {
          await opened.stop();
        } catch (error) {
          // The engine counts as stopped all the same (engine.stop): its file closes now.
          stopFailed = { error };
        }
        const left = closeOpened();
        if (left.length) throw new FilesLeftOpenError(stopFailed ? [stopFailed.error, ...left] : left, "Closing the user's files failed");
        if (stopFailed) throw stopFailed.error;
      })()),
  };
}
