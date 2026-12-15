/** Your profile, and the log of every change agents made, with undo. */
import { z } from 'zod';
import { sameJson } from '../json.ts';
import { privacySettingsSchema } from '../social.ts';
import { SYNC_ENTITIES, type SyncEntity } from '../sync.ts';
import { CommandError, WRITE_SCOPES, defineCommand, idempotencyKeySchema, noticeSchema, type AgentChange, type DocOf } from './define.ts';

export const getProfile = defineCommand({
  name: 'get_profile',
  title: 'Get your profile',
  description:
    'Your body weight (kg), height (m), sex, birth date and preferred units, and your own privacy and sharing settings (read only). Body weight is what bodyweight moves count when a workout has none of its own. Show values to the user in their units.',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    bodyMassKg: z.number().nullable(),
    statureM: z.number().nullable(),
    sex: z.string().nullable(),
    birthDate: z.string().nullable(),
    units: z.unknown(),
    privacy: privacySettingsSchema,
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

/** Where the next page of the log starts: after this change (its time and id). Opaque to agents. */
export const changesCursor = (c: { at: string; id: string }) => `${c.at}_${c.id}`;
function readCursor(cursor: string): { at: string; id: string } {
  const [at, id] = cursor.split('_');
  if (!at || !id || !z.iso.datetime({ offset: true }).safeParse(at).success || !z.uuid().safeParse(id).success)
    throw new CommandError('invalid', 'That cursor is not one list_changes gave. Pass its `next` back as it is.', { path: ['cursor'] });
  return { at, id };
}

export const listChanges = defineCommand({
  name: 'list_changes',
  title: 'List changes made by agents',
  description:
    'Every change any agent (or the app, through these same tools) made to your training, newest first: which tool, which agent, when, which documents it created, changed or deleted, and whether it was undone. Use the id with undo_change. For older ones pass `next` back as `cursor`; it is null at the end.',
  scopes: ['read'],
  input: z.strictObject({
    limit: z.number().int().min(1).max(100).default(20),
    cursor: z.string().max(200).optional().describe('The `next` of the page before.'),
    clientId: z.string().min(1).max(200).optional().describe("Only this agent's changes (each change's clientId)."),
  }),
  output: z.object({ changes: z.array(changeSummarySchema), next: z.string().nullable() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const rows = await ctx.changes({ limit: input.limit + 1, before: input.cursor ? readCursor(input.cursor) : null, clientId: input.clientId ?? null });
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return { changes: page.map(changeSummary), next: rows.length > input.limit && last ? changesCursor({ at: last.createdAt, id: last.id }) : null };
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
        // The old copy was stored in the shape of its day; it goes back only if it still fits today's.
        const restored = { ...(d.before as object), updatedAt: ctx.now };
        const old = SYNC_ENTITIES[entity].safeParse(restored);
        // Refused too when today's schema would change it (drop a field it no longer knows, fill
        // one in): what goes back must be exactly the old copy.
        if (!old.success || !sameJson(old.data, restored))
          throw new CommandError('conflict', `The old ${entity.replace('_', ' ')} ${d.id} no longer fits how Swole stores it, so it can't be put back. Change it by hand instead.`, {
            entity,
            id: d.id,
          });
        ctx.put(entity, old.data as DocOf[typeof entity], cur.version);
      }
    }
    ctx.undoes(change.id);
    return { undone: changeSummary(change), notices: [] };
  },
});

export const ACCOUNT_COMMANDS = [getProfile, listChanges, undoChange];
