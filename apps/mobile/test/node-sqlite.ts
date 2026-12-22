// The slice of expo-sqlite's sync API the data layer uses (data/sqlite.ts), on Node's built-in SQLite,
// so the engine (mirror DDL, triggers, foreign keys, the attached catalogue) runs for real in tests.
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Exercise } from '@swole/shared';
import { bundledExerciseRelease, bundledRelease, prepareCatalogSync, type BundledVectors, type CatalogPack, type CatalogRelease } from '../src/data/catalog';
import { createEngine, type Engine, type SyncTransport } from '../src/data/engine';
import { prepareUserDb } from '../src/data/schema';
import type { SqlDb, SqlValue } from '../src/data/sqlite';

export function nodeSqlite(path = ':memory:'): SqlDb {
  const db = new DatabaseSync(path);
  return {
    execSync: (source) => db.exec(source),
    runSync: (source, ...params: SqlValue[]) => {
      const r = db.prepare(source).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getFirstSync: <T>(source: string, ...params: SqlValue[]) => (db.prepare(source).get(...params) ?? null) as T | null,
    getAllSync: <T>(source: string, ...params: SqlValue[]) => db.prepare(source).all(...params) as T[],
  };
}

/**
 * A phone with no server, for unit tests of code built on the engine: a fresh in-memory user database
 * with an in-memory device catalogue holding `catalog` (bundled releases), every server call failing as
 * offline unless `transport` answers it. Commands run, show and queue exactly as on a phone that has not synced yet.
 * `sql` opens an earlier engine's database again, as the app does after it was killed.
 */
export function testEngine(
  owner: string,
  o: { catalog?: readonly CatalogRelease[]; packs?: readonly CatalogPack[]; sql?: SqlDb } & EngineOptions = {},
): { engine: Engine; sql: SqlDb } {
  const sql = o.sql ?? nodeSqlite();
  if (!o.sql) sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  prepareUserDb(sql);
  prepareCatalogSync(sql, () => (o.catalog ?? []).map(bundledRelease), o.packs ?? []);
  return { engine: offlineEngine(sql, owner, o), sql };
}

interface EngineOptions {
  now?: () => Date;
  transport?: Partial<SyncTransport>;
  /** The engine's timers (no timer fires unless given); `log` hears what the engine logs. */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (t: unknown) => void;
  log?: (message: string, e?: unknown) => void;
}

/** The engine over a prepared file, every server call failing as offline unless `transport` answers it; no timers unless given. */
export function offlineEngine(sql: SqlDb, owner: string, o: EngineOptions = {}): Engine {
  const offline = () => Promise.reject(Object.assign(new Error('offline'), { status: 0 }));
  return createEngine({
    sql,
    owner,
    transport: { register: offline, push: offline, pull: offline, snapshot: offline, catalog: offline, ...o.transport },
    device: { id: randomUUID(), platform: 'android', name: 'Test phone', appVersion: '1.0.0' },
    uuid: randomUUID,
    now: o.now,
    setTimeout: o.setTimeout ?? (() => null),
    clearTimeout: o.clearTimeout ?? (() => {}),
    log: o.log ?? (() => {}),
  });
}

/** A catalogue of these exercises, as the bundled release `version` (for testEngine's `catalog`). */
export function catalogOf(exercises: readonly Exercise[], o: { version?: number; vectors?: BundledVectors['rows']; model?: string } = {}): CatalogRelease {
  const version = o.version ?? 1;
  return bundledExerciseRelease({ version, exercises }, o.vectors ? { model: o.model ?? 'test-model', version, rows: o.vectors } : null);
}
