/**
 * The audit log of changes agents made, and undo (ADR 0048, build spec §8). Both read the change log
 * (`sync.change_sets` and `sync.change_rows`): row images, never documents. Agent and system changes
 * are kept 2 years, the app's 90 days (owner's answer O1); past that a change can't be listed or undone.
 */
import { z } from 'zod';
import { AGGREGATE_OF_ROOT } from '../db/aggregates.ts';
import { SCOPE_OF_TABLE } from '../db/scopes.gen.ts';
import { SCHEMA } from '../db/schema.gen.ts';
import type { BaseTx, ChangeRowView, ChangeSetView } from '../db/tx.ts';
import { CommandError, WRITE_SCOPES, defineCommand, idempotencyKeySchema, noticeSchema } from './define.ts';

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

const nameOf = (r: Record<string, unknown> | null) =>
  r == null ? null : typeof r.name === 'string' ? r.name : typeof r.exercise_id === 'string' ? r.exercise_id : null;

/** What a change did to each document (aggregate root) it touched: a child write bumps its root, so roots tell it all. */
export function changeSummary(c: ChangeSetView, rows: readonly ChangeRowView[]): ChangeSummary {
  const docs = new Map<string, ChangeSummary['documents'][number]>();
  for (const r of rows) {
    const entity = AGGREGATE_OF_ROOT[r.tbl];
    if (!entity) continue;
    const id = String(r.rowKey.id ?? r.rowKey.exercise_id ?? r.rowKey.owner_id);
    const k = `${entity}:${id}`;
    const action: (typeof CHANGE_ACTIONS)[number] =
      r.op === 'i'
        ? 'created'
        : r.op === 'd'
          ? 'deleted'
          : r.cols?.includes('archived_at')
            ? r.after?.archived_at != null
              ? 'deleted'
              : 'restored'
            : 'changed';
    const had = docs.get(k);
    if (had && had.action !== 'changed') continue;
    docs.set(k, { entity, id, action, name: nameOf(r.after) ?? nameOf(r.before) });
  }
  return {
    id: c.id,
    command: c.command,
    agent: c.actorName,
    clientId: c.actorKind === 'agent' ? c.actorId : null,
    at: c.committedAt,
    undoneAt: c.undoneAt,
    undoes: c.undoesId,
    documents: [...docs.values()],
  };
}

/** Where the next page of the log starts: after this change (its time and id). Opaque to agents. */
export const changesCursor = (c: { at: string; id: string }) => `${c.at}_${c.id}`;
function readCursor(cursor: string): { at: string; id: string } {
  const [at, id] = cursor.split('_');
  if (!at || !id || !z.iso.datetime({ offset: true }).safeParse(at).success || !z.uuid().safeParse(id).success)
    throw new CommandError('invalid', 'That cursor is not one list_changes gave. Pass its `next` back as it is.', { path: ['cursor'] });
  return { at, id };
}

/** The newest agent changes (one agent's when `clientId` is given), summarized. */
export async function agentChanges(tx: BaseTx, q: { limit: number; before?: { at: string; id: string } | null; clientId?: string | null }) {
  const sets = await tx.changeSets({ limit: q.limit, before: q.before ?? null, actorKind: 'agent', actorId: q.clientId ?? null });
  return Promise.all(sets.map(async (s) => changeSummary(s, await tx.changeRows(s.id))));
}

export const listChanges = defineCommand({
  name: 'list_changes',
  title: 'List changes made by agents',
  description:
    'Every change any agent made to your data, newest first: which tool, which agent, when, which documents it created, changed or deleted, and whether it was undone. Changes are kept 2 years. Use the id with undo_change. For older ones pass `next` back as `cursor`; it is null at the end.',
  actors: ['app', 'agent'],
  runsOn: 'server',
  scopes: ['read'],
  input: z.strictObject({
    limit: z.number().int().min(1).max(100).default(20),
    cursor: z.string().max(200).optional().describe('The `next` of the page before.'),
    clientId: z.string().min(1).max(200).optional().describe("Only this agent's changes (each change's clientId)."),
  }),
  output: z.object({ changes: z.array(changeSummarySchema), next: z.string().nullable() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const rows = await agentChanges(tx, { limit: input.limit + 1, before: input.cursor ? readCursor(input.cursor) : null, clientId: input.clientId ?? null });
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return { changes: page, next: rows.length > input.limit && last ? changesCursor({ at: last.at, id: last.id }) : null };
  },
});

const writeColumns = (t: string) => (SCHEMA as Record<string, { write: readonly string[] }>)[t]!.write;
const pick = (r: Record<string, unknown>, cols: readonly string[]) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]]));

export const undoChange = defineCommand({
  name: 'undo_change',
  title: 'Undo a change',
  description:
    "Puts every row a change wrote back as it was before it: created ones are deleted, changed ones get their old values, deleted ones come back (a deleted workout comes back with its shares, not friends' cheers and comments). An app edit saved in several steps is undone whole. It fails with `conflict`, writing nothing, if any of them changed since (on the phone or by another call); then read them and fix by hand. Needs the write permission for each kind of row. An undo can't itself be undone: make the change again instead.",
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: WRITE_SCOPES,
  input: z.strictObject({ changeId: z.uuid().describe('From list_changes.'), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ undone: changeSummarySchema, notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, tx) {
    const change = await tx.changeSet(input.changeId);
    if (!change) throw new CommandError('not_found', `No change with id ${input.changeId} (changes are kept 2 years, the app's own 90 days)`, { path: ['changeId'], id: input.changeId });
    if (change.undoneAt || change.undoneById) throw new CommandError('conflict', `That change was already undone${change.undoneAt ? ` at ${change.undoneAt}` : ''}`, { path: ['changeId'], id: change.id });
    if (change.undoesId) throw new CommandError('conflict', 'That change is itself an undo. To redo the original, make the change again.', { path: ['changeId'], id: change.id });
    // An editor save is several app commands with one group: undone together, newest first.
    const group = change.groupId ? (await tx.changeSets({ limit: 1000, groupId: change.groupId })).filter((c) => !c.undoneById && !c.undoesId) : [change];
    group.sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
    const ownRows = new Map<string, ChangeRowView[]>();
    for (const c of group) {
      const rows = (await tx.changeRows(c.id)).filter((r) => !r.systemOnly);
      ownRows.set(c.id, rows);
      if (tx.actor.kind === 'agent')
        for (const r of rows) {
          const scope = (SCOPE_OF_TABLE as Record<string, string | null>)[r.tbl];
          if (!scope || !tx.actor.scopes.includes(scope as never))
            throw new CommandError('forbidden', `This change wrote ${r.tbl.replace(/_/g, ' ')}, which needs ${scope ?? 'the app itself'}.`, { needs: scope ? [scope] : [], table: r.tbl });
        }
    }
    // Nothing a later change wrote may be overwritten (the group's own later steps are part of the undo).
    const groupSeqs = new Set(group.map((c) => c.seq));
    const latest = Math.max(...group.map((c) => c.seq ?? 0));
    for (const c of group)
      for (const r of ownRows.get(c.id)!)
        if (await tx.rowChangedSince(r.tbl, r.rowKey, groupSeqs.size > 1 ? latest : (c.seq ?? 0)))
          throw new CommandError('conflict', `The ${r.tbl.replace(/_/g, ' ')} row ${JSON.stringify(r.rowKey)} changed after this change, so it can't be undone safely.`, { table: r.tbl, key: r.rowKey });
    for (const c of group)
      for (const r of [...ownRows.get(c.id)!].reverse()) {
        const key = Object.fromEntries(Object.entries(r.rowKey).filter(([k]) => k !== 'owner_id'));
        if (r.op === 'i') tx.delete(r.tbl as never, key as never);
        else if (r.op === 'd') tx.insert(r.tbl as never, pick(r.before!, writeColumns(r.tbl).filter((col) => col !== 'owner_id')) as never);
        else {
          const cols = (r.cols ?? []).filter((col) => writeColumns(r.tbl).includes(col));
          if (cols.length) tx.update(r.tbl as never, key as never, pick(r.before!, cols) as never);
        }
      }
    tx.undoes(...group.map((c) => c.id));
    const all = group.flatMap((c) => ownRows.get(c.id)!);
    return { undone: changeSummary(change, all), notices: [] };
  },
});

export const ACCOUNT_COMMANDS = [listChanges, undoChange];
