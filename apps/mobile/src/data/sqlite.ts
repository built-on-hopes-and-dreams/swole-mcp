/**
 * The slice of expo-sqlite's synchronous API the data layer uses (`SQLiteDatabase` satisfies it), so
 * the engine runs unchanged on Node's built-in SQLite in tests (test/node-sqlite.ts). Reads are
 * synchronous: a screen renders its rows on the first frame.
 */
export type SqlValue = string | number | null | Uint8Array;

export interface SqlDb {
  execSync(source: string): void;
  runSync(source: string, ...params: SqlValue[]): { changes: number; lastInsertRowId: number };
  getFirstSync<T>(source: string, ...params: SqlValue[]): T | null;
  getAllSync<T>(source: string, ...params: SqlValue[]): T[];
}

/** A failure SQLite reported, as the handlers' error codes (a deferred FK fails at COMMIT). */
export function sqliteFailure(e: unknown): { code: 'not_found' | 'invalid' | 'conflict'; message: string } | null {
  const message = e instanceof Error ? e.message : String(e);
  if (/FOREIGN KEY constraint failed/i.test(message)) return { code: 'not_found', message: 'Something this change refers to no longer exists' };
  if (/UNIQUE constraint failed/i.test(message)) return { code: 'conflict', message: `That already exists (${message})` };
  if (/CHECK constraint failed|NOT NULL constraint failed/i.test(message)) return { code: 'invalid', message };
  return null;
}

/** A connection the caller opened and must close (expo-sqlite's `SQLiteDatabase`). */
export interface SqliteConnection extends SqlDb {
  closeSync(): void;
}

/** expo-sqlite's async API: each call runs on the module's own thread, so the JS thread is free meanwhile. */
export interface AsyncSqlDb {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: SqlValue[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(source: string, ...params: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: SqlValue[]): Promise<T[]>;
  closeAsync(): Promise<void>;
}

/**
 * The database files of the app's directory, as expo-sqlite opens and deletes them (data/open.ts on the
 * phone, test/fake-expo-sqlite.ts in tests, which keeps the native module's rules: a plain open of a
 * path still open returns that connection; `useNewConnection` gets one of its own; a delete refuses a
 * file any connection has open).
 */
export interface SqliteFiles {
  /** The directory the files are in (an absolute path, no file:// prefix). */
  directory: string;
  openSync(name: string, o: { useNewConnection: boolean }): SqliteConnection;
  openAsync(name: string, o: { useNewConnection: boolean }): Promise<AsyncSqlDb>;
  exists(name: string): Promise<boolean>;
  deleteSync(name: string): void;
}
