import {
  CATALOGUE_ACCOUNT,
  countedSetTypes,
  setCountsOf,
  type CountedSets,
  aggregateTables,
  bodyShareOf,
  columnsFromPick,
  customExerciseSchema,
  droppedMetrics,
  exerciseEdits,
  exercisePrefSchema,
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
import type { Engine } from '../../data/engine';

/**
 * Every exercise the user can pick (ADR 0021): the device catalogue (`catalog.db`) and the user's own
 * exercises, read from their rows and merged in memory, with the user's settings per exercise.
 * Synchronous, so workout screens never wait. The catalogue is read again only for a new release, own
 * exercises and settings only when their tables change. Every change is a command (ADR 0048).
 */

export interface LibraryExercise extends Exercise {
  /** The user's own (made on a phone or by an agent), not the catalogue's. */
  custom: boolean;
  /** Removed (own: deleted; catalogue: retired). Still found by id for history. */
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
  /** The set types the user counts (ADR 0068): with `get`, what every total and record is worked out from. */
  counted: () => CountedSets;
  prefs: () => ReadonlyMap<string, ExercisePref>;
  /**
   * Creates or changes one of the user's own exercises: only the fields that changed since `base`
   * (the exercise as the form was filled from it; its stored state when left out) are sent.
   */
  saveCustom: (input: CustomExerciseInput, base?: CustomExercise | null) => Promise<LibraryExercise>;
  /** One of the user's own exercises as a stored document (deleted ones too), or null. */
  own: (id: string) => CustomExercise | null;
  /** A copy of someone else's own exercise as one of the user's, with a new id (copying a friend's workout, S9). */
  deleteCustom: (id: string) => Promise<void>;
  setFavorite: (exerciseId: string, favorite: boolean) => Promise<void>;
  /** Changes the user's settings for an exercise: only the fields given. Resolves once it shows on the phone. */
  setPref: (exerciseId: string, patch: PrefPatch) => Promise<void>;
}

export type PrefPatch = Partial<Pick<ExercisePref, 'favorite' | 'note' | 'units' | 'restSec' | 'progression' | 'timerId'>>;

const OWN_TABLES = aggregateTables('exercise');
const PREF_TABLES = aggregateTables('exercise_preference');
const COUNT_TABLES = ['set_type_counts'];
export const LIBRARY_TABLES: readonly string[] = [...OWN_TABLES, ...PREF_TABLES, ...COUNT_TABLES];

/**
 * The stored form of what the exercise form saves (the form's rules): a column that still has a
 * starting value keeps the old one (your usual reps), one that no longer has one drops it; an exact
 * body share (a fork of a catalogue move) survives an edit that keeps the same body choice.
 */
export function customFromForm(input: CustomExerciseInput, old: CustomExercise | null, id: string, now: string): CustomExercise {
  const dropped = droppedMetrics(input.columns);
  if (dropped.length) throw new Error(`${dropped.join(', ')} can't be logged unless the exercise lifts your body weight`);
  const cols = columnsFromPick(input.columns);
  const defaults = { ...cols.defaults };
  for (const m of cols.metrics) if (cols.defaults[m] != null && old?.defaults[m] != null && old.metrics.includes(m)) defaults[m] = old.defaults[m];
  return customExerciseSchema.parse({
    ...(old ?? {}),
    id,
    name: input.name,
    muscles: input.muscles ?? sharesFromPick(input.primary, input.secondary),
    movementPattern: input.movementPattern ?? old?.movementPattern ?? 'other',
    bodyFraction: old && bodyShareOf(old.bodyFraction) === input.columns.body ? old.bodyFraction : cols.bodyFraction,
    categories: input.categories ? [...input.categories] : cols.categories,
    equipment: [...input.equipment],
    metrics: cols.metrics,
    setTypes: structuralSetTypes(input.oneSideAtATime),
    defaults,
    description: input.description.trim(),
    updatedAt: now,
  });
}

export function createExerciseLibrary(engine: Engine, opts: { now?: () => string } = {}): ExerciseLibrary {
  const now = opts.now ?? (() => new Date().toISOString());
  const tables = [...LIBRARY_TABLES];

  let catalogue: { rev: number; list: LibraryExercise[] } | null = null;
  let own: { key: string; list: LibraryExercise[] } | null = null;
  let prefs: { key: string; map: Map<string, ExercisePref> } | null = null;
  let counts: { key: string; set: CountedSets } | null = null;
  let merged: { key: string; byId: Map<string, LibraryExercise>; list: LibraryExercise[] } | null = null;

  const readCatalogue = () => {
    const rev = engine.catalogRev('exercises');
    if (catalogue?.rev !== rev)
      catalogue = {
        rev,
        list: engine.aggregates('exercise', {}, [], { owner: CATALOGUE_ACCOUNT }).map(({ value, root }) => ({ ...value, custom: false, deleted: root.archived_at != null, changedAt: null })),
      };
    return catalogue;
  };
  const readOwn = () => {
    const key = engine.version(OWN_TABLES);
    if (own?.key !== key)
      own = {
        key,
        list: engine.aggregates('exercise', {}).map(({ value, root }) => ({ ...value, custom: true, deleted: root.archived_at != null, changedAt: value.updatedAt ?? null })),
      };
    return own;
  };
  const readPrefs = () => {
    const key = engine.version(PREF_TABLES);
    if (prefs?.key !== key) prefs = { key, map: new Map(engine.aggregates('exercise_preference', {}).map(({ value }) => [value.exerciseId, value])) };
    return prefs.map;
  };
  const readCounted = () => {
    const key = engine.version(COUNT_TABLES);
    if (counts?.key !== key) counts = { key, set: countedSetTypes(setCountsOf(engine.read('set_type_counts', {}))) };
    return counts.set;
  };
  const current = () => {
    const c = readCatalogue();
    const o = readOwn();
    const key = `${c.rev}|${o.key}`;
    if (merged?.key === key) return merged;
    const byId = new Map<string, LibraryExercise>();
    for (const e of c.list) byId.set(e.id, e);
    for (const e of o.list) byId.set(e.id, e);
    const list = [...byId.values()].filter((e) => !e.deleted).sort((a, b) => a.name.localeCompare(b.name));
    merged = { key, byId, list };
    return merged;
  };
  const ownDoc = (id: string): CustomExercise | null => {
    const e = current().byId.get(id);
    return e?.custom ? customExerciseSchema.parse({ ...e, updatedAt: e.changedAt ?? now() }) : null;
  };
  const made = (id: string) => {
    const e = current().byId.get(id);
    if (!e) throw new Error(`Exercise ${id} was not saved`);
    return e;
  };
  const warn = (what: string) => (e: unknown) => console.warn(`[library] ${what} failed:`, e);

  return {
    subscribe: (fn) => engine.subscribe(tables, fn),
    version: () => `${engine.catalogRev('exercises')}|${engine.version(tables)}`,
    all: () => current().list,
    get: (id) => current().byId.get(id),
    facts: (id) => current().byId.get(id),
    counted: () => readCounted(),
    prefs: () => readPrefs(),
    own: (id) => ownDoc(id),

    saveCustom: async (input, base) => {
      const old = base ?? (input.id ? ownDoc(input.id) : null);
      const doc = customFromForm(input, old, old?.id ?? '00000000-0000-4000-8000-000000000000', now());
      const groupId = engine.uuid();
      let id = old?.id ?? null;
      // Deleted elsewhere while open and kept here: Save brings it back under the same id.
      const restore = old != null && current().byId.get(old.id)?.deleted === true;
      // One transaction on the phone: a refused part leaves nothing applied.
      const edits = exerciseEdits(old, doc, { restore }).map((e) => ({ name: e.command, input: e.input }));
      for (const r of await engine.runAll(edits, { groupId })) id ??= (r.output as { exercise: { id: string } }).exercise.id;
      return made(id!);
    },

    deleteCustom: async (id) => {
      await engine.run('delete_exercise', { exerciseId: id });
    },

    setFavorite: (exerciseId, favorite) => setPref(exerciseId, { favorite }),
    setPref: (exerciseId, patch) => setPref(exerciseId, patch),
  };

  function setPref(exerciseId: string, patch: PrefPatch): Promise<void> {
    // A unit its column doesn't offer is refused here, before anything is sent (ADR 0031).
    if (patch.units) exercisePrefSchema.shape.units.parse(patch.units);
    return engine.run('set_exercise_preference', { exerciseId, ...patch }).then(() => undefined, warn('saving an exercise setting'));
  }
}
