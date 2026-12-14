/** Your profile, and the log of every change agents made, with undo. */
import { z } from 'zod';
import type { SyncEntity } from '../sync.ts';
import { CommandError, WRITE_SCOPES, defineCommand, idempotencyKeySchema, noticeSchema, type AgentChange, type DocOf } from './define.ts';

export const getProfile = defineCommand({
  name: 'get_profile',
  title: 'Get your profile',
  description:
    'Your body weight (kg), height (m), sex, birth date and preferred units. Body weight is what bodyweight moves count when a workout has none of its own. Show values to the user in their units.',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    bodyMassKg: z.number().nullable(),
    statureM: z.number().nullable(),
    sex: z.string().nullable(),
    birthDate: z.string().nullable(),
    units: z.unknown(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, ctx) {
    return ctx.profile();
  },
});

export const CHANGE_ACTIONS = ['created', 'changed', 'deleted', 'restored'] as const;

/** One audit row as agents and the app's Connected agents screen see it. */
export const changeSummarySchema = z.object({
  id: z.string(),
  command: z.string(),
  agent: z.string(),
  clientId: z.string().nullable(),
  at: z.string(),
  undoneAt: z.string().nullable(),
  undoes: z.string().nullable(),
  documents: z.array(z.object({ entity: z.string(), id: z.string(), action: z.enum(CHANGE_ACTIONS), name: z.string().nullable() })),
});
export type ChangeSummary = z.infer<typeof changeSummarySchema>;

export const changeSummary = (c: AgentChange): ChangeSummary => ({
  id: c.id,
  command: c.command,
  agent: c.clientName,
  clientId: c.clientId,
  at: c.createdAt,
  undoneAt: c.undoneAt,
  undoes: c.undoes,
  documents: c.changes.map((d) => ({
    entity: d.entity,
    id: d.id,
    action: d.before == null ? 'created' : d.afterDeleted && !d.beforeDeleted ? 'deleted' : !d.afterDeleted && d.beforeDeleted ? 'restored' : 'changed',
    name: nameOf(d.after ?? d.before),
  })),
});

function nameOf(doc: unknown): string | null {
  if (doc && typeof doc === 'object') {
    const d = doc as Record<string, unknown>;
    if (typeof d.name === 'string') return d.name;
    if (typeof d.exerciseId === 'string') return d.exerciseId;
  }
  return null;
}

export const listChanges = defineCommand({
  name: 'list_changes',
  title: 'List changes made by agents',
  description:
    'Every change any agent made to your training, newest first: which tool, which agent, when, which documents it created, changed or deleted, and whether it was undone. Use the id with undo_change. Page back with `before` = the oldest `at` you got.',
  scopes: ['read'],
  input: z.strictObject({
    limit: z.number().int().min(1).max(100).default(20),
    before: z.iso.datetime({ offset: true }).optional(),
  }),
  output: z.object({ changes: z.array(changeSummarySchema), more: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const rows = await ctx.changes({ limit: input.limit + 1, before: input.before ?? null });
    return { changes: rows.slice(0, input.limit).map(changeSummary), more: rows.length > input.limit };
  },
});

export const undoChange = defineCommand({
  name: 'undo_change',
  title: 'Undo a change',
  description:
    'Puts every document a change touched back as it was before it: created ones are deleted, changed ones get their old content, deleted ones come back. It fails with `conflict`, writing nothing, if any of them changed since (on the phone or by another call); then read them and fix by hand. Needs the write permission for each kind of document. An undo can\'t itself be undone: make the change again instead.',
  scopes: WRITE_SCOPES,
  input: z.strictObject({ changeId: z.uuid().describe('From list_changes.'), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ undone: changeSummarySchema, notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, ctx) {
    const change = await ctx.change(input.changeId);
    if (!change) throw new CommandError('not_found', `No change with id ${input.changeId}`, { path: ['changeId'], id: input.changeId });
    if (change.undoneAt) throw new CommandError('conflict', `That change was already undone at ${change.undoneAt}`, { path: ['changeId'], id: change.id });
    if (change.undoes) throw new CommandError('conflict', 'That change is itself an undo. To redo the original, make the change again.', { path: ['changeId'], id: change.id });
    for (const d of change.changes) {
      const entity = d.entity as SyncEntity;
      const cur = await ctx.get(entity, d.id, { withDeleted: true });
      if (!cur || cur.version !== d.afterVersion || cur.deleted !== d.afterDeleted)
        throw new CommandError('conflict', `The ${entity.replace('_', ' ')} ${d.id} changed after this change, so it can't be undone safely.`, {
          entity,
          id: d.id,
          version: cur?.version ?? null,
        });
      if (d.before == null || d.beforeDeleted) {
        // It didn't exist (or was deleted) before: delete it again.
        if (!cur.deleted) ctx.remove(entity, d.id, cur.version);
      } else {
        ctx.put(entity, { ...(d.before as DocOf[typeof entity]), updatedAt: ctx.now } as DocOf[typeof entity], cur.version);
      }
    }
    ctx.undoes(change.id);
    return { undone: changeSummary(change), notices: [] };
  },
});

export const ACCOUNT_COMMANDS = [getProfile, listChanges, undoChange];
