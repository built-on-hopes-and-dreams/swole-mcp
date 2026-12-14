import {
  CUSTOM_EXERCISE_KINDS,
  customExerciseSchema,
  exercisePrefSchema,
  exerciseSchema,
  sharesFromPick,
  structuralSetTypes,
  type CategoryId,
  type CustomExercise,
  type CustomExerciseKindId,
  type EquipmentId,
  type Exercise,
  type ExercisePref,
  type StatContext,
} from '@swole/shared';
import type { LocalDb, Table } from '../../data/local';
import { enqueue } from '../../data/outbox';
import { prepareCatalog, type CatalogBase } from '../../data/pull';

/**
 * Every exercise the user can pick (ADR 0021): the catalogue snapshot bundled with the app, the
 * catalogue rows pulled since, and the user's own exercises, merged in memory. Synchronous, so
 * workout screens never wait. Rebuilt only when one of its tables changes.
 */

export interface LibraryExercise extends Exercise {
  /** The user's own (made on a phone), not the catalogue's. */
  custom: boolean;
  /** Removed (own: deleted by the user; catalogue: retired). Still found by id for history. */
  deleted: boolean;
}

export interface CustomExerciseInput {
  /** Leave out to create. */
  id?: string;
  name: string;
  kind: CustomExerciseKindId;
  oneSideAtATime: boolean;
  primary: readonly string[];
  secondary: readonly string[];
  equipment: readonly EquipmentId[];
  description: string;
}

export interface ExerciseLibrary {
  subscribe: (fn: () => void) => () => void;
  /** Changes whenever what `all`, `get` or `prefs` return changes. */
  version: () => string;
  /** Exercises to pick from (not deleted), by name. */
  all: () => readonly LibraryExercise[];
  /** Any exercise by id, deleted ones included. */
  get: (id: string) => LibraryExercise | undefined;
  facts: StatContext['facts'];
  prefs: () => ReadonlyMap<string, ExercisePref>;
  saveCustom: (input: CustomExerciseInput) => CustomExercise;
  deleteCustom: (id: string) => void;
  setFavorite: (exerciseId: string, favorite: boolean) => void;
}

const TABLES: readonly Table[] = ['catalog_rows', 'exercises', 'exercise_prefs'];

const CATEGORY_OF_KIND: Record<CustomExerciseKindId, CategoryId[]> = {
  'weight-reps': ['strength'],
  'bodyweight-reps': ['strength', 'bodyweight'],
  reps: ['strength'],
  hold: ['isometric'],
  cardio: ['cardio'],
};

export function createExerciseLibrary(
  db: LocalDb,
  opts: { base: CatalogBase; uuid: () => string; kick: () => void; now?: () => string },
): ExerciseLibrary {
  const now = opts.now ?? (() => new Date().toISOString());
  prepareCatalog(db, opts.base);

  let cache: { key: string; byId: Map<string, LibraryExercise>; list: LibraryExercise[]; prefs: Map<string, ExercisePref> } | null = null;
  const current = () => {
    const key = db.version(TABLES);
    if (cache?.key === key) return cache;
    const byId = new Map<string, LibraryExercise>();
    for (const e of opts.base.retired ?? []) byId.set(e.id, { ...e, custom: false, deleted: true });
    for (const e of opts.base.exercises) byId.set(e.id, { ...e, custom: false, deleted: false });
    for (const r of db.sql.getAllSync<{ doc: string; deleted: number }>('SELECT doc, deleted FROM catalog_rows')) {
      const doc = exerciseSchema.safeParse(JSON.parse(r.doc));
      if (doc.success) byId.set(doc.data.id, { ...doc.data, custom: false, deleted: r.deleted === 1 });
      else if (r.deleted === 1) {
        const id = (JSON.parse(r.doc) as { id?: string }).id;
        const old = id ? byId.get(id) : undefined;
        if (old) byId.set(old.id, { ...old, deleted: true });
      }
    }
    for (const r of db.sql.getAllSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM exercises')) {
      const doc = customExerciseSchema.safeParse(JSON.parse(r.doc));
      if (doc.success) byId.set(doc.data.id, { ...doc.data, custom: true, deleted: r.deleted_at != null });
    }
    const list = [...byId.values()].filter((e) => !e.deleted).sort((a, b) => a.name.localeCompare(b.name));
    const prefs = new Map<string, ExercisePref>();
    for (const r of db.sql.getAllSync<{ doc: string }>('SELECT doc FROM exercise_prefs WHERE deleted_at IS NULL')) {
      const p = exercisePrefSchema.safeParse(JSON.parse(r.doc));
      if (p.success) prefs.set(p.data.exerciseId, p.data);
    }
    cache = { key, byId, list, prefs };
    return cache;
  };

  const getOwn = (id: string): CustomExercise | null => {
    const r = db.sql.getFirstSync<{ doc: string }>('SELECT doc FROM exercises WHERE id = ?', id);
    const doc = r ? customExerciseSchema.safeParse(JSON.parse(r.doc)) : null;
    return doc?.success ? doc.data : null;
  };

  return {
    subscribe: (fn) => db.subscribe(TABLES, fn),
    version: () => db.version(TABLES),
    all: () => current().list,
    get: (id) => current().byId.get(id),
    facts: (id) => current().byId.get(id),
    prefs: () => current().prefs,

    saveCustom: (input) => {
      const kind = CUSTOM_EXERCISE_KINDS.find((k) => k.id === input.kind)!;
      const old = input.id ? getOwn(input.id) : null;
      const t = now();
      const doc = customExerciseSchema.parse({
        ...(old ?? {}),
        id: old?.id ?? opts.uuid(),
        name: input.name,
        muscles: sharesFromPick(input.primary, input.secondary),
        bodyFraction: kind.bodyFraction,
        categories: CATEGORY_OF_KIND[kind.id],
        equipment: [...input.equipment],
        metrics: kind.metrics,
        setTypes: structuralSetTypes(input.oneSideAtATime),
        // A changed kind changes the columns, so its starting values follow.
        defaults: old && old.metrics.join() === kind.metrics.join() ? old.defaults : kind.defaults,
        description: input.description.trim(),
        updatedAt: t,
      });
      db.sql.withTransactionSync(() => {
        db.sql.runSync(
          `INSERT INTO exercises (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, NULL)
           ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
          doc.id,
          JSON.stringify(doc),
          t,
        );
        enqueue(db, { entity: 'exercise', id: doc.id, op: 'upsert', doc, updatedAt: t });
      });
      db.changed('exercises', 'outbox');
      opts.kick();
      return doc;
    },

    deleteCustom: (id) => {
      const own = getOwn(id);
      if (!own) return;
      const t = now();
      db.sql.withTransactionSync(() => {
        db.sql.runSync('UPDATE exercises SET deleted_at = ?, updated_at = ? WHERE id = ?', t, t, id);
        // The last doc goes along: if it was made offline, the server keeps it for old workouts.
        enqueue(db, { entity: 'exercise', id, op: 'delete', doc: own, updatedAt: t });
      });
      db.changed('exercises', 'outbox');
      opts.kick();
    },

    setFavorite: (exerciseId, favorite) => {
      const t = now();
      const doc = exercisePrefSchema.parse({ ...(current().prefs.get(exerciseId) ?? { exerciseId }), favorite, updatedAt: t });
      db.sql.withTransactionSync(() => {
        db.sql.runSync(
          `INSERT INTO exercise_prefs (exercise_id, doc, updated_at, deleted_at) VALUES (?, ?, ?, NULL)
           ON CONFLICT (exercise_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
          exerciseId,
          JSON.stringify(doc),
          t,
        );
        enqueue(db, { entity: 'exercise_pref', id: exerciseId, op: 'upsert', doc, updatedAt: t });
      });
      db.changed('exercise_prefs', 'outbox');
      opts.kick();
    },
  };
}

/** The catalogue snapshot built into the app (scripts/catalog/build.ts). Read once, on first use. */
export function loadBundledCatalog(): CatalogBase {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./catalog-snapshot.json') as CatalogBase;
}
