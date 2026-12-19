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
