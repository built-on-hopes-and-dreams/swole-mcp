/**
 * Workout commands: read the log, log a past workout, fix or delete a finished one. A workout
 * running on the phone is the phone's: agents can't change it until it's finished. Medals are
 * worked out exactly as the phone does when a workout finishes (rankWorkout, ADR 0024).
 */
import { z } from 'zod';
import { factsOrLogged, rankWorkout, workoutEntries, type PerfFacts } from '../performance.ts';
import { dateKeyAt } from '../calendar.ts';
import { doneOccurrences, resolveRoutine, scheduledRefSchema } from '../routines.ts';
import { workoutSchema, type Workout } from '../workout.ts';
import { CommandError, defineCommand, idempotencyKeySchema, live, noticeSchema, sameVersion, versionSchema, type CommandContext, type Loaded } from './define.ts';
import { buildExercises, loadLibrary, planOut, workoutExerciseInput, type LibraryEntry, type WorkoutExerciseInput } from './plan.ts';

const isoTime = z.iso.datetime({ offset: true });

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
const summary = (w: Loaded<'workout'>) => ({
  id: w.id,
  version: w.version,
  name: w.doc.name,
  startedAt: w.doc.startedAt,
  endedAt: w.doc.endedAt,
  templateId: w.doc.templateId,
  scheduled: w.doc.scheduled,
  exercises: w.doc.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: e.sets.length })),
  medals: w.doc.records.length,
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

const factsLookup = (library: ReadonlyMap<string, LibraryEntry>) => (id: string): PerfFacts | undefined => {
  const e = library.get(id)?.exercise;
  return e ? { metrics: e.metrics, bodyFraction: e.bodyFraction } : undefined;
};

/** The medals `w` earns against the finished workouts that started before it (as on the phone). */
async function rank(ctx: CommandContext, w: Workout, library: ReadonlyMap<string, LibraryEntry>, fallbackKg: number | null) {
  const factsOf = factsOrLogged(factsLookup(library));
  const ids = [...new Set(w.exercises.map((e) => e.exerciseId))];
  const before = new Map<string, Workout[]>();
  for (const id of ids) {
    const ws = await ctx.workouts({ exerciseId: id, finishedOnly: true, before: w.startedAt, limit: null });
    // Same start: the lower id counts as earlier (as on the phone).
    const next = new Date(Date.parse(w.startedAt) + 1).toISOString();
    const same = (await ctx.workouts({ exerciseId: id, finishedOnly: true, after: w.startedAt, before: next, limit: null })).filter((x) => x.id < w.id);
    before.set(id, [...ws, ...same].filter((x) => x.id !== w.id).map((x) => x.doc));
  }
  return rankWorkout(
    w,
    (id) => (before.get(id) ?? []).flatMap((x) => workoutEntries(x, id, factsOf(id, x), x.bodyMassKg ?? fallbackKg)),
    factsOf,
    w.bodyMassKg ?? fallbackKg,
  ).records;
}

function checkTimes(startedAt: string, endedAt: string, now: string, path: string[] = []) {
  if (Date.parse(endedAt) <= Date.parse(startedAt)) throw new CommandError('invalid', 'It ends before it starts', { path: [...path, 'endedAt'] });
  if (Date.parse(endedAt) > Date.parse(now)) throw new CommandError('invalid', `It ends in the future (now is ${now})`, { path: [...path, 'endedAt'] });
}

function exercisesOf(input: readonly WorkoutExerciseInput[], prev: Workout['exercises'] | null, library: ReadonlyMap<string, LibraryEntry>, ctx: CommandContext, startedAt: string, endedAt: string) {
  input.forEach((e, i) => {
    if (e.sets.length === 0) throw new CommandError('invalid', 'A finished workout keeps only done sets: give each exercise at least one set, or leave it out', { path: ['exercises', i, 'sets'] });
  });
  return buildExercises(input, prev, library, ctx, (s, path, kept) => {
    const at = s.doneAt ?? kept?.doneAt ?? endedAt;
    if (Date.parse(at) < Date.parse(startedAt) || Date.parse(at) > Date.parse(endedAt))
      throw new CommandError('invalid', `doneAt must be within the workout (${startedAt} to ${endedAt})`, { path: [...path, 'doneAt'] });
    return new Date(Date.parse(at)).toISOString();
  });
}

async function linkTemplate(ctx: CommandContext, templateId: string | null) {
  if (templateId == null) return { templateId: null, templateUpdatedAt: null };
  const t = await ctx.get('template', templateId, { withDeleted: true });
  if (!t) throw new CommandError('not_found', `No template with id ${templateId}`, { path: ['templateId'], entity: 'template', id: templateId });
  return { templateId, templateUpdatedAt: t.doc.updatedAt };
}

async function checkScheduled(ctx: CommandContext, ref: z.output<typeof scheduledRefSchema> | null, selfId: string | null) {
  if (ref == null) return;
  const r = live(await ctx.get('routine', ref.routineId), 'routine', ref.routineId, ['scheduled', 'routineId']);
  const ws = (await ctx.workouts({ routineId: r.id, finishedOnly: true, limit: null })).filter((w) => w.id !== selfId);
  const done = doneOccurrences(r.doc, ws.map((w) => ({ startedAt: w.doc.startedAt, endedAt: w.doc.endedAt, scheduled: w.doc.scheduled })));
  const plan = resolveRoutine(r.doc, done, dateKeyAt(Date.parse(ctx.now), r.doc.timeZone));
  const o = plan.occurrences.find((x) => x.occurrence === ref.occurrence) ?? plan.missed.find((x) => x.occurrence === ref.occurrence);
  if (!o) throw new CommandError('invalid', `Routine "${r.doc.name}" has no planned workout ${ref.occurrence}. Use get_routine for its occurrences.`, { path: ['scheduled', 'occurrence'] });
  if (done.has(ref.occurrence)) ctx.notice({ code: 'already_done', message: `Workout ${ref.occurrence} of "${r.doc.name}" was already done on ${done.get(ref.occurrence)}.`, path: ['scheduled'] });
}

export const listWorkouts = defineCommand({
  name: 'list_workouts',
  title: 'List workouts',
  description:
    'Your workouts, newest first: name, times, exercises with set counts, medals. Filter by time and exercise. For the next page, pass the last startedAt as `before`. A workout with endedAt null is running on the phone.',
  scopes: ['read'],
  input: z.strictObject({
    before: isoTime.optional().describe('Only workouts started before this time.'),
    after: isoTime.optional().describe('Only workouts started at or after this time.'),
    exerciseId: z.string().min(1).max(80).optional().describe('Only workouts with this exercise.'),
    limit: z.number().int().min(1).max(100).default(20),
  }),
  output: z.object({ workouts: z.array(summaryOut), more: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const ws = await ctx.workouts({ before: input.before, after: input.after, exerciseId: input.exerciseId, limit: input.limit + 1 });
    return { workouts: ws.slice(0, input.limit).map(summary), more: ws.length > input.limit };
  },
});

export const getWorkout = defineCommand({
  name: 'get_workout',
  title: 'Get a workout',
  description: 'One workout in full: every exercise and set with values (SI), rests, notes, when each set was done, and its medals.',
  scopes: ['read'],
  input: z.strictObject({ workoutId: z.uuid() }),
  output: z.object({ workout: workoutOut, deleted: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run({ workoutId }, ctx) {
    const w = await ctx.get('workout', workoutId, { withDeleted: true });
    if (!w) throw new CommandError('not_found', `No workout with id ${workoutId}`, { path: ['workoutId'], entity: 'workout', id: workoutId });
    return { workout: workoutView(w.doc, w.version), deleted: w.deleted };
  },
});

export const logWorkout = defineCommand({
  name: 'log_workout',
  title: 'Log a past workout',
  description:
    "Adds a workout that already happened, with only the sets that were done. Medals are worked out against your earlier workouts, as when a workout finishes on the phone. Body weight defaults to the profile's.",
  scopes: ['write:workouts'],
  input: z.strictObject({
    name: z.string().trim().min(1).max(80).describe('The workout name. Spaces at either end are removed.'),
    note: z.string().max(4000).default(''),
    startedAt: isoTime,
    endedAt: isoTime,
    bodyMassKg: z.number().min(20).max(400).nullable().optional().describe("Body weight that day in kg. Omit to use the profile's."),
    templateId: z.uuid().nullable().default(null).describe('The template it followed, if any.'),
    scheduled: z
      .strictObject({ routineId: z.uuid(), occurrence: z.number().int().min(0).max(100_000) })
      .nullable()
      .default(null)
      .describe('The routine workout it did (occurrence from get_routine), if any.'),
    exercises: z.array(workoutExerciseInput).min(1).max(40),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    checkTimes(input.startedAt, input.endedAt, ctx.now);
    const startedAt = new Date(Date.parse(input.startedAt)).toISOString();
    const endedAt = new Date(Date.parse(input.endedAt)).toISOString();
    const [library, profile] = await Promise.all([loadLibrary(ctx), ctx.profile()]);
    await checkScheduled(ctx, input.scheduled, null);
    const draft = workoutSchema.parse({
      id: ctx.uuid(),
      name: input.name,
      note: input.note,
      ...(await linkTemplate(ctx, input.templateId)),
      scheduled: input.scheduled,
      startedAt,
      endedAt,
      bodyMassKg: input.bodyMassKg === undefined ? profile.bodyMassKg : input.bodyMassKg,
      exercises: exercisesOf(input.exercises, null, library, ctx, startedAt, endedAt),
      records: [],
      updatedAt: ctx.now,
    });
    const doc = workoutSchema.parse({ ...draft, records: await rank(ctx, draft, library, profile.bodyMassKg) });
    ctx.put('workout', doc, null);
    return { workout: workoutView(doc, ctx.now), notices: [] };
  },
});

export const updateWorkout = defineCommand({
  name: 'update_workout',
  title: 'Fix a finished workout',
  description:
    "Changes a finished workout. Send only what changes; `exercises`, when sent, is the whole list (keep exercises and sets by their ids). Its medals are worked out again against the workouts before it. Medals already stored on later workouts don't change. A workout still running on the phone can't be changed.",
  scopes: ['write:workouts'],
  input: z.strictObject({
    workoutId: z.uuid(),
    version: versionSchema,
    name: z.string().trim().min(1).max(80).optional().describe('A new name. Spaces at either end are removed.'),
    note: z.string().max(4000).optional(),
    startedAt: isoTime.optional(),
    endedAt: isoTime.optional(),
    bodyMassKg: z.number().min(20).max(400).nullable().optional(),
    exercises: z.array(workoutExerciseInput).min(1).max(40).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('workout', input.workoutId), 'workout', input.workoutId, ['workoutId']);
    sameVersion(cur, input.version, 'workout');
    if (cur.doc.endedAt == null) throw new CommandError('in_progress', 'This workout is running on the phone. It can be changed once it is finished.', { entity: 'workout', id: cur.id });
    const startedAt = new Date(Date.parse(input.startedAt ?? cur.doc.startedAt)).toISOString();
    const endedAt = new Date(Date.parse(input.endedAt ?? cur.doc.endedAt)).toISOString();
    checkTimes(startedAt, endedAt, ctx.now);
    const [library, profile] = await Promise.all([loadLibrary(ctx), ctx.profile()]);
    const exercises = input.exercises
      ? exercisesOf(input.exercises, cur.doc.exercises, library, ctx, startedAt, endedAt)
      : cur.doc.exercises.map((e, i) => {
          for (const [j, s] of e.sets.entries())
            if (s.doneAt && (s.doneAt < startedAt || s.doneAt > endedAt))
              throw new CommandError('invalid', `Set ${s.id} was done at ${s.doneAt}, outside the new times. Send exercises with new doneAt values too.`, { path: ['exercises', i, 'sets', j, 'doneAt'] });
          return e;
        });
    const draft = workoutSchema.parse({
      ...cur.doc,
      name: input.name ?? cur.doc.name,
      note: input.note ?? cur.doc.note,
      startedAt,
      endedAt,
      bodyMassKg: input.bodyMassKg === undefined ? cur.doc.bodyMassKg : input.bodyMassKg,
      exercises,
      updatedAt: ctx.now,
    });
    const doc = workoutSchema.parse({ ...draft, records: await rank(ctx, draft, library, profile.bodyMassKg) });
    ctx.put('workout', doc, cur.version);
    return { workout: workoutView(doc, ctx.now), notices: [] };
  },
});

export const deleteWorkout = defineCommand({
  name: 'delete_workout',
  title: 'Delete a workout',
  description: "Deletes a finished workout from the log (its stats and charts update). A workout running on the phone can't be deleted. undo_change brings it back.",
  scopes: ['write:workouts'],
  input: z.strictObject({ workoutId: z.uuid(), version: versionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string(), startedAt: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('workout', input.workoutId), 'workout', input.workoutId, ['workoutId']);
    sameVersion(cur, input.version, 'workout');
    if (cur.doc.endedAt == null) throw new CommandError('in_progress', 'This workout is running on the phone.', { entity: 'workout', id: cur.id });
    ctx.remove('workout', cur.id, cur.version);
    return { deleted: { id: cur.id, name: cur.doc.name, startedAt: cur.doc.startedAt }, notices: [] };
  },
});

export const WORKOUT_COMMANDS = [listWorkouts, getWorkout, logWorkout, updateWorkout, deleteWorkout];
