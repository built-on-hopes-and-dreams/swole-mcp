import {
  bodyShareOf,
  columnsFromPick,
  droppedMetrics,
  customExerciseSchema,
  exercisePrefSchema,
  exerciseSchema,
  newUnitProblem,
  sharesFromPick,
  structuralSetTypes,
  type CategoryId,
  type CustomColumnsPick,
  type CustomExercise,
  type EquipmentId,
  type Exercise,
  type ExercisePref,
  type MovementPatternId,
  type MuscleAllocation,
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
  /** When your own exercise was last saved (by you or an agent); null for the catalogue's. */
  changedAt: string | null;
}

export interface CustomExerciseInput {
  /** Leave out to create. */
  id?: string;
  name: string;
  /** What each set records (any mix of columns) and how much body weight the move lifts. */
  columns: CustomColumnsPick;
  oneSideAtATime: boolean;
  primary: readonly string[];
  secondary: readonly string[];
  equipment: readonly EquipmentId[];
  description: string;
  /** Which joint moves and how (kept as it was when left out). */
  movementPattern?: MovementPatternId;
  /**
   * Exact muscle shares to save instead of the primary/secondary split: those of the catalogue
   * exercise the assistant matched (ADR 0027), used only while the user keeps its muscle choice.
   */
  muscles?: MuscleAllocation;
  /** The categories the user (or the assistant's fill) set; left out, what is logged decides them. */
  categories?: readonly CategoryId[];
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
  /** A copy of someone else's own exercise as one of the user's, with a new id (copying a friend's workout, S9). */
  adoptCustom: (source: CustomExercise) => CustomExercise;
  deleteCustom: (id: string) => void;
  setFavorite: (exerciseId: string, favorite: boolean) => void;
  /** Changes the user's settings for an exercise: only the fields given. */
  setPref: (exerciseId: string, patch: PrefPatch) => void;
}

export type PrefPatch = Partial<Pick<ExercisePref, 'favorite' | 'note' | 'units' | 'restSec'>>;

const TABLES: readonly Table[] = ['catalog_rows', 'exercises', 'exercise_prefs'];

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
    for (const e of opts.base.retired ?? []) byId.set(e.id, { ...e, custom: false, deleted: true, changedAt: null });
    for (const e of opts.base.exercises) byId.set(e.id, { ...e, custom: false, deleted: false, changedAt: null });
    for (const r of db.sql.getAllSync<{ doc: string; deleted: number }>('SELECT doc, deleted FROM catalog_rows')) {
      const doc = exerciseSchema.safeParse(JSON.parse(r.doc));
      if (doc.success) byId.set(doc.data.id, { ...doc.data, custom: false, deleted: r.deleted === 1, changedAt: null });
      else if (r.deleted === 1) {
        const id = (JSON.parse(r.doc) as { id?: string }).id;
        const old = id ? byId.get(id) : undefined;
        if (old) byId.set(old.id, { ...old, deleted: true });
      }
    }
    for (const r of db.sql.getAllSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM exercises')) {
      const doc = customExerciseSchema.safeParse(JSON.parse(r.doc));
      if (doc.success) byId.set(doc.data.id, { ...doc.data, custom: true, deleted: r.deleted_at != null, changedAt: doc.data.updatedAt });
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

  /** Stores one of the user's own exercises and queues it for sync. */
  const put = (doc: CustomExercise) => {
    db.write(() => {
      db.sql.runSync(
        `INSERT INTO exercises (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, NULL)
         ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
        doc.id,
        JSON.stringify(doc),
        doc.updatedAt,
      );
      enqueue(db, { entity: 'exercise', id: doc.id, op: 'upsert', doc, updatedAt: doc.updatedAt });
    });
    db.changed('exercises', 'outbox');
    db.afterCommit(opts.kick);
  };

  return {
    subscribe: (fn) => db.subscribe(TABLES, fn),
    version: () => db.version(TABLES),
    all: () => current().list,
    get: (id) => current().byId.get(id),
    facts: (id) => current().byId.get(id),
    prefs: () => current().prefs,

    saveCustom: (input) => {
      // A column the body choice can't keep is refused, never dropped without a word.
      const dropped = droppedMetrics(input.columns);
      if (dropped.length) throw new Error(`${dropped.join(', ')} can't be logged unless the exercise lifts your body weight`);
      const cols = columnsFromPick(input.columns);
      const old = input.id ? getOwn(input.id) : null;
      const t = now();
      // A column that still has a starting value keeps the old one (your usual reps); one that no
      // longer has one drops it (a hold's 30 s once reps are added).
      const defaults = { ...cols.defaults };
      for (const m of cols.metrics) if (cols.defaults[m] != null && old?.defaults[m] != null && old.metrics.includes(m)) defaults[m] = old.defaults[m];
      const doc = customExerciseSchema.parse({
        ...(old ?? {}),
        id: old?.id ?? opts.uuid(),
        name: input.name,
        muscles: input.muscles ?? sharesFromPick(input.primary, input.secondary),
        movementPattern: input.movementPattern ?? old?.movementPattern ?? 'other',
        // An exact share (a fork of a catalogue move) survives an edit that keeps the same choice.
        bodyFraction: old && bodyShareOf(old.bodyFraction) === input.columns.body ? old.bodyFraction : cols.bodyFraction,
        categories: input.categories ? [...input.categories] : cols.categories,
        equipment: [...input.equipment],
        metrics: cols.metrics,
        setTypes: structuralSetTypes(input.oneSideAtATime),
        defaults,
        description: input.description.trim(),
        updatedAt: t,
      });
      put(doc);
      return doc;
    },

    adoptCustom: (source) => {
      const doc = customExerciseSchema.parse({ ...source, id: opts.uuid(), imagePath: null, updatedAt: now() });
      put(doc);
      return doc;
    },

    deleteCustom: (id) => {
      const own = getOwn(id);
      if (!own) return;
      const t = now();
      db.write(() => {
        db.sql.runSync('UPDATE exercises SET deleted_at = ?, updated_at = ? WHERE id = ?', t, t, id);
        // The last doc goes along: if it was made offline, the server keeps it for old workouts.
        enqueue(db, { entity: 'exercise', id, op: 'delete', doc: own, updatedAt: t });
      });
      db.changed('exercises', 'outbox');
      db.afterCommit(opts.kick);
    },

    setFavorite: (exerciseId, favorite) => setPref(exerciseId, { favorite }),
    setPref: (exerciseId, patch) => setPref(exerciseId, patch),
  };

  function setPref(exerciseId: string, patch: PrefPatch) {
    const t = now();
    const was = current().prefs.get(exerciseId);
    // A newly picked unit must be one its column offers; one saved earlier is kept as it is.
    const bad = patch.units ? newUnitProblem(patch.units, was?.units) : null;
    if (bad) throw new Error(`${bad.unit} is not a unit for ${bad.metric}`);
    const doc = exercisePrefSchema.parse({ ...(was ?? { exerciseId }), ...patch, updatedAt: t });
    db.write(() => {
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
    db.afterCommit(opts.kick);
  }
}

/** The catalogue snapshot built into the app (scripts/catalog/build.ts). Read once, on first use. */
export function loadBundledCatalog(): CatalogBase {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./catalog-snapshot.json') as CatalogBase;
}
