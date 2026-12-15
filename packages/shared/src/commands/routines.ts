/**
 * Routine commands. Where workouts land, what was missed and what an edit keeps are worked out by
 * the same functions the phone uses (routines.ts): the agent decides the plan, never the dates.
 */
import { z } from 'zod';
import { WEEKDAYS, dateKeyAt, dateKeySchema, timeZoneSchema } from '../calendar.ts';
import {
  MISSED_POLICIES,
  doneOccurrences,
  replanRoutine,
  resolveRoutine,
  routinePlanKey,
  routineProblem,
  routineSchema,
  routineTemplateIds,
  type Routine,
} from '../routines.ts';
import { CommandError, defineCommand, idempotencyKeySchema, live, noticeSchema, sameVersion, versionSchema, type CommandContext } from './define.ts';

const weekday = z.enum(WEEKDAYS);
const scheduleInput = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('weekly'),
      days: z.partialRecord(weekday, z.uuid()).describe('Template id per weekday, e.g. {"mon":"<push id>","thu":"<pull id>"}.'),
    }),
    z.strictObject({
      kind: z.literal('rotation'),
      days: z.array(weekday).max(7).describe('Training weekdays.'),
      sequence: z.array(z.uuid()).max(30).describe('Template ids done in this order on the training days, round and round.'),
    }),
  ])
  .describe('weekly: a template on fixed weekdays. rotation: a list of templates walked through on the training days.');

const fields = {
  name: z.string().trim().min(1).max(80).describe('The routine name. Spaces at either end are removed.'),
  note: z.string().max(2000),
  schedule: scheduleInput,
  missedPolicy: z
    .enum(MISSED_POLICIES)
    .describe('When a training day passes without its workout. skip: that workout is skipped. carry: it moves to the next training day and the rest move back; what no longer fits before the end date drops. carry-extend: like carry, but the end date moves out until all are done (needs an end date).'),
  startDate: dateKeySchema.describe('First day, YYYY-MM-DD in the routine time zone.'),
  endDate: dateKeySchema.nullable().describe('Last day (inclusive), or null to keep going until ended.'),
  reminder: z
    .strictObject({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
    .nullable()
    .describe('Phone reminder at "HH:MM" on each training day, or null for none.'),
};

const occurrenceOut = z.object({ occurrence: z.number(), templateId: z.string(), templateName: z.string().nullable(), date: z.string().nullable(), status: z.string() });
const routineOut = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  note: z.string(),
  schedule: z.unknown(),
  missedPolicy: z.string(),
  startDate: z.string(),
  endDate: z.string().nullable(),
  timeZone: z.string(),
  reminder: z.unknown(),
  endedAt: z.string().nullable(),
});
const routineView = (r: Routine, version: string) => ({
  id: r.id,
  version,
  name: r.name,
  note: r.note,
  schedule: r.schedule,
  missedPolicy: r.missedPolicy,
  startDate: r.startDate,
  endDate: r.endDate,
  timeZone: r.timeZone,
  reminder: r.reminder,
  endedAt: r.endedAt,
});
const writeOut = z.object({ routine: routineOut, notices: z.array(noticeSchema) });

/** Which of the routine's planned workouts finished workouts did. */
async function doneFor(ctx: CommandContext, r: Routine) {
  const ws = await ctx.workouts({ routineId: r.id, finishedOnly: true, limit: null });
  return doneOccurrences(
    r,
    ws.map((w) => ({ startedAt: w.doc.startedAt, endedAt: w.doc.endedAt, scheduled: w.doc.scheduled })),
  );
}

async function checkTemplates(ctx: CommandContext, r: Pick<Routine, 'schedule'>) {
  const live = new Set((await ctx.list('template')).map((t) => t.id));
  for (const id of routineTemplateIds(r))
    if (!live.has(id)) throw new CommandError('not_found', `No template with id ${id}. Use list_templates.`, { path: ['schedule'], entity: 'template', id });
}

function checkProblem(r: Routine) {
  const p = routineProblem(r);
  const text: Record<NonNullable<typeof p>, string> = {
    'no-name': 'The routine needs a name',
    'no-days': 'Pick at least one training day',
    'no-templates': 'A rotation needs at least one template',
    'ends-before-start': 'It ends before it starts',
    'open-carry-extend': 'carry-extend needs an end date to push back',
  };
  if (p) throw new CommandError('invalid', text[p], { path: p === 'ends-before-start' ? ['endDate'] : p === 'open-carry-extend' ? ['missedPolicy'] : ['schedule'] });
}

export const listRoutines = defineCommand({
  name: 'list_routines',
  title: 'List routines',
  description: 'Your routines (not deleted), running and ended. Use get_routine for its days.',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({ routines: z.array(routineOut) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, ctx) {
    const all = await ctx.list('routine');
    return { routines: all.sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt)).map((r) => routineView(r.doc, r.version)) };
  },
});

export const getRoutine = defineCommand({
  name: 'get_routine',
  title: 'Get a routine and its days',
  description:
    "One routine with its plan worked out for today in its time zone: each planned workout (occurrence) with its template, day and status (done, due, upcoming, missed, dropped), the training days missed under carry, and what happened before the last edit (history).",
  scopes: ['read'],
  input: z.strictObject({ routineId: z.uuid() }),
  output: z.object({
    routine: routineOut,
    deleted: z.boolean(),
    today: z.string(),
    occurrences: z.array(occurrenceOut),
    missedDays: z.array(z.object({ date: z.string(), occurrence: z.number(), templateId: z.string() })),
    history: z.array(z.unknown()),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run({ routineId }, ctx) {
    const r = await ctx.get('routine', routineId, { withDeleted: true });
    if (!r) throw new CommandError('not_found', `No routine with id ${routineId}`, { path: ['routineId'], entity: 'routine', id: routineId });
    const today = dateKeyAt(Date.parse(ctx.now), r.doc.timeZone);
    const resolved = resolveRoutine(r.doc, await doneFor(ctx, r.doc), today);
    const names = new Map((await ctx.list('template', { withDeleted: true })).map((t) => [t.id, t.doc.name]));
    return {
      routine: routineView(r.doc, r.version),
      deleted: r.deleted,
      today,
      occurrences: resolved.occurrences.map((o) => ({ ...o, templateName: names.get(o.templateId) ?? null })),
      missedDays: resolved.missed,
      history: r.doc.history,
    };
  },
});

export const createRoutine = defineCommand({
  name: 'create_routine',
  title: 'Create a routine',
  description: 'Lays templates onto training days. The phone shows the days and sends reminders. Templates must exist (list_templates).',
  scopes: ['write:routines'],
  input: z.strictObject({
    ...fields,
    note: fields.note.default(''),
    missedPolicy: fields.missedPolicy.default('skip'),
    endDate: fields.endDate.default(null),
    reminder: fields.reminder.default(null),
    timeZone: timeZoneSchema.describe('IANA time zone the days are counted in, e.g. "Asia/Kolkata". Ask the user if you are not sure.'),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const doc = routineSchema.parse({
      id: ctx.uuid(),
      name: input.name,
      note: input.note,
      schedule: input.schedule,
      missedPolicy: input.missedPolicy,
      startDate: input.startDate,
      endDate: input.endDate,
      timeZone: input.timeZone,
      reminder: input.reminder,
      planFrom: null,
      history: [],
      endedAt: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    checkProblem(doc);
    await checkTemplates(ctx, doc);
    ctx.put('routine', doc, null);
    return { routine: routineView(doc, ctx.now), notices: [] };
  },
});

export const updateRoutine = defineCommand({
  name: 'update_routine',
  title: 'Change a routine',
  description:
    "Changes a running routine. Send only what changes. If the change moves workouts after the routine started, what already happened is kept (done, missed and skipped days go into its history) and the new plan counts from today, as when the user edits it on the phone. The time zone can't change.",
  scopes: ['write:routines'],
  input: z.strictObject({
    routineId: z.uuid(),
    version: versionSchema,
    name: fields.name.optional(),
    note: fields.note.optional(),
    schedule: fields.schedule.optional(),
    missedPolicy: fields.missedPolicy.optional(),
    startDate: fields.startDate.optional(),
    endDate: fields.endDate.optional(),
    reminder: fields.reminder.optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('routine', input.routineId), 'routine', input.routineId, ['routineId']);
    sameVersion(cur, input.version, 'routine');
    if (cur.doc.endedAt) throw new CommandError('conflict', `Routine "${cur.doc.name}" has ended; create a new one instead.`, { entity: 'routine', id: cur.id });
    const { routineId: _id, version: _v, idempotencyKey: _k, ...changes } = input;
    const next = routineSchema.parse({ ...cur.doc, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)), updatedAt: ctx.now });
    checkProblem(next);
    await checkTemplates(ctx, next);
    const today = dateKeyAt(Date.parse(ctx.now), cur.doc.timeZone);
    const doc = routineSchema.parse({ ...replanRoutine(cur.doc, next, await doneFor(ctx, cur.doc), today), updatedAt: ctx.now });
    if (routinePlanKey(cur.doc) !== routinePlanKey(doc) && today >= cur.doc.startDate)
      ctx.notice({
        code: 'replanned',
        message: 'The plan moved: what happened so far is kept in history and the new plan counts from ' + (doc.planFrom ?? today) + '. A workout running on the phone for this routine right now may stop counting toward it.',
      });
    ctx.put('routine', doc, cur.version);
    return { routine: routineView(doc, ctx.now), notices: [] };
  },
});

export const endRoutine = defineCommand({
  name: 'end_routine',
  title: 'End a routine',
  description: 'Ends a routine now: no more planned workouts or reminders. Its past stays. Ending one that already ended changes nothing.',
  scopes: ['write:routines'],
  input: z.strictObject({ routineId: z.uuid(), version: versionSchema, idempotencyKey: idempotencyKeySchema }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const cur = live(await ctx.get('routine', input.routineId), 'routine', input.routineId, ['routineId']);
    sameVersion(cur, input.version, 'routine');
    if (cur.doc.endedAt) return { routine: routineView(cur.doc, cur.version), notices: [{ code: 'already_ended', message: `It ended at ${cur.doc.endedAt}.` }] };
    const doc = routineSchema.parse({ ...cur.doc, endedAt: ctx.now, updatedAt: ctx.now });
    ctx.put('routine', doc, cur.version);
    return { routine: routineView(doc, ctx.now), notices: [] };
  },
});

export const deleteRoutine = defineCommand({
  name: 'delete_routine',
  title: 'Delete a routine',
  description: 'Deletes a routine and its reminders. Workouts done for it stay. undo_change brings it back.',
  scopes: ['write:routines'],
  input: z.strictObject({ routineId: z.uuid(), version: versionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('routine', input.routineId), 'routine', input.routineId, ['routineId']);
    sameVersion(cur, input.version, 'routine');
    ctx.remove('routine', cur.id, cur.version);
    return { deleted: { id: cur.id, name: cur.doc.name }, notices: [] };
  },
});

export const ROUTINE_COMMANDS = [listRoutines, getRoutine, createRoutine, updateRoutine, endRoutine, deleteRoutine];
