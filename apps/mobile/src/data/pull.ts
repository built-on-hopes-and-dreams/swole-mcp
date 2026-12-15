import {
  EMBEDDING_MODEL,
  catalogVectorSchema,
  customExerciseSchema,
  exerciseSearchText,
  exercisePrefSchema,
  exerciseSchema,
  routineSchema,
  templateSchema,
  workoutSchema,
  type CatalogPullResponse,
  type Exercise,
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
 * Stores catalogue rows newer than what the device has. A row this app can't read is skipped.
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
      const parsed = exerciseSchema.safeParse(row.doc);
      const id = parsed.success ? parsed.data.id : (row.doc as { id?: unknown } | null)?.id;
      if (typeof id !== 'string') continue;
      if (!parsed.success && !row.deleted) continue;
      db.sql.runSync(
        `INSERT INTO catalog_rows (id, doc, deleted) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, deleted = excluded.deleted`,
        id,
        JSON.stringify(parsed.success ? parsed.data : row.doc),
        row.deleted ? 1 : 0,
      );
      const v = row.deleted || !parsed.success ? null : catalogVectorSchema.safeParse(row.vector).data;
      if (v && v.model === EMBEDDING_MODEL.id && v.textHash === textHash(exerciseSearchText(parsed.data!))) {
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
 * Applies the user's own records from another device, with the server's rule: the later
 * `updatedAt` wins. A local change not pushed yet stays if it is newer; its push makes it the
 * server's too. Returns the tables that changed (call db.changed with them).
 */
export function applyOwnRecords(db: LocalDb, records: readonly SyncRecord[], cursor: string | null): Table[] {
  const changed = new Set<Table>(['meta']);
  db.write(() => {
    for (const r of records) {
      const deletedAt = r.deleted ? r.updatedAt : null;
      if (r.entity === 'workout') {
        if (isLocalNewer(db, 'SELECT updated_at AS t FROM workouts WHERE id = ?', r.id, r.updatedAt)) continue;
        const w = workoutSchema.safeParse(r.doc);
        if (!w.success || w.data.id !== r.id) continue;
        db.sql.runSync(
          `INSERT INTO workouts (id, started_at, ended_at, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET started_at = excluded.started_at, ended_at = excluded.ended_at, doc = excluded.doc,
             updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          r.id,
          w.data.startedAt,
          w.data.endedAt,
          JSON.stringify(w.data),
          r.updatedAt,
          deletedAt,
        );
        changed.add('workouts');
      } else if (r.entity === 'exercise') {
        if (isLocalNewer(db, 'SELECT updated_at AS t FROM exercises WHERE id = ?', r.id, r.updatedAt)) continue;
        const e = customExerciseSchema.safeParse(r.doc);
        if (!e.success || e.data.id !== r.id) continue;
        db.sql.runSync(
          `INSERT INTO exercises (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          r.id,
          JSON.stringify(e.data),
          r.updatedAt,
          deletedAt,
        );
        changed.add('exercises');
      } else if (r.entity === 'exercise_pref') {
        if (isLocalNewer(db, 'SELECT updated_at AS t FROM exercise_prefs WHERE exercise_id = ?', r.id, r.updatedAt)) continue;
        const p = exercisePrefSchema.safeParse(r.doc);
        if (!p.success || p.data.exerciseId !== r.id) continue;
        db.sql.runSync(
          `INSERT INTO exercise_prefs (exercise_id, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (exercise_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          r.id,
          JSON.stringify(p.data),
          r.updatedAt,
          deletedAt,
        );
        changed.add('exercise_prefs');
      } else if (r.entity === 'template') {
        if (isLocalNewer(db, 'SELECT updated_at AS t FROM templates WHERE id = ?', r.id, r.updatedAt)) continue;
        const t = templateSchema.safeParse(r.doc);
        if (!t.success || t.data.id !== r.id) continue;
        db.sql.runSync(
          `INSERT INTO templates (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          r.id,
          JSON.stringify(t.data),
          r.updatedAt,
          deletedAt,
        );
        changed.add('templates');
      } else if (r.entity === 'routine') {
        if (isLocalNewer(db, 'SELECT updated_at AS t FROM routines WHERE id = ?', r.id, r.updatedAt)) continue;
        const x = routineSchema.safeParse(r.doc);
        if (!x.success || x.data.id !== r.id) continue;
        db.sql.runSync(
          `INSERT INTO routines (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          r.id,
          JSON.stringify(x.data),
          r.updatedAt,
          deletedAt,
        );
        changed.add('routines');
      }
    }
    if (cursor) setMeta(db, 'pull_cursor', cursor);
  });
  return [...changed];
}

function isLocalNewer(db: LocalDb, query: string, id: string, remoteAt: string): boolean {
  const local = db.sql.getFirstSync<{ t: string }>(query, id)?.t;
  return local != null && Date.parse(local) > Date.parse(remoteAt);
}
