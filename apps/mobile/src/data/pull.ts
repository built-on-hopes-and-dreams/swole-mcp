import type { z } from 'zod';
import {
  EMBEDDING_MODEL,
  SYNC_ENTITIES,
  catalogVectorSchema,
  exerciseSearchText,
  exerciseSchema,
  syncIdOf,
  type CatalogPullResponse,
  type Exercise,
  type SyncEntity,
  type SyncPullResponse,
  type SyncRecord,
  textHash,
} from '@swole/shared';
import type { LocalDb, Table } from './local';

/**
 * Server → device (ADR 0008, 0021). Pure: sync.ts fetches, these apply. Every apply runs in one
 * transaction with the cursor it came with, so a killed app never skips or half-applies a page.
 */

export interface CatalogBase {
  version: number;
  exercises: readonly Exercise[];
  /** Left the catalogue in an earlier version: kept, as deleted, so old workouts still name them. */
  retired?: readonly Exercise[];
}

export const getMeta = (db: LocalDb, key: string): string | null =>
  db.sql.getFirstSync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value ?? null;
export const setMeta = (db: LocalDb, key: string, value: string) =>
  db.sql.runSync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);

/**
 * Line the stored catalogue up with the snapshot this app was built with. Rows pulled on top of
 * another snapshot are dropped (a newer app's snapshot already holds them); the next pull asks
 * for what changed after this snapshot.
 */
export function prepareCatalog(db: LocalDb, base: CatalogBase) {
  if (getMeta(db, 'catalog_base') === String(base.version)) return;
  db.write(() => {
    db.sql.runSync('DELETE FROM catalog_rows');
    setMeta(db, 'catalog_base', String(base.version));
    setMeta(db, 'catalog_version', String(base.version));
  });
  db.changed('catalog_rows', 'meta');
}

/** The catalogue version to ask the server for changes after; null before prepareCatalog. */
export const catalogSince = (db: LocalDb): number | null => {
  const v = getMeta(db, 'catalog_version');
  return v == null ? null : Number(v);
};

/**
 * Stores catalogue rows newer than what the device has. A row this app can't read throws: nothing
 * of the page is kept and the pull fails, so a schema change can never drop rows quietly (ADR 0031).
 * A row's meaning-search vector (made on the server with the phone's own model) is kept when it
 * was made from this very text, so a row changed after the app was built is found by meaning at
 * once; the app's bundled pack only knows the rows of its own snapshot (ADR 0027).
 */
export function applyCatalogPull(db: LocalDb, res: CatalogPullResponse): boolean {
  const since = catalogSince(db) ?? 0;
  if (res.version <= since && res.exercises.length === 0) return false;
  let vectors = false;
  db.write(() => {
    for (const row of res.exercises) {
      const doc = exerciseSchema.parse(row.doc);
      const id = doc.id;
      db.sql.runSync(
        `INSERT INTO catalog_rows (id, doc, deleted) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, deleted = excluded.deleted`,
        id,
        JSON.stringify(doc),
        row.deleted ? 1 : 0,
      );
      const v = row.deleted || row.vector == null ? null : catalogVectorSchema.parse(row.vector);
      if (v && v.model === EMBEDDING_MODEL.id && v.textHash === textHash(exerciseSearchText(doc))) {
        db.sql.runSync(
          `INSERT INTO exercise_vectors (exercise_id, model, text_hash, vector) VALUES (?, ?, ?, ?)
           ON CONFLICT (exercise_id) DO UPDATE SET model = excluded.model, text_hash = excluded.text_hash, vector = excluded.vector`,
          id,
          v.model,
          v.textHash,
          JSON.stringify({ scale: v.scale, data: v.data }),
        );
        vectors = true;
      }
    }
    setMeta(db, 'catalog_version', String(Math.max(since, res.version)));
  });
  if (vectors) db.changed('catalog_rows', 'meta', 'exercise_vectors');
  else db.changed('catalog_rows', 'meta');
  return true;
}

/**
 * Where each synced entity lives on the phone: its table, its key column, and any column besides
 * the document that queries read (a workout's dates, a share's workout). One registry, so a new
 * synced entity is a row here, not another branch (ADR 0029 replaced the per-entity if-chain).
 */
const OWN_TABLES: { [E in SyncEntity]: { table: Table; key: string; columns?: (doc: SyncDoc<E>) => Record<string, string | null> } } = {
  workout: { table: 'workouts', key: 'id', columns: (w) => ({ started_at: w.startedAt, ended_at: w.endedAt }) },
  exercise: { table: 'exercises', key: 'id' },
  exercise_pref: { table: 'exercise_prefs', key: 'exercise_id' },
  template: { table: 'templates', key: 'id' },
  routine: { table: 'routines', key: 'id' },
  share: { table: 'shares', key: 'id', columns: (s) => ({ workout_id: s.workoutId }) },
};
type SyncDoc<E extends SyncEntity> = z.infer<(typeof SYNC_ENTITIES)[E]>;

/** Where a synced entity lives on the phone (for readers that work on any entity). */
export const ownTableOf = (entity: SyncEntity): Table => OWN_TABLES[entity].table;

/**
 * The stored version of one of the user's records: its row `updated_at` (last write wins, so a
 * change from anywhere takes a new one) and whether it is deleted. Null when the phone has none.
 * Editors compare it with the version they copied (ADR 0030).
 */
export function ownRowVersion(db: LocalDb, entity: SyncEntity, id: string): { version: string; deleted: boolean } | null {
  const spec = OWN_TABLES[entity];
  const r = db.sql.getFirstSync<{ t: string; d: string | null }>(`SELECT updated_at AS t, deleted_at AS d FROM ${spec.table} WHERE ${spec.key} = ?`, id);
  return r ? { version: r.t, deleted: r.d != null } : null;
}

/** The stored version of a record that must be on the phone (one just read or saved). Throws when it isn't. */
export function storedVersion(db: LocalDb, entity: SyncEntity, id: string): string {
  const v = ownRowVersion(db, entity, id);
  if (!v) throw new Error(`[sync] ${entity} ${id} is not stored on this phone`);
  return v.version;
}

/**
 * Applies the user's own records from another device, with the server's rule: the later
 * `updatedAt` wins. A local change not pushed yet stays if it is newer; its push makes it the
 * server's too. A record the phone already holds at the same `updatedAt` is that same version
 * (every server-side change takes a new stamp), so it is left alone: the echo of the phone's own
 * push changes nothing and redraws nothing. A record this app can't read throws: the page is not
 * kept and the pull fails, so nothing is dropped quietly (ADR 0031). Returns the tables that
 * changed (call db.changed with them).
 */
export function applyOwnRecords(
  db: LocalDb,
  records: readonly SyncRecord[],
  cursor: string | null,
  /** Each record stored (its document as parsed and stored), with the document it replaced (null for none or a deleted one), once the write has committed. */
  onApplied: (record: SyncRecord, before: unknown) => void,
): Table[] {
  const changed = new Set<Table>(['meta']);
  const applied: [SyncRecord, unknown][] = [];
  db.write(() => {
    for (const r of records) {
      const spec = OWN_TABLES[r.entity];
      const local = db.sql.getFirstSync<{ t: string; doc: string; d: string | null }>(`SELECT updated_at AS t, doc, deleted_at AS d FROM ${spec.table} WHERE ${spec.key} = ?`, r.id);
      if (local && Date.parse(local.t) >= Date.parse(r.updatedAt)) continue;
      const doc = SYNC_ENTITIES[r.entity].parse(r.doc);
      const docId = syncIdOf(r.entity, doc as { id?: string; exerciseId?: string });
      if (docId !== r.id) throw new Error(`[sync] pulled ${r.entity} ${r.id} holds the document of ${String(docId)}`);
      const extra = (spec.columns as ((d: unknown) => Record<string, string | null>) | undefined)?.(doc) ?? {};
      const cols = [spec.key, ...Object.keys(extra), 'doc', 'updated_at', 'deleted_at'];
      const values = [r.id, ...Object.values(extra), JSON.stringify(doc), r.updatedAt, r.deleted ? r.updatedAt : null];
      db.sql.runSync(
        `INSERT INTO ${spec.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
         ON CONFLICT (${spec.key}) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}`,
        ...values,
      );
      changed.add(spec.table);
      applied.push([{ ...r, doc }, local && local.d == null ? (JSON.parse(local.doc) as unknown) : null]);
    }
    if (cursor) setMeta(db, 'pull_cursor', cursor);
  });
  db.afterCommit(() => applied.forEach(([r, before]) => onApplied(r, before)));
  return [...changed];
}

/** Pages one run of the user's own pull goes through at most; the next run carries on. */
const PULL_PAGES = 50;

/**
 * One run of the user's own pull: pages from the stored cursor until the server has no more.
 * A first pull (a new phone, or after the cursor was reset) brings every record the user has,
 * agents' old work included. Those are not edits happening now, so they reach `onApplied` as
 * quiet: they end any "is editing" but light nothing.
 * It is marked done by its own key (an account with nothing synced keeps no cursor), and only
 * once it has caught up: a first pull longer than one run goes on as a first pull.
 */
export async function pullOwn(
  db: LocalDb,
  page: (cursor: string | null) => Promise<SyncPullResponse>,
  onApplied: (record: SyncRecord, before: unknown, quiet: boolean) => void,
): Promise<void> {
  const first = getMeta(db, 'first_pull_done') == null;
  const applied = (record: SyncRecord, before: unknown) => onApplied(record, before, first);
  let more = true;
  for (let n = 0; n < PULL_PAGES && more; n++) {
    const res = await page(getMeta(db, 'pull_cursor'));
    db.changed(...applyOwnRecords(db, res.records, res.cursor, applied));
    more = res.more;
  }
  if (first && !more) db.write(() => setMeta(db, 'first_pull_done', '1'));
}
