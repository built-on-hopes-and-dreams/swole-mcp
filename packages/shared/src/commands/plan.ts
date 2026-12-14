/**
 * Turning an agent's plan (exercises, sets, values, rests) into the exercises of a template or a
 * workout. The agent says what it decided; this fills in what the phone fills in (ids, the name
 * snapshot, columns, set types), keeps the ids of what it already had, and refuses anything the
 * exercise can't record: a value for a column it doesn't have, a set type it doesn't offer.
 */
import { z } from 'zod';
import type { Exercise } from '../exercises.ts';
import { metric, type MetricId } from '../metrics.ts';
import { setTypeIdSchema, setTypesFor, type SetTypeId } from '../set-types.ts';
import { quantity, type QuantityId } from '../units.ts';
import { metricIdSchema, type WorkoutExercise, type WorkoutSet } from '../workout.ts';
import { CommandError, type CommandContext } from './define.ts';

const isoTime = z.iso.datetime({ offset: true });

const setFields = {
  id: z.uuid().optional().describe('Keep an existing set: its id from the document you read. Omit for a new set.'),
  type: setTypeIdSchema
    .default('main')
    .describe("Set type. Must be one of the exercise's `setTypes` (see find_exercises / get_exercise). main = a working set."),
  values: z
    .partialRecord(metricIdSchema, z.number().finite().min(0))
    .default({})
    .describe("Value per column, in SI units: kg, s, m, m/s, s/m, J; reps and level as counts. Only the exercise's `metrics`. Leave a column out for no value."),
  restSec: z.number().int().min(0).max(3600).nullable().default(null).describe('Rest after this set, in seconds. Null = no rest timer.'),
  note: z.string().max(500).default('').describe('A note on this set.'),
};

export const templateSetInput = z.strictObject(setFields);
export const workoutSetInput = z.strictObject({
  ...setFields,
  doneAt: isoTime
    .optional()
    .describe("When the set was done (ISO time with offset), between the workout's start and end. Left out: a set kept by its id keeps its time; a new set gets the workout's end. Order matters for records: sets count in the order they were done."),
});

const exerciseFields = {
  id: z.uuid().optional().describe('Keep an exercise already in this document: its instance id from the document you read. Omit to add one.'),
  exerciseId: z.string().min(1).max(80).describe('The exercise: a catalogue id (cat-…) or one of your own (a UUID), from find_exercises.'),
  note: z.string().max(2000).default('').describe('A note on this exercise here.'),
  display: z
    .partialRecord(metricIdSchema, z.string())
    .default({})
    .describe('Optional unit to show a column in on this exercise, e.g. {"load":"lb"}. Display only: values stay SI.'),
};

export const templateExerciseInput = z.strictObject({ ...exerciseFields, sets: z.array(templateSetInput).max(50) });
export const workoutExerciseInput = z.strictObject({ ...exerciseFields, sets: z.array(workoutSetInput).max(50) });
export type TemplateExerciseInput = z.output<typeof templateExerciseInput>;
export type WorkoutExerciseInput = z.output<typeof workoutExerciseInput>;

export interface LibraryEntry {
  exercise: Exercise;
  own: boolean;
  deleted: boolean;
}

/** Every exercise an id can point at: the catalogue and the user's own (deleted ones too, for old documents). */
export async function loadLibrary(ctx: CommandContext): Promise<Map<string, LibraryEntry>> {
  const [catalog, own] = await Promise.all([ctx.catalog(), ctx.list('exercise', { withDeleted: true })]);
  const out = new Map<string, LibraryEntry>();
  for (const e of catalog) out.set(e.id, { exercise: e, own: false, deleted: false });
  for (const e of own) out.set(e.id, { exercise: e.doc, own: true, deleted: e.deleted });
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
  ctx: Pick<CommandContext, 'uuid'>,
  doneAt: (s: S, path: (string | number)[], kept: WorkoutSet | undefined) => string | null,
  root: (string | number)[] = ['exercises'],
): WorkoutExercise[] {
  const prevById = new Map((prev ?? []).map((e) => [e.id, e]));
  const seen = new Set<string>();
  const once = (id: string, path: (string | number)[]) => {
    if (seen.has(id)) throw new CommandError('invalid', `The id ${id} appears twice`, { path });
    seen.add(id);
  };
  return input.map((x, i) => {
    const at = [...root, i];
    let snapshot: Pick<WorkoutExercise, 'name' | 'metrics' | 'setTypes'>;
    let kept: WorkoutExercise | undefined;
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
    }
    for (const [m, unit] of Object.entries(x.display) as [MetricId, string][]) {
      const def = metric(m);
      if (!snapshot.metrics.includes(m)) throw new CommandError('invalid', `${snapshot.name} has no ${m} column`, { path: [...at, 'display', m] });
      const units: readonly string[] = def.quantity === 'count' ? [] : quantity(def.quantity as QuantityId).units;
      if (!units.includes(unit)) throw new CommandError('invalid', `${unit} is not a unit for ${m}. Use one of: ${units.join(', ') || 'none (a count)'}`, { path: [...at, 'display', m] });
    }
    const prevSets = new Map((kept?.sets ?? []).map((s) => [s.id, s]));
    const sets: WorkoutSet[] = x.sets.map((s, j) => {
      const sp = [...at, 'sets', j];
      if (s.id) {
        once(s.id, [...sp, 'id']);
        if (!prevSets.has(s.id)) throw new CommandError('invalid', `No set with id ${s.id} in this exercise. Omit id for a new set.`, { path: [...sp, 'id'] });
      }
      if (!snapshot.setTypes.includes(s.type))
        throw new CommandError('invalid', `${snapshot.name} doesn't offer ${s.type} sets. It offers: ${snapshot.setTypes.join(', ')}`, { path: [...sp, 'type'] });
      for (const m of Object.keys(s.values) as MetricId[])
        if (!snapshot.metrics.includes(m))
          throw new CommandError('invalid', `${snapshot.name} records ${snapshot.metrics.join(', ')}, not ${m}`, { path: [...sp, 'values', m] });
      return { id: s.id ?? ctx.uuid(), type: s.type, values: { ...s.values }, restSec: s.restSec, note: s.note, doneAt: doneAt(s, sp, s.id ? prevSets.get(s.id) : undefined) };
    });
    return {
      id: x.id ?? ctx.uuid(),
      exerciseId: x.exerciseId,
      name: snapshot.name,
      metrics: [...snapshot.metrics],
      setTypes: [...snapshot.setTypes],
      display: { ...x.display },
      note: x.note,
      sets,
    };
  });
}

/** A plan as an agent reads it back: the same shape it writes, with every id. */
export function planOut(exercises: readonly WorkoutExercise[]) {
  return exercises.map((e) => ({
    id: e.id,
    exerciseId: e.exerciseId,
    name: e.name,
    metrics: e.metrics,
    setTypes: e.setTypes,
    display: e.display,
    note: e.note,
    sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: s.restSec, note: s.note, doneAt: s.doneAt })),
  }));
}
