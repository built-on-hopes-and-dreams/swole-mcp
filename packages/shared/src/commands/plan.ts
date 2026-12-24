/**
 * Turning an agent's plan (exercises, sets, values, rests) into the exercises of a template or a
 * workout. The agent says what it decided; this fills in what the phone fills in (ids, the name
 * snapshot, columns, set types, and for an exercise it adds the user's saved units and rest where
 * the agent sent none), keeps the ids of what it already had, and refuses anything the exercise
 * can't record: a value for a column it doesn't have, a set type it doesn't offer.
 */
import { z } from 'zod';
import { exerciseSchema, usableUnits, type Exercise, type ExercisePref } from '../exercises.ts';
import { metric, type MetricId } from '../metrics.ts';
import { SUPERSET_MAX, blocksOf, memberLetter, tidySupersets } from '../supersets.ts';
import { setTypeIdSchema, setTypesFor, type SetTypeId } from '../set-types.ts';
import { quantity, type QuantityId } from '../units.ts';
import { PLAN_SETS_MAX, metricIdSchema, setValuesInputSchema, type WorkoutExercise, type WorkoutSet } from '../workout.ts';
import { freshKeys } from '../db/positions.ts';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { numberInput, textInput } from '../db/limits.ts';
import type { BaseTx } from '../db/tx.ts';
import { CommandError } from './define.ts';

const isoTime = z.iso.datetime({ offset: true });

const setFields = {
  id: z
    .uuid()
    .optional()
    .describe('Keep an existing set: its id from the document you read. Omit for a new set. A kept set keeps every field you leave out.'),
  type: setTypeIdSchema
    .optional()
    .describe("Set type. Must be one of the exercise's `setTypes` (see find_exercises / get_exercise). main = a working set. Left out: a kept set keeps its type; a new set is main."),
  values: setValuesInputSchema
    .optional()
    .describe("Value per column, in SI units: kg, s, m, m/s, s/m, J; reps and level as counts (reps whole, at most 1000; weights at most 2000 kg; distance at most 1,000,000 m; time at most 86,400 s). Only the exercise's `metrics`. When sent, this is the set's whole value list: a column left out has no value. Left out entirely: a kept set keeps its values; a new set has none."),
  restSec: numberInput('template_sets', 'rest_s', { int: true })
    .nullable()
    .optional()
    .describe("Rest after this set, in seconds. Null = no rest timer. Left out: a kept set keeps its rest; a new set in an exercise you add gets the user's saved rest for that exercise (get_exercise `preference.restSec`), as on the phone; any other new set has none."),
  turn: z
    .number()
    .int()
    .min(1)
    .max(PLAN_SETS_MAX * SUPERSET_MAX)
    .optional()
    .describe('In a superset only: when this set is done among all the sets of the superset, 1 first (A1 = 1, B1 = 2, A2 = 3…). Give it to every set of the superset or to none; none = round by round, warm-ups first.'),
  note: textInput('template_sets', 'note').optional().describe('A note on this set. Left out: a kept set keeps its note; a new set has none.'),
};

export const templateSetInput = z.strictObject(setFields);
export const workoutSetInput = z.strictObject({
  ...setFields,
  doneAt: isoTime
    .optional()
    .describe("When the set was done (ISO time with offset), between the workout's start and end (always). Left out: a set kept by its id keeps its time; a new set gets the workout's end. Order matters for records: sets count in the order they were done."),
});

const exerciseFields = {
  id: z
    .uuid()
    .optional()
    .describe('Keep an exercise already in this document: its instance id from the document you read. Omit to add one. A kept exercise keeps its note and display units when you leave them out.'),
  exerciseId: exerciseSchema.shape.id.describe('The exercise: a catalogue id (cat-…) or one of your own (a UUID), from find_exercises.'),
  superset: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .nullable()
    .optional()
    .describe(`Exercises with the same label here are one superset, done together (2 to ${SUPERSET_MAX} of them, in list order: A, B, C…). Rest belongs after the round: give restSec to the last set of each round and null to the others. Null: by itself. Left out: a kept exercise stays in its superset; a new one is by itself.`),
  note: textInput('template_exercises', 'note').optional().describe('A note on this exercise here. Left out: a kept exercise keeps its note; a new one has none.'),
  display: z
    .partialRecord(metricIdSchema, z.string())
    .optional()
    .describe('Optional unit to show a column in on this exercise, e.g. {"load":"lb"}. Display only: values stay SI. When sent, this is the whole map. Left out: a kept exercise keeps its units; a new one gets the units the user saved for that exercise (get_exercise `preference.units`), as on the phone, and otherwise shows the user\'s own.'),
};

export const templateExerciseInput = z.strictObject({ ...exerciseFields, sets: z.array(templateSetInput).max(PLAN_SETS_MAX) });
export const workoutExerciseInput = z.strictObject({ ...exerciseFields, sets: z.array(workoutSetInput).max(PLAN_SETS_MAX) });
export type TemplateExerciseInput = z.output<typeof templateExerciseInput>;
export type WorkoutExerciseInput = z.output<typeof workoutExerciseInput>;

export interface LibraryEntry {
  exercise: Exercise;
  own: boolean;
  /** Archived: your own deleted exercise, or a catalogue exercise that left the catalogue. */
  deleted: boolean;
  /** Your own only: its version (a change number), for update_exercise and delete_exercise. */
  version: string | null;
  /** The user's settings for it, when loaded: an added exercise starts with their units and rest. */
  pref?: ExercisePref;
  prefVersion?: string | null;
}

/** Every exercise an id can point at: the catalogue and the user's own (archived ones too, for old workouts), with the user's settings. */
export async function loadLibrary(tx: BaseTx): Promise<Map<string, LibraryEntry>> {
  const [catalog, own, prefs] = await Promise.all([
    tx.aggregateList('exercise', {}, [], { owner: CATALOGUE_ACCOUNT }),
    tx.aggregateList('exercise', {}),
    tx.aggregateList('exercise_preference', {}),
  ]);
  const prefOf = new Map(prefs.map((p) => [p.value.exerciseId, p]));
  const out = new Map<string, LibraryEntry>();
  for (const { value, root } of [...catalog, ...own]) {
    const p = prefOf.get(value.id);
    out.set(value.id, {
      exercise: value,
      own: root.owner_id !== CATALOGUE_ACCOUNT,
      deleted: root.archived_at != null,
      version: root.owner_id !== CATALOGUE_ACCOUNT ? String(root.version) : null,
      pref: p?.value,
      prefVersion: p ? String(p.root.version) : null,
    });
  }
  return out;
}

/** Where an exercise id lives: the catalogue's (`cat-…`) or the user's own. */
export const exerciseOwner = (exerciseId: string): { owner?: string } => (exerciseId.startsWith('cat-') ? { owner: CATALOGUE_ACCOUNT } : {});

/** A library entry from the stored exercise and the user's settings for it (pure: the phone builds it from its mirror too). */
export function toLibraryEntry(
  e: { value: Exercise; root: { owner_id?: unknown; archived_at?: unknown; version?: unknown } },
  p: { value: ExercisePref; root: { version?: unknown } } | null,
): LibraryEntry {
  const catalogue = e.value.id.startsWith('cat-');
  return {
    exercise: e.value,
    own: !catalogue,
    deleted: e.root.archived_at != null,
    version: catalogue ? null : String(e.root.version),
    pref: p?.value,
    prefVersion: p ? String(p.root.version) : null,
  };
}

/** One exercise of the library (catalogue or own, archived too), or null. */
export async function libraryEntry(tx: BaseTx, exerciseId: string): Promise<LibraryEntry | null> {
  const e = await tx.aggregateEntry('exercise', { id: exerciseId }, exerciseOwner(exerciseId));
  if (!e) return null;
  return toLibraryEntry(e, await tx.aggregateEntry('exercise_preference', { exercise_id: exerciseId }));
}

/** The library entries of just these exercises (a workout's or a template's), with the user's settings. */
export async function libraryFor(tx: BaseTx, ids: Iterable<string>): Promise<Map<string, LibraryEntry>> {
  const out = new Map<string, LibraryEntry>();
  for (const id of new Set(ids)) {
    const e = await libraryEntry(tx, id);
    if (e) out.set(id, e);
  }
  return out;
}

/** Set types an exercise offers, as the phone works them out. */
export const offeredSetTypes = (e: Pick<Exercise, 'setTypes' | 'metrics'>): SetTypeId[] => setTypesFor(e.setTypes, e.metrics);

/**
 * Builds the exercises of a plan. `prev` is the document's current exercises (null for a new
 * document). Kept exercises (by instance id) keep their snapshot: name, columns, set types.
 */
export function buildExercises<S extends z.output<typeof templateSetInput> & { doneAt?: string }>(
  input: readonly (Omit<TemplateExerciseInput, 'sets'> & { sets: readonly S[] })[],
  prev: readonly WorkoutExercise[] | null,
  library: ReadonlyMap<string, LibraryEntry>,
  ctx: Pick<BaseTx, 'uuid'>,
  doneAt: (s: S, path: (string | number)[], kept: WorkoutSet | undefined) => string | null,
  root: (string | number)[] = ['exercises'],
): WorkoutExercise[] {
  const prevById = new Map((prev ?? []).map((e) => [e.id, e]));
  const seen = new Set<string>();
  const once = (id: string, path: (string | number)[]) => {
    if (seen.has(id)) throw new CommandError('invalid', `The id ${id} appears twice`, { path });
    seen.add(id);
  };
  const made = input.map((x, i) => {
    const at = [...root, i];
    let snapshot: Pick<WorkoutExercise, 'name' | 'metrics' | 'setTypes'>;
    let kept: WorkoutExercise | undefined;
    // An added exercise starts with the user's saved units and rest, as on the phone; what the agent sends wins.
    let pref: LibraryEntry['pref'];
    if (x.id) {
      once(x.id, [...at, 'id']);
      kept = prevById.get(x.id);
      if (!kept) throw new CommandError('invalid', `No exercise with instance id ${x.id} in this document. Omit id to add a new one.`, { path: [...at, 'id'] });
      if (kept.exerciseId !== x.exerciseId)
        throw new CommandError('invalid', `Instance ${x.id} is ${kept.name} (${kept.exerciseId}), not ${x.exerciseId}. Omit id to add a different exercise.`, { path: [...at, 'exerciseId'] });
      snapshot = { name: kept.name, metrics: kept.metrics, setTypes: kept.setTypes };
    } else {
      const found = library.get(x.exerciseId);
      if (!found || found.deleted) throw new CommandError('not_found', `No exercise with id ${x.exerciseId}. Use find_exercises to get ids.`, { path: [...at, 'exerciseId'], entity: 'exercise', id: x.exerciseId });
      snapshot = { name: found.exercise.name, metrics: [...found.exercise.metrics], setTypes: offeredSetTypes(found.exercise) };
      pref = found.pref;
    }
    const display = x.display ?? kept?.display ?? (pref ? usableUnits(pref.units, snapshot.metrics) : {});
    for (const [m, unit] of Object.entries(display) as [MetricId, string][]) {
      const def = metric(m);
      if (!snapshot.metrics.includes(m)) throw new CommandError('invalid', `${snapshot.name} has no ${m} column`, { path: [...at, 'display', m] });
      const units: readonly string[] = def.quantity === 'count' ? [] : quantity(def.quantity as QuantityId).units;
      if (!units.includes(unit)) throw new CommandError('invalid', `${unit} is not a unit for ${m}. Use one of: ${units.join(', ') || 'none (a count)'}`, { path: [...at, 'display', m] });
    }
    const prevSets = new Map((kept?.sets ?? []).map((s) => [s.id, s]));
    const sets: WorkoutSet[] = x.sets.map((s, j) => {
      const sp = [...at, 'sets', j];
      let was: WorkoutSet | undefined;
      if (s.id) {
        once(s.id, [...sp, 'id']);
        was = prevSets.get(s.id);
        if (!was) throw new CommandError('invalid', `No set with id ${s.id} in this exercise. Omit id for a new set.`, { path: [...sp, 'id'] });
      }
      // A field left out keeps what the kept set had; a new set starts empty (the agent sends what it wants), except for the saved rest of an exercise it adds.
      const type = s.type ?? was?.type ?? 'main';
      const values = s.values ?? was?.values ?? {};
      if (!snapshot.setTypes.includes(type))
        throw new CommandError('invalid', `${snapshot.name} doesn't offer ${type} sets. It offers: ${snapshot.setTypes.join(', ')}`, { path: [...sp, 'type'] });
      for (const m of Object.keys(values) as MetricId[])
        if (!snapshot.metrics.includes(m))
          throw new CommandError('invalid', `${snapshot.name} records ${snapshot.metrics.join(', ')}, not ${m}`, { path: [...sp, 'values', m] });
      return {
        id: s.id ?? ctx.uuid(),
        type,
        values: { ...values },
        restSec: s.restSec !== undefined ? s.restSec : was ? was.restSec : (pref?.restSec ?? null),
        note: s.note ?? was?.note ?? '',
        doneAt: doneAt(s, sp, was),
        templateSetId: was?.templateSetId ?? null,
        turn: was?.turn ?? null,
      };
    });
    return {
      id: x.id ?? ctx.uuid(),
      exerciseId: x.exerciseId,
      name: snapshot.name,
      metrics: [...snapshot.metrics],
      setTypes: [...snapshot.setTypes],
      display: { ...display },
      note: x.note ?? kept?.note ?? '',
      templateExerciseId: kept?.templateExerciseId ?? null,
      supersetId: kept?.supersetId ?? null,
      progression: kept?.progression ?? null,
      sets,
    };
  });
  return grouped(input, made, ctx, root);
}

/** The supersets an agent's labels make, each set at the turn it gave. */
function grouped(input: readonly { superset?: string | null; sets: readonly { turn?: number }[] }[], made: WorkoutExercise[], ctx: Pick<BaseTx, 'uuid'>, root: (string | number)[]): WorkoutExercise[] {
  const ids = new Map<string, string>();
  const used = new Set<string>();
  const withIds = made.map((e, i) => {
    const label = input[i]!.superset;
    if (label === undefined) return e;
    if (label === null) return { ...e, supersetId: null };
    let id = ids.get(label);
    if (!id) {
      // A label on exercises that already are a superset keeps that one.
      const own = made.find((x, j) => input[j]!.superset === label && x.supersetId && !used.has(x.supersetId))?.supersetId;
      ids.set(label, (id = own ?? ctx.uuid()));
      used.add(id);
    }
    return { ...e, supersetId: id };
  });
  const at = new Map(made.map((e, i) => [e.id, i]));
  const turns = new Map<string, number>();
  for (const id of new Set(withIds.flatMap((e) => e.supersetId ?? []))) {
    const members = withIds.filter((e) => e.supersetId === id);
    const path = [...root, at.get(members[0]!.id)!, 'superset'];
    if (members.length > SUPERSET_MAX) throw new CommandError('invalid', `A superset holds at most ${SUPERSET_MAX} exercises`, { path });
    const given = members.flatMap((e) => e.sets.map((s, j) => ({ id: s.id, turn: input[at.get(e.id)!]!.sets[j]!.turn })));
    if (given.every((g) => g.turn === undefined)) continue;
    if (given.some((g) => g.turn === undefined)) throw new CommandError('invalid', 'Give every set of the superset a turn, or none of them', { path });
    if (new Set(given.map((g) => g.turn)).size !== given.length) throw new CommandError('invalid', 'Two sets of the superset have the same turn', { path });
    for (const g of given) turns.set(g.id, g.turn!);
  }
  return tidySupersets(
    withIds.map((e) => {
      if (!e.sets.some((s) => turns.has(s.id))) return e;
      const order = withIds.filter((x) => x.supersetId === e.supersetId).flatMap((x) => x.sets.map((s) => s.id)).sort((a, b) => turns.get(a)! - turns.get(b)!);
      const keys = freshKeys(order.length);
      return { ...e, sets: e.sets.map((s) => ({ ...s, turn: keys[order.indexOf(s.id)]! })) };
    }),
  );
}

/** A plan as an agent reads it back: the same shape it writes, with every id, and what a progression rule did (`progression`). */
export function planOut(exercises: readonly WorkoutExercise[]) {
  const labels = new Map<string, string>();
  const turns = new Map<string, number>();
  for (const b of blocksOf(exercises)) {
    if (!b.superset) continue;
    labels.set(b.key, memberLetter(labels.size));
    b.turns.forEach((x, i) => turns.set(x.set.id, i + 1));
  }
  const label = (e: WorkoutExercise) => (e.supersetId && labels.get(e.supersetId)) || null;
  return exercises.map((e) => ({
    id: e.id,
    exerciseId: e.exerciseId,
    name: e.name,
    metrics: e.metrics,
    setTypes: e.setTypes,
    display: e.display,
    note: e.note,
    superset: label(e),
    progression: e.progression,
    sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: s.restSec, note: s.note, doneAt: s.doneAt, ...(turns.has(s.id) ? { turn: turns.get(s.id)! } : {}) })),
  }));
}
