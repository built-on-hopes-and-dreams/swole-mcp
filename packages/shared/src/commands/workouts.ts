/**
 * Workout commands. Agents read the log, log a past workout, fix or delete a finished one (coarse,
 * under a version). The phone runs its workout as rows with fine-grained commands: start, add or
 * remove an exercise or a set, change values, tick sets, finish. A running workout is the phone's:
 * agents can't change it (`in_progress`). Medals are worked out as the phone does when a workout
 * finishes (rankWorkout, ADR 0024). The 24-hour rule and done times within the workout hold for every
 * writer (owner's answers O5/O6).
 */
import { z } from 'zod';
import { freshKeys, keyBetween } from '../db/positions.ts';
import type { BaseTx } from '../db/tx.ts';
import { numberInput, textInput } from '../db/limits.ts';
import { exerciseSchema, usableUnits } from '../exercises.ts';
import { METRICS, metric } from '../metrics.ts';
import { Board, factsOrLogged, rankWorkout, workoutEntries, type PerfFacts } from '../performance.ts';
import { scheduledRefSchema, type ScheduledRef } from '../routines.ts';
import { countedSetTypes, setCount, setTypeIdSchema, type CountedSets } from '../set-types.ts';
import { setCountsOf } from '../db/aggregates.ts';
import { pastSessions, progressed, progressionProblem, readLater, type PastSession } from '../progression.ts';
import { blocksOf, roundOrder, tidySupersets, withBlockMoved, withRoundAdded, withSuperset, withoutExercise, withoutSet } from '../supersets.ts';
import { workoutFromTemplate, type Template } from '../templates.ts';
import { COMPANIONS_MAX, PLAN_EXERCISES_MAX, WORKOUT_MAX_HOURS, WORKOUT_MAX_MS, metricIdSchema, setValuesInputSchema, workoutSchema, type Workout, type WorkoutExercise } from '../workout.ts';
import { atWorkoutOffset, checkDoneAt, checkScheduled, checkWorkoutTimes, isoTime, latestWeighIn, workoutById, workoutsWhere, type Loaded } from './data.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import { splitFields, supersetFields, supersetMade, supersetSplit } from './supersets.ts';
import { buildExercises, libraryEntry, libraryFor, offeredSetTypes, planOut, workoutExerciseInput, type LibraryEntry, type WorkoutExerciseInput } from './plan.ts';

const summaryOut = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  templateId: z.string().nullable(),
  scheduled: z.unknown(),
  exercises: z.array(z.object({ exerciseId: z.string(), name: z.string(), sets: z.number() })),
  medals: z.number(),
});
const workoutOut = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  note: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  bodyMassKg: z.number().nullable(),
  templateId: z.string().nullable(),
  scheduled: z.unknown(),
  exercises: z.array(z.unknown()),
  records: z.array(z.unknown()),
});
const summary = ({ value: w, version }: Loaded<Workout>) => ({
  id: w.id,
  version,
  name: w.name,
  startedAt: w.startedAt,
  endedAt: w.endedAt,
  templateId: w.templateId,
  scheduled: w.scheduled,
  exercises: w.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: setCount(e.sets) })),
  medals: w.records.length,
});
const workoutView = (w: Workout, version: string) => ({
  id: w.id,
  version,
  name: w.name,
  note: w.note,
  startedAt: w.startedAt,
  endedAt: w.endedAt,
  bodyMassKg: w.bodyMassKg,
  templateId: w.templateId,
  scheduled: w.scheduled,
  exercises: planOut(w.exercises),
  records: w.records,
});
const writeOut = z.object({ workout: workoutOut, notices: z.array(noticeSchema) });
type WriteOut = z.input<typeof writeOut>;
const storedWorkout = async (out: WriteOut, tx: BaseTx): Promise<WriteOut> => {
  const w = (await workoutById(tx, out.workout.id))!;
  return { ...out, workout: workoutView(w.value, w.version) };
};
const doneOut = z.object({ notices: z.array(noticeSchema) });

const factsLookup =
  (library: ReadonlyMap<string, LibraryEntry>) =>
  (id: string): PerfFacts | undefined => {
    const e = library.get(id)?.exercise;
    return e ? { metrics: e.metrics, bodyFraction: e.bodyFraction } : undefined;
  };

/** The set types this person counts (ADR 0068). */
export async function countedFor(tx: BaseTx): Promise<CountedSets> {
  return countedSetTypes(setCountsOf(await tx.select('set_type_counts', {})));
}

const earlier = (a: Workout, b: Workout) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || (a.id < b.id ? -1 : 1);

/**
 * New (or changed) finished workouts with the medals each earns against the finished ones before it, the
 * others here included (as on the phone; at the same start the lower id counts as earlier). `fallbackKg` is
 * the body weight for a workout with none of its own.
 */
export async function withMedalsOf(tx: BaseTx, drafts: readonly Workout[], lookup: (exerciseId: string) => PerfFacts | undefined, fallbackKg: number | null): Promise<Workout[]> {
  if (!drafts.length) return [];
  const counted = await countedFor(tx);
  const factsOf = factsOrLogged(lookup);
  const inOrder = [...drafts].sort(earlier);
  const mine = new Set(drafts.map((w) => w.id));
  const until = new Date(Date.parse(inOrder.at(-1)!.startedAt) + 1).toISOString();
  const ids = [...new Set(drafts.flatMap((w) => w.exercises.map((e) => e.exerciseId)))];
  const there = (await workoutsWhere(tx, { exerciseIds: ids, finishedOnly: true, before: until })).map((x) => x.value).filter((w) => !mine.has(w.id));
  const boards = new Map(ids.map((id) => [id, new Board()]));
  const done = new Map<string, Workout>();
  for (const w of [...there, ...inOrder].sort(earlier)) {
    if (mine.has(w.id)) done.set(w.id, { ...w, records: rankWorkout(w, (id) => boards.get(id)!, factsOf, w.bodyMassKg ?? fallbackKg, counted).records });
    for (const id of new Set(w.exercises.map((e) => e.exerciseId)))
      for (const entry of boards.has(id) ? workoutEntries(w, id, factsOf(id, w), w.bodyMassKg ?? fallbackKg, counted) : []) boards.get(id)!.add(entry);
  }
  return drafts.map((w) => done.get(w.id)!);
}

/** Every time of a workout written at its start's offset (they compare and read alike). */
function atOffset(w: Workout): Workout {
  const at = (t: string) => atWorkoutOffset(t, w.startedAt);
  return {
    ...w,
    endedAt: w.endedAt ? at(w.endedAt) : null,
    updatedAt: at(w.updatedAt),
    exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, doneAt: s.doneAt ? at(s.doneAt) : null })) })),
  };
}

function exercisesOf(input: readonly WorkoutExerciseInput[], prev: Workout['exercises'] | null, library: ReadonlyMap<string, LibraryEntry>, tx: BaseTx, w: Pick<Workout, 'startedAt' | 'endedAt'>) {
  input.forEach((e, i) => {
    if (e.sets.length === 0) throw new CommandError('invalid', 'A finished workout keeps only done sets: give each exercise at least one set, or leave it out', { path: ['exercises', i, 'sets'] });
  });
  return buildExercises(input, prev, library, tx, (s, path, kept) => {
    const at = s.doneAt ?? kept?.doneAt ?? w.endedAt!;
    checkDoneAt(w, at, [...path, 'doneAt']);
    return at;
  });
}

async function linkTemplate(tx: BaseTx, templateId: string | null) {
  if (templateId == null) return { templateId: null, templateVersion: null };
  const t = await tx.get('templates', { id: templateId });
  if (!t) throw new CommandError('not_found', `No template with id ${templateId}`, { path: ['templateId'], entity: 'template', id: templateId });
  return { templateId, templateVersion: String(t.version) };
}

/** A workout to change: it exists, and an agent may only change a finished one. */
async function workoutToChange(tx: BaseTx, id: string, version: string | undefined, path: (string | number)[] = ['workoutId']): Promise<Loaded<Workout>> {
  const cur = await workoutById(tx, id);
  if (!cur) throw new CommandError('not_found', `No workout with id ${id}`, { path, entity: 'workout', id });
  if (tx.actor.kind === 'agent' && cur.value.endedAt == null)
    throw new CommandError('in_progress', 'This workout is running on the phone. It can be changed once it is finished.', { entity: 'workout', id });
  await checkVersion(tx, 'workouts', { id }, version, 'workout');
  return cur;
}

/** Medals for a workout written as finished. */
async function withMedals(tx: BaseTx, draft: Workout, library: ReadonlyMap<string, LibraryEntry>): Promise<Workout> {
  return (await withMedalsOf(tx, [draft], factsLookup(library), (await latestWeighIn(tx))?.massKg ?? null))[0]!;
}

/** Friends hear of new records and tags once the change commits (jobs worker: app.social_after_workout). */
const announce = (tx: BaseTx, workoutId: string) => tx.effect({ kind: 'friend_record', payload: { workoutId } });

// ── agents: the log ───────────────────────────────────────────────────────────

export const listWorkouts = defineCommand({
  name: 'list_workouts',
  title: 'List workouts',
  description:
    'Your workouts, newest first: name, times, exercises with set counts, medals. Filter by time and exercise. For the next page, pass the last startedAt as `before`. A workout with endedAt null is running on the phone.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({
    before: isoTime.optional().describe('Only workouts started before this time.'),
    after: isoTime.optional().describe('Only workouts started at or after this time.'),
    exerciseId: exerciseSchema.shape.id.optional().describe('Only workouts with this exercise.'),
    limit: z.number().int().min(1).max(100).default(20),
  }),
  output: z.object({ workouts: z.array(summaryOut), more: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const ws = await workoutsWhere(tx, { before: input.before, after: input.after, exerciseId: input.exerciseId, limit: input.limit + 1 });
    return { workouts: ws.slice(0, input.limit).map(summary), more: ws.length > input.limit };
  },
});

export const getWorkout = defineCommand({
  name: 'get_workout',
  title: 'Get a workout',
  description: 'One workout in full: every exercise and set with values (SI), rests, notes, when each set was done, and its medals.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({ workoutId: z.uuid() }),
  output: z.object({ workout: workoutOut, deleted: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run({ workoutId }, tx) {
    const w = await workoutById(tx, workoutId);
    if (!w) throw new CommandError('not_found', `No workout with id ${workoutId}`, { path: ['workoutId'], entity: 'workout', id: workoutId });
    return { workout: workoutView(w.value, w.version), deleted: false };
  },
});

/** A finished workout's name: the column's length, and not empty (workouts_check1: a finished workout has a name). */
const workoutName = textInput('workouts', 'name', { trim: true }).min(1).describe('The workout name. Spaces at either end are removed.');
const workoutNote = textInput('workouts', 'note');
const bodyMassKg = numberInput('workouts', 'body_mass_kg');

export const logWorkout = defineCommand({
  name: 'log_workout',
  title: 'Log a past workout',
  description:
    `Adds a workout that already happened, with only the sets that were done. It lasts at most ${WORKOUT_MAX_HOURS} hours, and every set's doneAt lies within it. Medals are worked out against your earlier workouts, as when a workout finishes on the phone. Body weight defaults to the latest weigh-in at or before its start.`,

  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:workouts'],
  input: z.strictObject({
    name: workoutName,
    note: workoutNote.default(''),
    startedAt: isoTime,
    endedAt: isoTime,
    bodyMassKg: bodyMassKg.nullable().optional().describe('Body weight that day in kg. Omit to use the latest weigh-in at or before the start.'),
    templateId: z.uuid().nullable().default(null).describe('The template it followed, if any.'),
    scheduled: z
      .strictObject({ routineId: z.uuid(), occurrence: numberInput('workouts', 'routine_occurrence', { int: true }) })
      .nullable()
      .default(null)
      .describe('The routine workout it did (occurrence from get_routine), if any.'),
    exercises: z.array(workoutExerciseInput).min(1).max(PLAN_EXERCISES_MAX),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    checkWorkoutTimes(input.startedAt, input.endedAt, tx.now);
    const startedAt = input.startedAt;
    const endedAt = atWorkoutOffset(input.endedAt, startedAt);
    const library = await libraryFor(
      tx,
      input.exercises.map((e) => e.exerciseId),
    );
    await checkScheduled(tx, input.scheduled, null);
    const weighIn = input.bodyMassKg === undefined ? await latestWeighIn(tx, startedAt) : null;
    const draft = atOffset(
      workoutSchema.parse({
        id: tx.uuid(),
        name: input.name,
        note: input.note,
        ...(await linkTemplate(tx, input.templateId)),
        scheduled: input.scheduled,
        startedAt,
        endedAt,
        bodyMassKg: input.bodyMassKg === undefined ? (weighIn?.massKg ?? null) : input.bodyMassKg,
        bodyMassWeighInId: weighIn?.id ?? null,
        exercises: exercisesOf(input.exercises, null, library, tx, { startedAt, endedAt }),
        records: [],
        updatedAt: tx.now,
      }),
    );
    const w = await withMedals(tx, draft, library);
    await tx.put('workout', null, w);
    announce(tx, w.id);
    return { workout: workoutView(w, tx.newVersion()), notices: [] };
  },
  stored: storedWorkout,
});

export const updateWorkout = defineCommand({
  name: 'update_workout',
  title: 'Fix a finished workout',
  description:
    `Changes a finished workout. Send only what changes; \`exercises\`, when sent, is the whole list (keep exercises and sets by their ids). It still lasts at most ${WORKOUT_MAX_HOURS} hours with every set done within it. Its medals are worked out again against the workouts before it. Medals already stored on later workouts don't change. A workout still running on the phone can't be changed.`,
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:workouts'],
  input: z.strictObject({
    workoutId: z.uuid(),
    version: optionalVersionSchema,
    name: workoutName.optional(),
    note: workoutNote.optional(),
    startedAt: isoTime.optional(),
    endedAt: isoTime.optional(),
    bodyMassKg: bodyMassKg.nullable().optional(),
    exercises: z.array(workoutExerciseInput).min(1).max(PLAN_EXERCISES_MAX).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const cur = await workoutToChange(tx, input.workoutId, input.version);
    if (cur.value.endedAt == null) throw new CommandError('in_progress', 'This workout is still running. Finish it first.', { entity: 'workout', id: cur.value.id });
    const startedAt = input.startedAt ?? cur.value.startedAt;
    const endedAt = atWorkoutOffset(input.endedAt ?? cur.value.endedAt, startedAt);
    checkWorkoutTimes(startedAt, endedAt, tx.now);
    const library = await libraryFor(tx, [...cur.value.exercises, ...(input.exercises ?? [])].map((e) => e.exerciseId));
    const span = { startedAt, endedAt };
    const exercises = input.exercises
      ? exercisesOf(input.exercises, cur.value.exercises, library, tx, span)
      : cur.value.exercises.map((e, i) => {
          for (const [j, s] of e.sets.entries())
            if (s.doneAt && (Date.parse(s.doneAt) < Date.parse(startedAt) || Date.parse(s.doneAt) > Date.parse(endedAt)))
              throw new CommandError('invalid', `Set ${s.id} was done at ${s.doneAt}, outside the new times. Send exercises with new doneAt values too.`, {
                path: ['exercises', i, 'sets', j, 'doneAt'],
              });
          return e;
        });
    const draft = atOffset(
      workoutSchema.parse({
        ...cur.value,
        name: input.name ?? cur.value.name,
        note: input.note ?? cur.value.note,
        startedAt,
        endedAt,
        bodyMassKg: input.bodyMassKg === undefined ? cur.value.bodyMassKg : input.bodyMassKg,
        bodyMassWeighInId: input.bodyMassKg === undefined ? cur.value.bodyMassWeighInId : null,
        exercises,
        updatedAt: tx.now,
      }),
    );
    const w = await withMedals(tx, draft, library);
    await tx.put('workout', cur.value, w);
    announce(tx, w.id);
    return { workout: workoutView(w, tx.newVersion()), notices: [] };
  },
  stored: storedWorkout,
});

export const deleteWorkout = defineCommand({
  name: 'delete_workout',
  title: 'Delete a workout',
  description:
    "Deletes a finished workout from the log (its stats and charts update). A workout running on the phone can't be deleted. undo_change brings it back with its shares, but not friends' cheers and comments.",
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:workouts'],
  input: z.strictObject({ workoutId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string(), startedAt: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, tx) {
    const cur = await workoutToChange(tx, input.workoutId, input.version);
    tx.delete('workouts', { id: cur.value.id });
    return { deleted: { id: cur.value.id, name: cur.value.name, startedAt: cur.value.startedAt }, notices: [] };
  },
});

// ── the phone: a workout as it runs ───────────────────────────────────────────

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: ['write:workouts'] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

/** A set row and its workout, for the fine-grained commands. */
async function setOf(tx: BaseTx, setId: string) {
  const s = await tx.get('workout_sets', { id: setId });
  if (!s) throw new CommandError('not_found', `No set with id ${setId}`, { path: ['setId'], entity: 'workout_set', id: setId });
  const w = await tx.get('workouts', { id: s.workout_id });
  return { s, w: w! };
}
async function instanceOf(tx: BaseTx, instanceId: string) {
  const e = await tx.get('workout_exercises', { id: instanceId });
  if (!e) throw new CommandError('not_found', `No exercise with instance id ${instanceId}`, { path: ['instanceId'], entity: 'workout_exercise', id: instanceId });
  return e;
}
async function workoutRow(tx: BaseTx, workoutId: string) {
  const w = await tx.get('workouts', { id: workoutId });
  if (!w) throw new CommandError('not_found', `No workout with id ${workoutId}`, { path: ['workoutId'], entity: 'workout', id: workoutId });
  return w;
}
const touch = (tx: BaseTx, workoutId: string) => tx.update('workouts', { id: workoutId }, { updated_at: tx.now });

type ListTable = 'workout_exercises' | 'workout_sets' | 'template_exercises' | 'template_sets';
/** The position after `afterId` among its siblings (null: first; undefined: last). */
export async function positionAfter(tx: BaseTx, table: ListTable, where: Record<string, string>, afterId: string | null | undefined, self?: string): Promise<string> {
  const rows = (
    (await tx.select(table, where as never, [
      ['position', 'asc'],
      ['id', 'asc'],
    ])) as { id: string; position: string }[]
  ).filter((r) => r.id !== self);
  if (afterId === undefined) return keyBetween(rows.at(-1)?.position ?? null, null);
  if (afterId === null) return keyBetween(null, rows[0]?.position ?? null);
  const i = rows.findIndex((r) => r.id === afterId);
  if (i < 0) throw new CommandError('invalid', `No sibling with id ${afterId}`, { path: ['afterId'] });
  const next = rows[i + 1]?.position ?? null;
  // Two siblings at one position (offline inserts): go just after the first.
  return keyBetween(rows[i]!.position, next !== null && next > rows[i]!.position ? next : null);
}

const metricBitOf = (m: string) => 2 ** metricIdSchema.options.indexOf(m as never);

/** The rows of one new instance in a plan (workout or template), as the phone adds an exercise. */
export function instanceRows(
  e: Pick<WorkoutExercise, 'id' | 'exerciseId' | 'name' | 'metrics' | 'setTypes' | 'display' | 'note'> & Partial<Pick<WorkoutExercise, 'progression'>>,
  parent: { table: 'workout' | 'template'; id: string },
  position: string,
  sets: { id: string; position: string; type: string; values: Partial<Record<string, number>>; restSec: number | null }[],
) {
  const w = parent.table === 'workout';
  const p = w ? 'workout_id' : 'template_id';
  const inst = w ? 'workout_exercise_id' : 'template_exercise_id';
  const mask = e.metrics.reduce((a, m) => a + metricBitOf(m), 0);
  const values = (v: Partial<Record<string, number>>) => Object.fromEntries(metricIdSchema.options.map((m) => [`m_${m}`, e.metrics.includes(m) ? (v[m] ?? null) : null]));
  return {
    instance: { id: e.id, [p]: parent.id, position, exercise_id: e.exerciseId, name: e.name, note: e.note, metric_mask: mask, superset_id: null, ...(w ? { template_exercise_id: null, progression: e.progression ?? null } : {}) },
    metrics: e.metrics.map((m, i) => ({ [inst]: e.id, [p]: parent.id, metric_id: m, quantity_id: metric(m).quantity, position: i, display_unit_id: e.display[m] ?? null })),
    setTypes: e.setTypes.map((t) => ({ [inst]: e.id, [p]: parent.id, set_type_id: t })),
    sets: sets.map((s) => ({
      id: s.id,
      [p]: parent.id,
      [inst]: e.id,
      position: s.position,
      set_type_id: s.type,
      metric_mask: mask,
      ...values(s.values),
      rest_s: s.restSec,
      note: '',
      superset_position: null,
      ...(w ? { done_at: null, template_set_id: null } : {}),
    })),
  };
}

/** What the phone fills in for an exercise it adds: name and columns, offered set types, saved units and rest, its default sets. */
export function addedExercise(entry: LibraryEntry, id: string) {
  const x = entry.exercise;
  const metrics = [...x.metrics];
  return {
    id,
    exerciseId: x.id,
    name: x.name,
    metrics,
    setTypes: offeredSetTypes(x),
    display: entry.pref ? usableUnits(entry.pref.units, metrics) : {},
    note: '',
    restSec: entry.pref?.restSec ?? null,
    defaults: x.defaults as Partial<Record<string, number>>,
    setCount: x.defaultSetCount,
  };
}

export async function addable(tx: BaseTx, exerciseId: string) {
  const entry = await libraryEntry(tx, exerciseId);
  if (!entry || entry.deleted) throw new CommandError('not_found', `No exercise with id ${exerciseId}`, { path: ['exerciseId'], entity: 'exercise', id: exerciseId });
  return entry;
}

/** Inserts the rows of an added instance. */
export function insertInstance(tx: BaseTx, rows: ReturnType<typeof instanceRows>, workout: boolean) {
  const [inst, metrics, types, sets] = workout
    ? (['workout_exercises', 'workout_exercise_metrics', 'workout_exercise_set_types', 'workout_sets'] as const)
    : (['template_exercises', 'template_exercise_metrics', 'template_exercise_set_types', 'template_sets'] as const);
  tx.insert(inst, rows.instance as never);
  for (const r of rows.metrics) tx.insert(metrics, r as never);
  for (const r of rows.setTypes) tx.insert(types, r as never);
  for (const r of rows.sets) tx.insert(sets, r as never);
}

export const startWorkout = defineCommand({
  name: 'start_workout',
  title: 'Start a workout',
  description: "Starts a workout on the phone: empty, or from a template (every exercise and set linked to its plan), optionally for a routine workout. An exercise with a progression rule starts with today's targets instead of the template's numbers.",
  ...appOnly,
  input: z.strictObject({
    templateId: z.uuid().nullable().default(null),
    scheduled: scheduledRefSchema.nullable().default(null),
    name: textInput('workouts', 'name', { trim: true }).default(''),
    startedAt: isoTime.optional().describe("Defaults to the command's own time."),
  }),
  output: z.object({ workoutId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const template = input.templateId ? await tx.aggregateEntry('template', { id: input.templateId }) : null;
    if (input.templateId && (!template || template.root.archived_at != null))
      throw new CommandError('not_found', `No template with id ${input.templateId}`, { path: ['templateId'], entity: 'template', id: input.templateId });
    const library = template ? await libraryFor(tx, template.value.exercises.map((e) => e.exerciseId)) : new Map<string, LibraryEntry>();
    const startedAt = input.startedAt ?? tx.now;
    const past = new Map<string, PastSession[]>();
    for (const { exercise, pref } of library.values()) if (pref?.progression) past.set(exercise.id, await pastOf(tx, exercise, startedAt));
    const w = startedWorkout(input, { startedAt, uuid: () => tx.uuid(), template, library, past: (e) => past.get(e.id)! });
    if (input.scheduled) await checkScheduled(tx, input.scheduled, null);
    await tx.put('workout', null, w);
    return { workoutId: w.id, notices: [] };
  },
});

/** What was done of an exercise before a time, for its progression rule. */
const pastOf = (tx: BaseTx, e: Pick<LibraryEntry['exercise'], 'id' | 'metrics'>, startedAt: string) =>
  readLater(pastSessions(e.id, { startedAt, metrics: e.metrics }), ({ table, where, order, limit }) => tx.select(table, where as never, order as never, limit) as Promise<never[]>);

/** The user's rule for an exercise, when it has one that fits what the exercise records today. */
const ruleOf = (entry: LibraryEntry | undefined) => {
  const rule = entry?.pref?.progression;
  if (!entry || entry.deleted || !rule) return null;
  const { name, metrics } = entry.exercise;
  return progressionProblem(rule, { name, metrics, setTypes: offeredSetTypes(entry.exercise) }) ? null : rule;
};

/**
 * A new workout's exercises filled in by the user's progression rules (ADR 0069), whatever the template
 * says; `only`: just this one of them. A superset whose sets a rule set up rests after its rounds again.
 */
export function withRules(exercises: readonly WorkoutExercise[], library: ReadonlyMap<string, LibraryEntry>, past: (e: LibraryEntry['exercise']) => readonly PastSession[], uuid: () => string, only?: string): WorkoutExercise[] {
  const filled = (e: WorkoutExercise) => only === undefined || e.id === only;
  const ready = exercises.map((e) => {
    const entry = library.get(e.exerciseId);
    const rule = filled(e) ? ruleOf(entry) : null;
    return rule ? progressed(e, rule, past(entry!.exercise), uuid) : e;
  });
  // Supersets that go round by round get a rule's added sets in the same way; in an order of the user's own only the new sets are placed.
  const inRounds = new Set(blocksOf(exercises).filter((b) => b.superset && b.turns.map((x) => x.set.id).join() === roundOrder(b.exercises).map((s) => s.id).join()).map((b) => b.key));
  let out = tidySupersets(ready);
  const setUp = (e: WorkoutExercise) => filled(e) && (ruleOf(library.get(e.exerciseId))?.sets.length ?? 0) > 0;
  for (const b of blocksOf(out))
    if (b.superset && b.exercises.some(setUp)) {
      const setIds = (inRounds.has(b.key) ? roundOrder(b.exercises) : b.turns.map((x) => x.set)).map((s) => s.id);
      out = withSuperset(out, { id: b.key, instanceIds: b.exercises.map((e) => e.id), setIds });
    }
  return out;
}

/**
 * The workout start_workout makes, from what it read: pure, so the phone can show it on the frame the
 * start is tapped (ADR 0003) with the very ids the command makes (`uuid` is the command's id source,
 * called in this order: the workout, then each exercise and its sets).
 */
export function startedWorkout(
  input: { name: string; scheduled: ScheduledRef | null },
  o: {
    startedAt: string;
    uuid: () => string;
    template: { value: Template; root: { version?: unknown } } | null;
    library: ReadonlyMap<string, LibraryEntry>;
    /** What was done of an exercise before (asked only for one with a progression rule). */
    past: (e: LibraryEntry['exercise']) => readonly PastSession[];
  },
): Workout {
  const id = o.uuid();
  if (!o.template)
    return {
      id,
      name: input.name,
      note: '',
      templateId: null,
      templateVersion: null,
      scheduled: input.scheduled,
      startedAt: o.startedAt,
      endedAt: null,
      bodyMassKg: null,
      bodyMassWeighInId: null,
      exercises: [],
      records: [],
      audience: 'default',
      companions: [],
      updatedAt: o.startedAt,
    };
  const w = workoutFromTemplate(o.template.value, {
    id,
    now: o.startedAt,
    uuid: o.uuid,
    templateVersion: String(o.template.root.version),
    scheduled: input.scheduled,
    resolve: (exerciseId) => {
      const e = o.library.get(exerciseId);
      return e && !e.deleted ? { name: e.exercise.name, metrics: e.exercise.metrics, setTypes: offeredSetTypes(e.exercise), defaults: e.exercise.defaults } : undefined;
    },
  });
  return { ...w, name: input.name || w.name, exercises: withRules(w.exercises, o.library, o.past, o.uuid) };
}

/** An exercise just added to or swapped into a workout, filled in by its rule: `only` names it when the rest of its plan comes along. */
export const ruled = async (tx: BaseTx, startedAt: string, entry: LibraryEntry, exercises: WorkoutExercise[], only?: string) => {
  const past = ruleOf(entry) ? await pastOf(tx, entry.exercise, startedAt) : [];
  return withRules(exercises, new Map([[entry.exercise.id, entry]]), () => past, () => tx.uuid(), only);
};

export const addWorkoutExercise = defineCommand({
  name: 'add_workout_exercise',
  title: 'Add an exercise to a workout',
  description: "Adds an exercise with its default sets, starting values, saved units and rest, or with today's targets when it has a progression rule.",
  ...appOnly,
  input: z.strictObject({
    workoutId: z.uuid(),
    exerciseId: exerciseSchema.shape.id,
    afterId: z.uuid().nullable().optional().describe('Place it after this instance; null = first; left out = last.'),
  }),
  output: z.object({ instanceId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const w = await workoutRow(tx, input.workoutId);
    const entry = await addable(tx, input.exerciseId);
    const a = addedExercise(entry, tx.uuid());
    const position = await positionAfter(tx, 'workout_exercises', { workout_id: input.workoutId }, input.afterId);
    const planned = Array.from({ length: a.setCount }, () => ({ id: tx.uuid(), type: 'main' as const, values: a.defaults, restSec: a.restSec, note: '', doneAt: null, templateSetId: null, turn: null }));
    const [e] = await ruled(tx, w.started_at, entry, [{ ...a, templateExerciseId: null, supersetId: null, progression: null, sets: planned }]);
    const keys = freshKeys(e!.sets.length);
    insertInstance(tx, instanceRows(e!, { table: 'workout', id: input.workoutId }, position, e!.sets.map((s, i) => ({ ...s, position: keys[i]! }))), true);
    touch(tx, input.workoutId);
    return { instanceId: a.id, notices: [] };
  },
});

export const removeWorkoutExercise = defineCommand({
  name: 'remove_workout_exercise',
  title: 'Remove an exercise from a workout',
  description: 'Removes an exercise and its sets from a workout.',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    if (e.superset_id) {
      const cur = (await workoutById(tx, e.workout_id))!.value;
      await tx.put('workout', cur, { ...cur, exercises: withoutExercise(cur.exercises, e.id), updatedAt: tx.now });
      return { notices: [] };
    }
    tx.delete('workout_exercises', { id: e.id });
    touch(tx, e.workout_id);
    return { notices: [] };
  },
});

/** The plan with an exercise (its whole superset) after another one's block; null = first. */
export function movedAfter<E extends WorkoutExercise>(exercises: readonly E[], instanceId: string, afterId: string | null): E[] {
  const blocks = blocksOf(exercises);
  const at = (id: string) => blocks.findIndex((b) => b.exercises.some((e) => e.id === id));
  if (afterId !== null && at(afterId) < 0) throw new CommandError('invalid', `No sibling with id ${afterId}`, { path: ['afterId'] });
  if (afterId === null) return withBlockMoved(exercises, instanceId, 0);
  const [from, to] = [at(instanceId), at(afterId)];
  // Taken out first, so a block after it is one place earlier; after itself, it stays.
  return from === to ? [...exercises] : withBlockMoved(exercises, instanceId, to < from ? to + 1 : to);
}

export const moveWorkoutExercise = defineCommand({
  name: 'move_workout_exercise',
  title: 'Move an exercise in a workout',
  description: 'Moves an exercise after another (null: first). Supersets move whole: with the exercise, and to after the whole one the other is in.',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), afterId: z.uuid().nullable() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    const cur = (await workoutById(tx, e.workout_id))!.value;
    await tx.put('workout', cur, { ...cur, exercises: movedAfter(cur.exercises, e.id, input.afterId), updatedAt: tx.now });
    return { notices: [] };
  },
});

/**
 * An instance swapped for another exercise (the picker's Replace): the instance and its set ids stay
 * (a template and the workouts from it still know them), and so do the set count, set types the new
 * exercise offers, rests and notes; values start again from the new exercise's defaults (its columns
 * may differ), units from its saved settings, and a set with no rest takes its saved rest.
 */
export function replacedExercise<E extends WorkoutExercise>(e: E, entry: LibraryEntry): E {
  const a = addedExercise(entry, e.id);
  const keep = (t: WorkoutExercise['sets'][number]['type']) => (a.setTypes.includes(t) ? t : 'main');
  const values = Object.fromEntries(a.metrics.filter((m) => a.defaults[m] != null).map((m) => [m, a.defaults[m]!]));
  return {
    ...e,
    exerciseId: a.exerciseId,
    name: a.name,
    metrics: a.metrics,
    setTypes: a.setTypes,
    display: a.display,
    progression: null,
    sets: e.sets.map((s) => ({ ...s, type: keep(s.type), values: { ...values }, restSec: s.restSec ?? (e.supersetId ? null : a.restSec), doneAt: null })),
  };
}

export const replaceWorkoutExercise = defineCommand({
  name: 'replace_workout_exercise',
  title: 'Swap an exercise in a workout',
  description: "Swaps an exercise of a workout for another, keeping its sets (values start from the new exercise, or from its progression rule).",
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), exerciseId: exerciseSchema.shape.id }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    const cur = (await workoutById(tx, e.workout_id))!.value;
    const entry = await addable(tx, input.exerciseId);
    // In the whole plan, so it keeps its place in a superset.
    const exercises = await ruled(tx, cur.startedAt, entry, cur.exercises.map((x) => (x.id === e.id ? replacedExercise(x, entry) : x)), e.id);
    await tx.put('workout', cur, { ...cur, exercises, updatedAt: tx.now });
    return { notices: [] };
  },
});

export const displaySchema = z.partialRecord(metricIdSchema, z.string().nullable());

export const updateWorkoutExercise = defineCommand({
  name: 'update_workout_exercise',
  title: "Change an exercise's note or units in a workout",
  description: "Sets the note on an exercise in a workout, or the unit a column shows in (null: the user's own).",
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), note: textInput('workout_exercises', 'note').optional(), display: displaySchema.optional() }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `workout_exercise:${i.instanceId}:${[i.note !== undefined && 'note', ...Object.keys(i.display ?? {})].filter(Boolean).join(',')}`,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    if (input.note !== undefined) tx.update('workout_exercises', { id: e.id }, { note: input.note });
    for (const [m, unit] of Object.entries(input.display ?? {})) {
      const col = await tx.get('workout_exercise_metrics', { workout_exercise_id: e.id, metric_id: m });
      if (!col) throw new CommandError('invalid', `${e.name} has no ${m} column`, { path: ['display', m] });
      tx.update('workout_exercise_metrics', { workout_exercise_id: e.id, metric_id: m }, { display_unit_id: unit });
    }
    touch(tx, e.workout_id);
    return { notices: [] };
  },
});

export const setPatch = {
  type: setTypeIdSchema.optional(),
  values: setValuesInputSchema.optional().describe('Values to set (SI); a column left out keeps its value.'),
  clear: z.array(metricIdSchema).max(METRICS.length).optional().describe('Columns to empty.'),
  restSec: numberInput('workout_sets', 'rest_s', { int: true }).nullable().optional(),
  note: textInput('workout_sets', 'note').optional(),
};

/** Values of a set as columns, each checked against the instance's columns. */
/** A new set's value columns: the values of the set it follows (the usual "same again"), else none. */
export function newSetColumns(prev: Record<string, unknown> | undefined): Record<string, number | null> {
  const out: Record<string, number | null> = Object.fromEntries(metricIdSchema.options.map((m) => [`m_${m}`, null]));
  for (const [c, v] of Object.entries(prev ?? {})) if (c.startsWith('m_')) out[c] = v == null ? null : Number(v);
  return out;
}

export function valueColumns(inst: { name: string; metric_mask: number }, values: Partial<Record<string, number>> = {}, clear: readonly string[] = []) {
  const out: Record<string, number | null> = {};
  for (const [m, v] of Object.entries(values)) {
    if ((inst.metric_mask & metricBitOf(m)) === 0) throw new CommandError('invalid', `${inst.name} doesn't record ${m}`, { path: ['values', m] });
    out[`m_${m}`] = v ?? null;
  }
  for (const m of clear) out[`m_${m}`] = null;
  return out;
}

export async function checkSetType(
  tx: BaseTx,
  table: 'workout_exercise_set_types' | 'template_exercise_set_types',
  instCol: 'workout_exercise_id' | 'template_exercise_id',
  instanceId: string,
  name: string,
  type: string | undefined,
) {
  if (type === undefined) return;
  const ok = await tx.get(table, { [instCol]: instanceId, set_type_id: type } as never);
  if (!ok) throw new CommandError('invalid', `${name} doesn't offer ${type} sets`, { path: ['type'] });
}

export const setCoalesceKey = (prefix: string, i: { setId: string; type?: unknown; values?: object; clear?: readonly string[]; restSec?: unknown; note?: unknown }) =>
  `${prefix}:${i.setId}:${[i.type !== undefined && 'type', ...Object.keys(i.values ?? {}), ...(i.clear ?? []), i.restSec !== undefined && 'rest', i.note !== undefined && 'note'].filter(Boolean).join(',')}`;

/** The place in its superset of a set about to be added after `afterId` (null: first) of its exercise. */
export function turnOfNew(exercises: readonly WorkoutExercise[], instanceId: string, setId: string, afterId: string | null): string | null {
  const added = exercises.map((e) => {
    if (e.id !== instanceId) return e;
    const at = afterId === null ? 0 : e.sets.findIndex((s) => s.id === afterId) + 1;
    const set = { id: setId, type: 'main' as const, values: {}, restSec: null, note: '', doneAt: null, templateSetId: null, turn: null };
    return { ...e, sets: [...e.sets.slice(0, at), set, ...e.sets.slice(at)] };
  });
  return tidySupersets(added).find((e) => e.id === instanceId)!.sets.find((s) => s.id === setId)!.turn;
}

/** A new set copies the last one ("same again"); after a warm-up or a cool-down it is a working set. */
export const nextSetType = (last: string | undefined) => (!last || last === 'warmup' || last === 'cooldown' ? 'main' : last);

export const addWorkoutSet = defineCommand({
  name: 'add_workout_set',
  title: 'Add a set to a workout',
  description: 'Adds a set to an exercise in a workout. Values left out copy the set it follows (none for a first set).',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), afterId: z.uuid().nullable().optional(), ...setPatch }),
  output: z.object({ setId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    const siblings = await tx.select('workout_sets', { workout_exercise_id: e.id }, [
      ['position', 'asc'],
      ['id', 'asc'],
    ]);
    const prev = input.afterId === undefined ? siblings.at(-1) : input.afterId === null ? undefined : siblings.find((s) => s.id === input.afterId);
    await checkSetType(tx, 'workout_exercise_set_types', 'workout_exercise_id', e.id, e.name, input.type);
    const copied = newSetColumns(prev);
    const id = tx.uuid();
    const type = input.type ?? nextSetType(prev?.set_type_id);
    tx.insert('workout_sets', {
      id,
      workout_id: e.workout_id,
      workout_exercise_id: e.id,
      position: await positionAfter(tx, 'workout_sets', { workout_exercise_id: e.id }, input.afterId),
      set_type_id: type,
      metric_mask: e.metric_mask,
      superset_position: e.superset_id ? turnOfNew((await workoutById(tx, e.workout_id))!.value.exercises, e.id, id, prev?.id ?? null) : null,
      ...copied,
      ...valueColumns(e, input.values, input.clear),
      rest_s: input.restSec !== undefined ? input.restSec : (prev?.rest_s ?? null),
      note: input.note ?? '',
      done_at: null,
      template_set_id: null,
    } as never);
    touch(tx, e.workout_id);
    return { setId: id, notices: [] };
  },
});

export const updateWorkoutSet = defineCommand({
  name: 'update_workout_set',
  title: 'Change a set in a workout',
  description: "Changes a set's type, values, rest or note. Only what is sent changes.",
  ...appOnly,
  input: z.strictObject({ setId: z.uuid(), ...setPatch }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => setCoalesceKey('workout_set', i),
  async run(input, tx) {
    const { s } = await setOf(tx, input.setId);
    const e = (await tx.get('workout_exercises', { id: s.workout_exercise_id }))!;
    await checkSetType(tx, 'workout_exercise_set_types', 'workout_exercise_id', e.id, e.name, input.type);
    tx.update('workout_sets', { id: s.id }, { set_type_id: input.type, ...valueColumns(e, input.values, input.clear), rest_s: input.restSec, note: input.note } as never);
    touch(tx, s.workout_id);
    return { notices: [] };
  },
});

export const completeWorkoutSet = defineCommand({
  name: 'complete_workout_set',
  title: 'Tick or untick a set',
  description: 'Marks a set done now (or at `doneAt`), or not done. A done time lies within its workout.',
  ...appOnly,
  input: z.strictObject({ setId: z.uuid(), done: z.boolean(), doneAt: isoTime.optional() }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `workout_set_done:${i.setId}`,
  async run(input, tx) {
    const { s, w } = await setOf(tx, input.setId);
    const at = input.done ? (input.doneAt ?? tx.now) : null;
    if (at) checkDoneAt({ startedAt: w.started_at, endedAt: w.ended_at }, at, ['doneAt']);
    tx.update('workout_sets', { id: s.id }, { done_at: at });
    touch(tx, s.workout_id);
    return { notices: [] };
  },
});

export const removeWorkoutSet = defineCommand({
  name: 'remove_workout_set',
  title: 'Remove a set from a workout',
  description: 'Removes a set (and any medal it holds).',
  ...appOnly,
  input: z.strictObject({ setId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const { s } = await setOf(tx, input.setId);
    const cur = (await workoutById(tx, s.workout_id))!.value;
    await tx.put('workout', cur, { ...cur, exercises: withoutSet(cur.exercises, s.id), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const setWorkoutSuperset = defineCommand({
  name: 'set_workout_superset',
  title: 'Make or change a superset in a workout',
  description: 'Puts exercises of a workout in a superset, in this order, standing where the first of them stood; or changes one: who is in it, and the order its sets are done in.',
  ...appOnly,
  input: z.strictObject({ workoutId: z.uuid(), ...supersetFields }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    await workoutRow(tx, input.workoutId);
    const cur = (await workoutById(tx, input.workoutId))!.value;
    await tx.put('workout', cur, { ...cur, exercises: supersetMade(cur.exercises, input, tx), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const addWorkoutRound = defineCommand({
  name: 'add_workout_round',
  title: 'Add a round to a superset in a workout',
  description: 'One more round of the superset the exercise is in: each exercise does its last round again, and the rest comes after it.',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    const cur = (await workoutById(tx, e.workout_id))!.value;
    await tx.put('workout', cur, { ...cur, exercises: withRoundAdded(cur.exercises, e.id, () => tx.uuid()), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const splitWorkoutSuperset = defineCommand({
  name: 'split_workout_superset',
  title: 'Split up a superset in a workout',
  description: 'Each exercise of the superset is by itself again, with the rest of its rounds after every set.',
  ...appOnly,
  input: z.strictObject(splitFields),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await instanceOf(tx, input.instanceId);
    const cur = (await workoutById(tx, e.workout_id))!.value;
    await tx.put('workout', cur, { ...cur, exercises: supersetSplit(cur.exercises, input), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const updateWorkoutDetails = defineCommand({
  name: 'update_workout_details',
  title: "Change a workout's name, note, audience, friends or times",
  description: `Changes a workout's own fields. Times keep it at most ${WORKOUT_MAX_HOURS} hours long with every set done within it.`,
  ...appOnly,
  input: z.strictObject({
    workoutId: z.uuid(),
    name: textInput('workouts', 'name', { trim: true }).optional(),
    note: workoutNote.optional(),
    audience: z.enum(['default', 'only_me', 'friends', 'everyone']).optional(),
    companions: z.array(z.uuid()).max(COMPANIONS_MAX).optional().describe('The friends who trained with you: the whole list.'),
    startedAt: isoTime.optional(),
    endedAt: isoTime.optional(),
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) =>
    `workout:${i.workoutId}:${Object.keys(i)
      .filter((k) => k !== 'workoutId')
      .sort()
      .join(',')}`,
  async run(input, tx) {
    const cur = await workoutById(tx, input.workoutId);
    if (!cur) throw new CommandError('not_found', `No workout with id ${input.workoutId}`, { path: ['workoutId'], entity: 'workout', id: input.workoutId });
    const w = cur.value;
    const startedAt = input.startedAt ?? w.startedAt;
    const endedAt = input.endedAt ?? w.endedAt;
    if (input.startedAt || input.endedAt) {
      if (endedAt) checkWorkoutTimes(startedAt, endedAt, tx.now);
      w.exercises.forEach((e, i) =>
        e.sets.forEach((s, j) => {
          if (s.doneAt) checkDoneAt({ startedAt, endedAt }, s.doneAt, ['exercises', i, 'sets', j, 'doneAt']);
        }),
      );
    }
    if (w.endedAt != null && input.name !== undefined && !input.name) throw new CommandError('invalid', 'A finished workout needs a name', { path: ['name'] });
    const next: Workout = {
      ...w,
      name: input.name ?? w.name,
      note: input.note ?? w.note,
      audience: input.audience ?? w.audience,
      companions: input.companions ? [...new Set(input.companions)].sort() : w.companions,
      startedAt,
      endedAt,
      updatedAt: tx.now,
    };
    await tx.put('workout', w, next);
    if (input.companions && w.endedAt) announce(tx, w.id);
    return { notices: [] };
  },
});

export const finishWorkout = defineCommand({
  name: 'finish_workout',
  title: 'Finish a workout',
  description:
    `Ends a running workout: it keeps only done sets, takes the latest weigh-in at or before its start as its body weight, and earns its medals. One left running for more than ${WORKOUT_MAX_HOURS} hours ends at its last done set (or ${WORKOUT_MAX_HOURS} hours after its start when none was done), and a notice says so.`,
  ...appOnly,
  input: z.strictObject({ workoutId: z.uuid(), name: workoutName.optional(), endedAt: isoTime.optional() }),
  output: z.object({ endedAt: z.string(), medals: z.number(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const cur = await workoutById(tx, input.workoutId);
    if (!cur) throw new CommandError('not_found', `No workout with id ${input.workoutId}`, { path: ['workoutId'], entity: 'workout', id: input.workoutId });
    const w = cur.value;
    if (w.endedAt) throw new CommandError('conflict', `It finished at ${w.endedAt}`, { entity: 'workout', id: w.id });
    const name = input.name ?? w.name;
    if (!name) throw new CommandError('invalid', 'A finished workout needs a name', { path: ['name'] });
    // Tidied below: an exercise whose others in the superset weren't done is one by itself.
    const exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.doneAt) })).filter((e) => e.sets.length);
    const start = Date.parse(w.startedAt);
    let end = Date.parse(input.endedAt ?? tx.now);
    const lastDone = Math.max(start, ...exercises.flatMap((e) => e.sets.map((s) => Date.parse(s.doneAt!))));
    if (end < lastDone) end = lastDone;
    if (end - start > WORKOUT_MAX_MS) {
      const capped = exercises.length ? lastDone : start + WORKOUT_MAX_MS;
      tx.notice({
        code: 'ended_at_last_set',
        message: exercises.length
          ? `It ran for more than ${WORKOUT_MAX_HOURS} hours, so it ends at its last done set (${atWorkoutOffset(new Date(capped).toISOString(), w.startedAt)}).`
          : `It ran for more than ${WORKOUT_MAX_HOURS} hours with no set done, so it ends ${WORKOUT_MAX_HOURS} hours after its start.`,
      });
      end = capped;
    }
    const endedAt = atWorkoutOffset(new Date(end).toISOString(), w.startedAt);
    const weighIn = await latestWeighIn(tx, w.startedAt);
    // Only the facts of the exercises it holds: the phone runs this too, and the catalogue is large.
    const library = await libraryFor(
      tx,
      exercises.map((e) => e.exerciseId),
    );
    const draft: Workout = { ...w, name, endedAt, exercises: tidySupersets(exercises), bodyMassKg: weighIn?.massKg ?? null, bodyMassWeighInId: weighIn?.id ?? null, updatedAt: tx.now };
    const done = await withMedals(tx, draft, library);
    await tx.put('workout', w, done);
    announce(tx, w.id);
    return { endedAt, medals: done.records.length, notices: [] };
  },
});

export const discardWorkout = defineCommand({
  name: 'discard_workout',
  title: 'Discard a running workout',
  description: 'Deletes a workout that is still running, and everything in it.',
  ...appOnly,
  input: z.strictObject({ workoutId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const w = await workoutRow(tx, input.workoutId);
    if (w.ended_at != null) throw new CommandError('conflict', 'It has finished: delete it instead.', { entity: 'workout', id: w.id });
    tx.delete('workouts', { id: w.id });
    return { notices: [] };
  },
});

export const WORKOUT_COMMANDS = [
  listWorkouts,
  getWorkout,
  logWorkout,
  updateWorkout,
  deleteWorkout,
  startWorkout,
  addWorkoutExercise,
  removeWorkoutExercise,
  moveWorkoutExercise,
  replaceWorkoutExercise,
  updateWorkoutExercise,
  addWorkoutSet,
  updateWorkoutSet,
  completeWorkoutSet,
  removeWorkoutSet,
  setWorkoutSuperset,
  splitWorkoutSuperset,
  addWorkoutRound,
  updateWorkoutDetails,
  finishWorkout,
  discardWorkout,
];
