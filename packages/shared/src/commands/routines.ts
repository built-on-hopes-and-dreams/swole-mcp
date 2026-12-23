/**
 * Routine commands. Where workouts land, what was missed and what an edit keeps are worked out by
 * the same functions the phone uses (routines.ts): the agent decides the plan, never the dates.
 */
import { z } from 'zod';
import { WEEKDAYS, dateKeyAt, dateKeySchema, timeZoneSchema } from '../calendar.ts';
import {
  MISSED_POLICIES,
  ROTATION_STEPS_MAX,
  replanRoutine,
  resolveRoutine,
  routinePlanKey,
  routineProblem,
  routineSchema,
  routineTemplateIds,
  type Routine,
} from '../routines.ts';
import type { BaseTx } from '../db/tx.ts';
import { compareInstants } from '../db/time.ts';
import { textInput } from '../db/limits.ts';
import { liveRoutine, routineDone } from './data.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';

const weekday = z.enum(WEEKDAYS);
const scheduleInput = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('weekly'),
      days: z.partialRecord(weekday, z.uuid()).describe('Template id per weekday, e.g. {"mon":"<push id>","thu":"<pull id>"}.'),
    }),
    z.strictObject({
      kind: z.literal('rotation'),
      days: z.array(weekday).max(WEEKDAYS.length).describe('Training weekdays.'),
      sequence: z.array(z.uuid()).max(ROTATION_STEPS_MAX).describe('Template ids done in this order on the training days, round and round.'),
    }),
  ])
  .describe('weekly: a template on fixed weekdays. rotation: a list of templates walked through on the training days.');

const fields = {
  name: textInput('routines', 'name', { trim: true }).describe('The routine name. Spaces at either end are removed.'),
  note: textInput('routines', 'note'),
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
type WriteOut = z.input<typeof writeOut>;
const storedRoutine = async (out: WriteOut, tx: BaseTx): Promise<WriteOut> => {
  const r = await liveRoutine(tx, out.routine.id, ['routineId']);
  return { ...out, routine: routineView(r.value, r.version) };
};

async function checkTemplates(tx: BaseTx, r: Pick<Routine, 'schedule'>) {
  const live = new Set((await tx.select('templates', { archived_at: null })).map((t) => t.id));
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
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({ routines: z.array(routineOut) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, tx) {
    const all = await tx.aggregateList('routine', { archived_at: null });
    return { routines: all.sort((a, b) => compareInstants(b.value.updatedAt, a.value.updatedAt)).map((r) => routineView(r.value, String(r.root.version))) };
  },
});

export const getRoutine = defineCommand({
  name: 'get_routine',
  title: 'Get a routine and its days',
  description:
    "One routine with its plan worked out for today in its time zone: each planned workout (occurrence) with its template, day and status (done, due, upcoming, missed, dropped), the training days missed under carry, and what happened before the last edit (history).",
  actors: ['app', 'agent'],
  runsOn: 'both',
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
  async run({ routineId }, tx) {
    const r = await tx.aggregateEntry('routine', { id: routineId });
    if (!r) throw new CommandError('not_found', `No routine with id ${routineId}`, { path: ['routineId'], entity: 'routine', id: routineId });
    const today = dateKeyAt(Date.parse(tx.now), r.value.timeZone);
    const resolved = resolveRoutine(r.value, await routineDone(tx, r.value), today);
    const names = new Map((await tx.select('templates')).map((t) => [t.id, t.name]));
    return {
      routine: routineView(r.value, String(r.root.version)),
      deleted: r.root.archived_at != null,
      today,
      occurrences: resolved.occurrences.map((o) => ({ ...o, templateName: names.get(o.templateId) ?? null })),
      missedDays: resolved.missed,
      history: r.value.history,
    };
  },
});

export const createRoutine = defineCommand({
  name: 'create_routine',
  title: 'Create a routine',
  description: 'Lays templates onto training days. The phone shows the days and sends reminders. Templates must exist (list_templates).',
  actors: ['app', 'agent'],
  runsOn: 'both',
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
  async run(input, tx) {
    const doc = routineSchema.parse({
      id: tx.uuid(),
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
      createdAt: tx.now,
      updatedAt: tx.now,
    });
    checkProblem(doc);
    await checkTemplates(tx, doc);
    await tx.put('routine', null, doc);
    return { routine: routineView(doc, tx.newVersion()), notices: [] };
  },
  stored: storedRoutine,
});

export const updateRoutine = defineCommand({
  name: 'update_routine',
  title: 'Change a routine',
  description:
    "Changes a running routine. Send only what changes. If the change moves workouts after the routine started, what already happened is kept (done, missed and skipped days go into its history) and the new plan counts from today, as when the user edits it on the phone. The time zone can't change.",
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:routines'],
  input: z.strictObject({
    routineId: z.uuid(),
    version: optionalVersionSchema,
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
  async run(input, tx) {
    const cur = (await liveRoutine(tx, input.routineId, ['routineId'])).value;
    await checkVersion(tx, 'routines', { id: cur.id }, input.version, 'routine');
    if (cur.endedAt) throw new CommandError('conflict', `Routine "${cur.name}" has ended; create a new one instead.`, { entity: 'routine', id: cur.id });
    const { routineId: _id, version: _v, idempotencyKey: _k, ...changes } = input;
    const next = routineSchema.parse({ ...cur, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)), updatedAt: tx.now });
    checkProblem(next);
    await checkTemplates(tx, next);
    const today = dateKeyAt(Date.parse(tx.now), cur.timeZone);
    const doc = routineSchema.parse({ ...replanRoutine(cur, next, await routineDone(tx, cur), today), updatedAt: tx.now });
    if (routinePlanKey(cur) !== routinePlanKey(doc) && today >= cur.startDate)
      tx.notice({
        code: 'replanned',
        message: 'The plan moved: what happened so far is kept in history and the new plan counts from ' + (doc.planFrom ?? today) + '. A workout running on the phone for this routine right now may stop counting toward it.',
      });
    await tx.put('routine', cur, doc);
    const version = tx.newVersion();
    if (tx.actor.kind === 'app' && routinePlanKey(cur) !== routinePlanKey(doc)) await keepRunningOnPlan(tx, doc);
    return { routine: routineView(doc, version), notices: [] };
  },
  stored: storedRoutine,
});

/**
 * The phone's own edit can move the plan under a workout running for it: keep that workout on today's
 * workout for the same template under the new plan, or stop it counting for the routine. (An agent
 * never changes a running workout: its notice says it may stop counting.)
 */
async function keepRunningOnPlan(tx: BaseTx, r: Routine) {
  const running = await tx.select('workouts', { routine_id: r.id, ended_at: null });
  if (!running.length) return;
  const due = resolveRoutine(r, await routineDone(tx, r), dateKeyAt(Date.parse(tx.now), r.timeZone)).occurrences.filter((x) => x.status === 'due');
  for (const w of running) {
    const mine = due.filter((x) => x.templateId === w.template_id);
    const pick = mine.find((x) => x.occurrence === w.routine_occurrence) ?? mine[0] ?? null;
    if (pick?.occurrence === w.routine_occurrence) continue;
    tx.update('workouts', { id: w.id }, pick ? { routine_occurrence: pick.occurrence } : { routine_id: null, routine_occurrence: null });
  }
}

export const restoreRoutine = defineCommand({
  name: 'restore_routine',
  title: 'Restore a deleted routine',
  description: 'Brings a deleted routine back, with its history.',
  actors: ['app'],
  runsOn: 'both',
  scopes: ['write:routines'],
  input: z.strictObject({ routineId: z.uuid() }),
  output: z.object({ notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const r = await tx.get('routines', { id: input.routineId });
    if (!r) throw new CommandError('not_found', `No routine with id ${input.routineId}`, { path: ['routineId'], entity: 'routine', id: input.routineId });
    if (r.archived_at != null) tx.update('routines', { id: r.id }, { archived_at: null, updated_at: tx.now });
    return { notices: [] };
  },
});

export const endRoutine = defineCommand({
  name: 'end_routine',
  title: 'End a routine',
  description: 'Ends a routine now: no more planned workouts or reminders. Its past stays. Ending one that already ended changes nothing.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:routines'],
  input: z.strictObject({ routineId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const cur = await liveRoutine(tx, input.routineId, ['routineId']);
    await checkVersion(tx, 'routines', { id: cur.value.id }, input.version, 'routine');
    if (cur.value.endedAt) return { routine: routineView(cur.value, cur.version), notices: [{ code: 'already_ended', message: `It ended at ${cur.value.endedAt}.` }] };
    const doc = routineSchema.parse({ ...cur.value, endedAt: tx.now, updatedAt: tx.now });
    await tx.put('routine', cur.value, doc);
    return { routine: routineView(doc, tx.newVersion()), notices: [] };
  },
  stored: storedRoutine,
});

export const deleteRoutine = defineCommand({
  name: 'delete_routine',
  title: 'Delete a routine',
  description: 'Deletes a routine and its reminders. Workouts done for it stay. undo_change brings it back.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:routines'],
  input: z.strictObject({ routineId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, tx) {
    const cur = (await liveRoutine(tx, input.routineId, ['routineId'])).value;
    await checkVersion(tx, 'routines', { id: cur.id }, input.version, 'routine');
    tx.update('routines', { id: cur.id }, { archived_at: tx.now, updated_at: tx.now });
    return { deleted: { id: cur.id, name: cur.name }, notices: [] };
  },
});

export const ROUTINE_COMMANDS = [listRoutines, getRoutine, createRoutine, updateRoutine, endRoutine, deleteRoutine, restoreRoutine];
