/**
 * Template commands. A template is a plan: exercises, sets, values and rests, never done. One naming
 * rule for the app and agents (owner's answer O3): a name another live template has is numbered
 * ("Push 2"), never kept, and a `renamed` notice says so. Editors save with the fine-grained commands;
 * agents may replace the whole plan under its version (`update_template`).
 */
import { z } from 'zod';
import { setCount } from '../set-types.ts';
import { freshKeys } from '../db/positions.ts';
import { textInput } from '../db/limits.ts';
import { exerciseSchema } from '../exercises.ts';
import type { BaseTx } from '../db/tx.ts';
import { routineTemplateIds } from '../routines.ts';
import { applyPlan, copyTemplate, templateFromPlan, templateSchema, uniqueTemplateName, type Plan, type PlanLinks, type Template } from '../templates.ts';
import { PLAN_EXERCISES_MAX, PLAN_SETS_MAX, metricIdSchema, workoutExerciseSchema } from '../workout.ts';
import { workoutById, type Loaded } from './data.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import { buildExercises, libraryFor, planOut, templateExerciseInput } from './plan.ts';
import { tidySupersets, withoutExercise, withoutSet } from '../supersets.ts';
import { splitFields, supersetFields, supersetMade, supersetSplit } from './supersets.ts';
import {
  addable,
  addedExercise,
  checkSetType,
  displaySchema,
  insertInstance,
  instanceRows,
  movedAfter,
  nextSetType,
  positionAfter,
  replacedExercise,
  setCoalesceKey,
  setPatch,
  turnOfNew,
  newSetColumns,
  valueColumns,
} from './workouts.ts';

const templateOut = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  note: z.string(),
  createdAt: z.string(),
  exercises: z.array(z.unknown()),
});
const templateView = (t: Template, version: string) => ({ id: t.id, version, name: t.name, note: t.note, createdAt: t.createdAt, exercises: planOut(t.exercises) });
const writeOut = z.object({ template: templateOut, notices: z.array(noticeSchema) });
type WriteOut = z.input<typeof writeOut>;
const storedTemplate = async (out: WriteOut, tx: BaseTx): Promise<WriteOut> => {
  const t = await liveTemplate(tx, out.template.id);
  return { ...out, template: templateView(t.value, t.version) };
};
const doneOut = z.object({ notices: z.array(noticeSchema) });

const name = textInput('templates', 'name', { trim: true }).describe('Template name (spaces at either end are removed). If another template already has it, the new one is numbered ("Push 2") and a notice says so.');
const note = textInput('templates', 'note').describe('A note on the whole template.');

/** The live templates (not deleted), with versions. */
async function liveTemplates(tx: BaseTx): Promise<Loaded<Template>[]> {
  return (await tx.aggregateList('template', { archived_at: null })).map((x) => ({ value: x.value, version: String(x.root.version) }));
}

/** O3: one naming rule. The name as wanted, numbered when another live template has it. */
export async function templateName(tx: BaseTx, wanted: string, own?: string): Promise<string> {
  const others = (await tx.select('templates', { archived_at: null })).map((t) => ({ id: t.id, name: t.name }));
  const named = uniqueTemplateName(wanted, others, own);
  if (named !== wanted.trim().replace(/\s+/g, ' '))
    tx.notice({ code: 'renamed', message: `Another template is called "${wanted}", so this one is called "${named}".`, path: ['name'] });
  return named;
}

async function liveTemplate(tx: BaseTx, id: string, path: (string | number)[] = ['templateId']): Promise<Loaded<Template>> {
  const e = await tx.aggregateEntry('template', { id });
  if (!e || e.root.archived_at != null) throw new CommandError('not_found', `No template with id ${id}`, { path, entity: 'template', id });
  return { value: e.value, version: String(e.root.version) };
}

async function routinesUsing(tx: BaseTx, templateId: string) {
  const routines = await tx.aggregates('routine', { archived_at: null, ended_at: null });
  return routines.filter((r) => routineTemplateIds(r).includes(templateId));
}

const touch = (tx: BaseTx, templateId: string) => tx.update('templates', { id: templateId }, { updated_at: tx.now });

export const listTemplates = defineCommand({
  name: 'list_templates',
  title: 'List templates',
  description: 'All your workout templates with their exercises (names and set counts). Use get_template for the full plan with values and rests.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    templates: z.array(
      z.object({
        id: z.string(),
        version: z.string(),
        name: z.string(),
        note: z.string(),
        updatedAt: z.string(),
        exercises: z.array(z.object({ exerciseId: z.string(), name: z.string(), sets: z.number() })),
      }),
    ),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, tx) {
    const all = await liveTemplates(tx);
    return {
      templates: all
        .sort((a, b) => a.value.name.localeCompare(b.value.name))
        .map(({ value: t, version }) => ({
          id: t.id,
          version,
          name: t.name,
          note: t.note,
          updatedAt: t.updatedAt,
          exercises: t.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: setCount(e.sets) })),
        })),
    };
  },
});

export const getTemplate = defineCommand({
  name: 'get_template',
  title: 'Get a template',
  description: 'One template in full: every exercise with its columns, set types, sets, values (SI) and rests, and every id. Pass `version` back when you change it.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({ templateId: z.uuid() }),
  output: z.object({ template: templateOut, deleted: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run({ templateId }, tx) {
    const t = await tx.aggregateEntry('template', { id: templateId });
    if (!t) throw new CommandError('not_found', `No template with id ${templateId}`, { path: ['templateId'], entity: 'template', id: templateId });
    return { template: templateView(t.value, String(t.root.version)), deleted: t.root.archived_at != null };
  },
});

export const createTemplate = defineCommand({
  name: 'create_template',
  title: 'Create a template',
  description:
    'Creates a template from your plan (exercises that share a `superset` label are done together). Give each exercise (by id from find_exercises) its sets: type, values in SI and rest. The server fills in ids, names and columns. A value for a column the exercise does not record, or a set type it does not offer, fails the whole call. A name another template has is numbered ("Push 2").',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({ name, note: note.default(''), exercises: z.array(templateExerciseInput).max(PLAN_EXERCISES_MAX), idempotencyKey: idempotencyKeySchema }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const library = await libraryFor(
      tx,
      input.exercises.map((e) => e.exerciseId),
    );
    const exercises = buildExercises(input.exercises, null, library, tx, () => null);
    const t = templateSchema.parse({ id: tx.uuid(), name: await templateName(tx, input.name), note: input.note, exercises, createdAt: tx.now, updatedAt: tx.now });
    await tx.put('template', null, t);
    return { template: templateView(t, tx.newVersion()), notices: [] };
  },
  stored: storedTemplate,
});

export const renameTemplate = defineCommand({
  name: 'rename_template',
  title: 'Rename a template',
  description: 'Gives a template a new name. A name another template has is numbered ("Push 2") and a notice says so.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({ templateId: z.uuid(), version: optionalVersionSchema, name, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ name: z.string(), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const cur = await liveTemplate(tx, input.templateId);
    await checkVersion(tx, 'templates', { id: cur.value.id }, input.version, 'template');
    const named = await templateName(tx, input.name, cur.value.id);
    tx.update('templates', { id: cur.value.id }, { name: named, updated_at: tx.now });
    return { name: named, notices: [] };
  },
});

export const copyTemplateCommand = defineCommand({
  name: 'copy_template',
  title: 'Copy a template',
  description: 'Makes a copy of a template with new ids, so the two never match each other\'s workouts. Its name is numbered ("Push 2") unless you give another.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({ templateId: z.uuid(), name: name.optional(), idempotencyKey: idempotencyKeySchema }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const src = await liveTemplate(tx, input.templateId);
    const named = await templateName(tx, input.name ?? src.value.name);
    const t = copyTemplate(src.value, { id: tx.uuid(), name: named, now: tx.now, uuid: () => tx.uuid() });
    await tx.put('template', null, t);
    return { template: templateView(t, tx.newVersion()), notices: [] };
  },
  stored: storedTemplate,
});

export const updateTemplate = defineCommand({
  name: 'update_template',
  title: 'Change a template',
  description:
    'Changes a template. Send only what changes. `exercises`, when sent, is the whole new plan in order: keep an exercise or set by sending its id (workouts started from the template then compare exactly); leave one out to remove it. A name another template has is numbered.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({
    templateId: z.uuid(),
    version: optionalVersionSchema,
    name: name.optional(),
    note: note.optional(),
    exercises: z.array(templateExerciseInput).max(PLAN_EXERCISES_MAX).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const cur = await liveTemplate(tx, input.templateId);
    await checkVersion(tx, 'templates', { id: cur.value.id }, input.version, 'template');
    const exercises = input.exercises
      ? buildExercises(
          input.exercises,
          cur.value.exercises,
          await libraryFor(
            tx,
            input.exercises.map((e) => e.exerciseId),
          ),
          tx,
          () => null,
        )
      : cur.value.exercises;
    const t = templateSchema.parse({
      ...cur.value,
      name: input.name === undefined ? cur.value.name : await templateName(tx, input.name, cur.value.id),
      note: input.note ?? cur.value.note,
      exercises,
      updatedAt: tx.now,
    });
    await tx.put('template', cur.value, t);
    return { template: templateView(t, tx.newVersion()), notices: [] };
  },
  stored: storedTemplate,
});

export const deleteTemplate = defineCommand({
  name: 'delete_template',
  title: 'Delete a template',
  description:
    'Deletes a template. Past workouts keep its name. If a running routine uses it, its days for this template stay in the plan but cannot be started on the phone (a notice names the routines); change those routines if that is not what you want. undo_change brings it back.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({ templateId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, tx) {
    const cur = await liveTemplate(tx, input.templateId);
    await checkVersion(tx, 'templates', { id: cur.value.id }, input.version, 'template');
    for (const r of await routinesUsing(tx, cur.value.id))
      tx.notice({ code: 'used_by_routine', message: `Routine "${r.name}" (${r.id}) still plans this template; those days can't be started until the routine is changed.`, detail: { routineId: r.id, routineName: r.name } });
    tx.update('templates', { id: cur.value.id }, { archived_at: tx.now, updated_at: tx.now });
    return { deleted: { id: cur.value.id, name: cur.value.name }, notices: [] };
  },
});

export const restoreTemplate = defineCommand({
  name: 'restore_template',
  title: 'Restore a deleted template',
  description: 'Brings a deleted template back. A name another template took meanwhile is numbered ("Push 2").',
  actors: ['app'],
  runsOn: 'both',
  scopes: ['write:templates'],
  input: z.strictObject({ templateId: z.uuid() }),
  output: z.object({ name: z.string(), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const t = await tx.get('templates', { id: input.templateId });
    if (!t) throw new CommandError('not_found', `No template with id ${input.templateId}`, { path: ['templateId'], entity: 'template', id: input.templateId });
    if (t.archived_at == null) return { name: t.name, notices: [] };
    const named = await templateName(tx, t.name, t.id);
    tx.update('templates', { id: t.id }, { name: named, archived_at: null, updated_at: tx.now });
    return { name: named, notices: [] };
  },
});

// ── the phone's template editor (fine-grained, diffed against what it loaded) ──

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: ['write:templates'] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

async function templateInstance(tx: BaseTx, instanceId: string) {
  const e = await tx.get('template_exercises', { id: instanceId });
  if (!e) throw new CommandError('not_found', `No exercise with instance id ${instanceId}`, { path: ['instanceId'], entity: 'template_exercise', id: instanceId });
  return e;
}
async function templateSet(tx: BaseTx, setId: string) {
  const s = await tx.get('template_sets', { id: setId });
  if (!s) throw new CommandError('not_found', `No set with id ${setId}`, { path: ['setId'], entity: 'template_set', id: setId });
  return s;
}

export const updateTemplateNote = defineCommand({
  name: 'update_template_note',
  title: "Change a template's note",
  description: 'Sets the note on a whole template.',
  ...appOnly,
  input: z.strictObject({ templateId: z.uuid(), note }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `template_note:${i.templateId}`,
  async run(input, tx) {
    const t = await liveTemplate(tx, input.templateId);
    tx.update('templates', { id: t.value.id }, { note: input.note, updated_at: tx.now });
    return { notices: [] };
  },
});

export const addTemplateExercise = defineCommand({
  name: 'add_template_exercise',
  title: 'Add an exercise to a template',
  description: 'Adds an exercise with its default sets, starting values, saved units and rest.',
  ...appOnly,
  input: z.strictObject({
    templateId: z.uuid(),
    exerciseId: exerciseSchema.shape.id,
    afterId: z.uuid().nullable().optional(),
    id: z.uuid().optional().describe("The new instance's id (an editor's draft names its own)."),
    note: textInput('template_exercises', 'note').optional(),
    display: displaySchema.optional(),
    sets: z
      .array(z.strictObject({ id: z.uuid(), ...setPatch }))
      .max(PLAN_SETS_MAX)
      .optional()
      .describe("The sets as the editor planned them; left out, the exercise's default sets."),
  }),
  output: z.object({ instanceId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    await liveTemplate(tx, input.templateId);
    const a = addedExercise(await addable(tx, input.exerciseId), input.id ?? tx.uuid());
    const position = await positionAfter(tx, 'template_exercises', { template_id: input.templateId }, input.afterId);
    const planned = input.sets
      ? input.sets.map((x, i) => {
          if (x.type && !a.setTypes.includes(x.type)) throw new CommandError('invalid', `${a.name} doesn't offer ${x.type} sets`, { path: ['sets', i, 'type'] });
          for (const m of Object.keys(x.values ?? {}))
            if (!a.metrics.includes(m as never)) throw new CommandError('invalid', `${a.name} doesn't record ${m}`, { path: ['sets', i, 'values', m] });
          return { id: x.id, type: x.type ?? 'main', values: x.values ?? {}, restSec: x.restSec !== undefined ? x.restSec : a.restSec };
        })
      : Array.from({ length: a.setCount }, () => ({ id: tx.uuid(), type: 'main', values: a.defaults, restSec: a.restSec }));
    const keys = freshKeys(planned.length);
    const display = input.display ? Object.fromEntries(Object.entries(input.display).filter(([, u]) => u != null)) : a.display;
    for (const m of Object.keys(display)) if (!a.metrics.includes(m as never)) throw new CommandError('invalid', `${a.name} has no ${m} column`, { path: ['display', m] });
    const rows = instanceRows({ ...a, note: input.note ?? '', display: display as typeof a.display }, { table: 'template', id: input.templateId }, position, planned.map((x, i) => ({ ...x, position: keys[i]! })));
    rows.sets.forEach((r, i) => (r.note = input.sets?.[i]?.note ?? ''));
    insertInstance(tx, rows, false);
    touch(tx, input.templateId);
    return { instanceId: a.id, notices: [] };
  },
});

export const removeTemplateExercise = defineCommand({
  name: 'remove_template_exercise',
  title: 'Remove an exercise from a template',
  description: 'Removes an exercise and its sets from a template.',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    if (e.superset_id) {
      const cur = (await liveTemplate(tx, e.template_id)).value;
      await tx.put('template', cur, { ...cur, exercises: withoutExercise(cur.exercises, e.id), updatedAt: tx.now });
      return { notices: [] };
    }
    tx.delete('template_exercises', { id: e.id });
    touch(tx, e.template_id);
    return { notices: [] };
  },
});

export const moveTemplateExercise = defineCommand({
  name: 'move_template_exercise',
  title: 'Move an exercise in a template',
  description: 'Moves an exercise after another (null: first). Supersets move whole.',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), afterId: z.uuid().nullable() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    const cur = (await liveTemplate(tx, e.template_id)).value;
    await tx.put('template', cur, { ...cur, exercises: movedAfter(cur.exercises, e.id, input.afterId), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const replaceTemplateExercise = defineCommand({
  name: 'replace_template_exercise',
  title: 'Swap an exercise in a template',
  description: 'Swaps an exercise of a template for another, keeping its sets (values start from the new exercise).',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), exerciseId: exerciseSchema.shape.id }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    const cur = await liveTemplate(tx, e.template_id);
    const entry = await addable(tx, input.exerciseId);
    await tx.put('template', cur.value, { ...cur.value, exercises: tidySupersets(cur.value.exercises.map((x) => (x.id === e.id ? replacedExercise(x, entry) : x))), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const updateTemplateExercise = defineCommand({
  name: 'update_template_exercise',
  title: "Change an exercise's note or units in a template",
  description: "Sets the note on an exercise in a template, or the unit a column shows in (null: the user's own).",
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), note: textInput('template_exercises', 'note').optional(), display: displaySchema.optional() }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `template_exercise:${i.instanceId}:${[i.note !== undefined && 'note', ...Object.keys(i.display ?? {})].filter(Boolean).join(',')}`,
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    if (input.note !== undefined) tx.update('template_exercises', { id: e.id }, { note: input.note });
    for (const [m, unit] of Object.entries(input.display ?? {})) {
      if (!metricIdSchema.safeParse(m).success || !(await tx.get('template_exercise_metrics', { template_exercise_id: e.id, metric_id: m })))
        throw new CommandError('invalid', `${e.name} has no ${m} column`, { path: ['display', m] });
      tx.update('template_exercise_metrics', { template_exercise_id: e.id, metric_id: m }, { display_unit_id: unit });
    }
    touch(tx, e.template_id);
    return { notices: [] };
  },
});

export const addTemplateSet = defineCommand({
  name: 'add_template_set',
  title: 'Add a set to a template',
  description: 'Adds a planned set. Values left out copy the set it follows (none for a first set).',
  ...appOnly,
  input: z.strictObject({ instanceId: z.uuid(), afterId: z.uuid().nullable().optional(), id: z.uuid().optional().describe("The new set's id (an editor's draft names its own)."), ...setPatch }),
  output: z.object({ setId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    const siblings = await tx.select('template_sets', { template_exercise_id: e.id }, [
      ['position', 'asc'],
      ['id', 'asc'],
    ]);
    const prev = input.afterId === undefined ? siblings.at(-1) : input.afterId === null ? undefined : siblings.find((s) => s.id === input.afterId);
    await checkSetType(tx, 'template_exercise_set_types', 'template_exercise_id', e.id, e.name, input.type);
    const copied = newSetColumns(prev);
    const id = input.id ?? tx.uuid();
    tx.insert('template_sets', {
      id,
      template_id: e.template_id,
      template_exercise_id: e.id,
      position: await positionAfter(tx, 'template_sets', { template_exercise_id: e.id }, input.afterId),
      set_type_id: input.type ?? nextSetType(prev?.set_type_id),
      metric_mask: e.metric_mask,
      superset_position: e.superset_id ? turnOfNew((await liveTemplate(tx, e.template_id)).value.exercises, e.id, id, prev?.id ?? null) : null,
      ...copied,
      ...valueColumns(e, input.values, input.clear),
      rest_s: input.restSec !== undefined ? input.restSec : (prev?.rest_s ?? null),
      note: input.note ?? '',
    } as never);
    touch(tx, e.template_id);
    return { setId: id, notices: [] };
  },
});

export const updateTemplateSet = defineCommand({
  name: 'update_template_set',
  title: 'Change a set in a template',
  description: "Changes a planned set's type, values, rest or note. Only what is sent changes.",
  ...appOnly,
  input: z.strictObject({ setId: z.uuid(), ...setPatch }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => setCoalesceKey('template_set', i),
  async run(input, tx) {
    const s = await templateSet(tx, input.setId);
    const e = (await tx.get('template_exercises', { id: s.template_exercise_id }))!;
    await checkSetType(tx, 'template_exercise_set_types', 'template_exercise_id', e.id, e.name, input.type);
    tx.update('template_sets', { id: s.id }, { set_type_id: input.type, ...valueColumns(e, input.values, input.clear), rest_s: input.restSec, note: input.note } as never);
    touch(tx, s.template_id);
    return { notices: [] };
  },
});

export const removeTemplateSet = defineCommand({
  name: 'remove_template_set',
  title: 'Remove a set from a template',
  description: 'Removes a planned set.',
  ...appOnly,
  input: z.strictObject({ setId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const s = await templateSet(tx, input.setId);
    const cur = (await liveTemplate(tx, s.template_id)).value;
    await tx.put('template', cur, { ...cur, exercises: withoutSet(cur.exercises, s.id), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const moveTemplateSet = defineCommand({
  name: 'move_template_set',
  title: 'Move a set in a template',
  description: 'Moves a set after another of the same exercise (null: first). In a superset, set_template_superset orders the sets.',
  ...appOnly,
  input: z.strictObject({ setId: z.uuid(), afterId: z.uuid().nullable() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const s = await templateSet(tx, input.setId);
    tx.update('template_sets', { id: s.id }, { position: await positionAfter(tx, 'template_sets', { template_exercise_id: s.template_exercise_id }, input.afterId, s.id) });
    touch(tx, s.template_id);
    return { notices: [] };
  },
});

export const setTemplateSuperset = defineCommand({
  name: 'set_template_superset',
  title: 'Make or change a superset in a template',
  description: 'Puts exercises of a template in a superset, in this order, standing where the first of them stood; or changes one: who is in it, and the order its sets are done in.',
  ...appOnly,
  input: z.strictObject({ templateId: z.uuid(), ...supersetFields }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = (await liveTemplate(tx, input.templateId)).value;
    await tx.put('template', cur, { ...cur, exercises: supersetMade(cur.exercises, input, tx), updatedAt: tx.now });
    return { notices: [] };
  },
});

export const splitTemplateSuperset = defineCommand({
  name: 'split_template_superset',
  title: 'Split up a superset in a template',
  description: 'Each exercise of the superset is by itself again, with the rest of its rounds after every set.',
  ...appOnly,
  input: z.strictObject(splitFields),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const e = await templateInstance(tx, input.instanceId);
    const cur = (await liveTemplate(tx, e.template_id)).value;
    await tx.put('template', cur, { ...cur, exercises: supersetSplit(cur.exercises, input), updatedAt: tx.now });
    return { notices: [] };
  },
});

/**
 * The workout as it was planned, skipped sets included (the phone keeps it in memory right after a
 * finish): what a template is saved or updated from. Left out, the stored workout (its done sets).
 */
const planInput = z
  .array(workoutExerciseSchema)
  .max(PLAN_EXERCISES_MAX)
  .optional()
  .describe('The workout as planned (every set, done or skipped), when the phone still has it.');
const planOf = (w: Plan, plan: Plan['exercises'] | undefined): Plan => ({ exercises: plan ?? w.exercises });

/** Points a workout's exercises and sets at the template rows written from it. */
/** Which template row each of the plan's exercises and sets became: the phone re-keys its in-memory plan with it. */
const linksOut = z.object({ exercises: z.record(z.string(), z.string()), sets: z.record(z.string(), z.string()) });
const linksView = (l: PlanLinks) => ({ exercises: Object.fromEntries(l.exercises), sets: Object.fromEntries(l.sets) });

async function linkWorkout(tx: BaseTx, workoutId: string, templateId: string, links: { exercises: Map<string, string>; sets: Map<string, string> }) {
  const cur = (await workoutById(tx, workoutId))!.value;
  await tx.put('workout', cur, {
    ...cur,
    templateId,
    templateVersion: String(await tx.seq()),
    exercises: cur.exercises.map((e) => ({
      ...e,
      templateExerciseId: links.exercises.get(e.id) ?? null,
      sets: e.sets.map((s) => ({ ...s, templateSetId: links.sets.get(s.id) ?? null })),
    })),
  });
}

export const saveWorkoutAsTemplate = defineCommand({
  name: 'save_workout_as_template',
  title: 'Save a workout as a template',
  description: 'A new template from what a workout planned; the workout then counts as started from it.',
  ...appOnly,
  input: z.strictObject({
    workoutId: z.uuid(),
    name,
    note: note.optional(),
    plan: planInput,
    link: z.boolean().default(true).describe('The workout then counts as started from the new template (false: it keeps the template it started from).'),
  }),
  output: z.object({ templateId: z.string(), name: z.string(), links: linksOut, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const w = await workoutById(tx, input.workoutId);
    if (!w) throw new CommandError('not_found', `No workout with id ${input.workoutId}`, { path: ['workoutId'], entity: 'workout', id: input.workoutId });
    const named = await templateName(tx, input.name);
    const { template, links } = templateFromPlan(planOf(w.value, input.plan), { id: tx.uuid(), name: named, note: input.note, now: tx.now, uuid: () => tx.uuid() });
    await tx.put('template', null, template);
    if (input.link) await linkWorkout(tx, w.value.id, template.id, links);
    return { templateId: template.id, name: named, links: linksView(links), notices: [] };
  },
});

export const updateTemplateFromWorkout = defineCommand({
  name: 'update_template_from_workout',
  title: 'Update a template from a workout',
  description: 'Rewrites the template a workout started from with what the workout planned (exercises, order, sets, values, rests, notes, units).',
  ...appOnly,
  input: z.strictObject({ workoutId: z.uuid(), plan: planInput }),
  output: z.object({ links: linksOut, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const w = await workoutById(tx, input.workoutId);
    if (!w) throw new CommandError('not_found', `No workout with id ${input.workoutId}`, { path: ['workoutId'], entity: 'workout', id: input.workoutId });
    if (!w.value.templateId) throw new CommandError('invalid', 'This workout did not start from a template', { path: ['workoutId'] });
    const t = await liveTemplate(tx, w.value.templateId, ['workoutId']);
    const { template, links } = applyPlan(t.value, planOf(w.value, input.plan), { now: tx.now, uuid: () => tx.uuid() });
    await tx.put('template', t.value, template);
    await linkWorkout(tx, w.value.id, template.id, links);
    return { links: linksView(links), notices: [] };
  },
});

export const TEMPLATE_COMMANDS = [
  listTemplates,
  getTemplate,
  createTemplate,
  renameTemplate,
  copyTemplateCommand,
  updateTemplate,
  deleteTemplate,
  restoreTemplate,
  updateTemplateNote,
  addTemplateExercise,
  removeTemplateExercise,
  moveTemplateExercise,
  replaceTemplateExercise,
  updateTemplateExercise,
  addTemplateSet,
  updateTemplateSet,
  removeTemplateSet,
  moveTemplateSet,
  setTemplateSuperset,
  splitTemplateSuperset,
  saveWorkoutAsTemplate,
  updateTemplateFromWorkout,
];
