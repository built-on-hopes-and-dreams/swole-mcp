/** Template commands. A template is a plan: exercises, sets, values and rests, never done. */
import { z } from 'zod';
import { routineTemplateIds } from '../routines.ts';
import { templateSchema, uniqueTemplateName, type Template } from '../templates.ts';
import { CommandError, defineCommand, idempotencyKeySchema, live, noticeSchema, sameVersion, versionSchema, type CommandContext } from './define.ts';
import { buildExercises, loadLibrary, planOut, templateExerciseInput } from './plan.ts';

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

const name = z.string().trim().min(1).max(80).describe('Template name. If another template already has it, " 2", " 3"… is added (a notice says so).');
const note = z.string().max(2000).describe('A note on the whole template.');

/** A name no other live template has, with a notice when it changed. */
async function freeName(ctx: CommandContext, wanted: string, own?: string): Promise<string> {
  const others = (await ctx.list('template')).map((t) => ({ id: t.id, name: t.doc.name }));
  const out = uniqueTemplateName(wanted, others, own);
  if (out !== wanted.trim()) ctx.notice({ code: 'renamed', message: `Another template is called "${wanted.trim()}", so this one is "${out}".`, path: ['name'] });
  return out;
}

async function routinesUsing(ctx: CommandContext, templateId: string) {
  return (await ctx.list('routine')).filter((r) => !r.doc.endedAt && routineTemplateIds(r.doc).includes(templateId));
}

export const listTemplates = defineCommand({
  name: 'list_templates',
  title: 'List templates',
  description: 'All your workout templates with their exercises (names and set counts). Use get_template for the full plan with values and rests.',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    templates: z.array(z.object({ id: z.string(), version: z.string(), name: z.string(), note: z.string(), updatedAt: z.string(), exercises: z.array(z.object({ exerciseId: z.string(), name: z.string(), sets: z.number() })) })),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, ctx) {
    const all = await ctx.list('template');
    return {
      templates: all
        .sort((a, b) => a.doc.name.localeCompare(b.doc.name))
        .map((t) => ({ id: t.id, version: t.version, name: t.doc.name, note: t.doc.note, updatedAt: t.doc.updatedAt, exercises: t.doc.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: e.sets.length })) })),
    };
  },
});

export const getTemplate = defineCommand({
  name: 'get_template',
  title: 'Get a template',
  description: 'One template in full: every exercise with its columns, set types, sets, values (SI) and rests, and every id. Pass `version` back when you change it.',
  scopes: ['read'],
  input: z.strictObject({ templateId: z.uuid() }),
  output: z.object({ template: templateOut, deleted: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run({ templateId }, ctx) {
    const t = await ctx.get('template', templateId, { withDeleted: true });
    if (!t) throw new CommandError('not_found', `No template with id ${templateId}`, { path: ['templateId'], entity: 'template', id: templateId });
    return { template: templateView(t.doc, t.version), deleted: t.deleted };
  },
});

export const createTemplate = defineCommand({
  name: 'create_template',
  title: 'Create a template',
  description:
    'Creates a template from your plan. Give each exercise (by id from find_exercises) its sets: type, values in SI and rest. The server fills in ids, names and columns. A value for a column the exercise does not record, or a set type it does not offer, fails the whole call.',
  scopes: ['write:templates'],
  input: z.strictObject({ name, note: note.default(''), exercises: z.array(templateExerciseInput).max(40), idempotencyKey: idempotencyKeySchema }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const library = await loadLibrary(ctx);
    const exercises = buildExercises(input.exercises, null, library, ctx, () => null);
    const doc = templateSchema.parse({ id: ctx.uuid(), name: await freeName(ctx, input.name), note: input.note, exercises, createdAt: ctx.now, updatedAt: ctx.now });
    ctx.put('template', doc, null);
    return { template: templateView(doc, ctx.now), notices: [] };
  },
});

export const updateTemplate = defineCommand({
  name: 'update_template',
  title: 'Change a template',
  description:
    'Changes a template. Send only what changes. `exercises`, when sent, is the whole new plan in order: keep an exercise or set by sending its id (workouts started from the template then compare exactly); leave one out to remove it.',
  scopes: ['write:templates'],
  input: z.strictObject({
    templateId: z.uuid(),
    version: versionSchema,
    name: name.optional(),
    note: note.optional(),
    exercises: z.array(templateExerciseInput).max(40).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('template', input.templateId), 'template', input.templateId, ['templateId']);
    sameVersion(cur, input.version, 'template');
    const exercises = input.exercises ? buildExercises(input.exercises, cur.doc.exercises, await loadLibrary(ctx), ctx, () => null) : cur.doc.exercises;
    const doc = templateSchema.parse({
      ...cur.doc,
      name: input.name === undefined ? cur.doc.name : await freeName(ctx, input.name, cur.id),
      note: input.note ?? cur.doc.note,
      exercises,
      updatedAt: ctx.now,
    });
    ctx.put('template', doc, cur.version);
    return { template: templateView(doc, ctx.now), notices: [] };
  },
});

export const deleteTemplate = defineCommand({
  name: 'delete_template',
  title: 'Delete a template',
  description:
    'Deletes a template. Past workouts keep its name. If a running routine uses it, its days for this template stay in the plan but cannot be started on the phone (a notice names the routines); change those routines if that is not what you want. undo_change brings it back.',
  scopes: ['write:templates'],
  input: z.strictObject({ templateId: z.uuid(), version: versionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('template', input.templateId), 'template', input.templateId, ['templateId']);
    sameVersion(cur, input.version, 'template');
    for (const r of await routinesUsing(ctx, cur.id))
      ctx.notice({ code: 'used_by_routine', message: `Routine "${r.doc.name}" (${r.id}) still plans this template; those days can't be started until the routine is changed.` });
    ctx.remove('template', cur.id, cur.version);
    return { deleted: { id: cur.id, name: cur.doc.name }, notices: [] };
  },
});

export const TEMPLATE_COMMANDS = [listTemplates, getTemplate, createTemplate, updateTemplate, deleteTemplate];
