/**
 * The audit log of changes agents made, and undo (ADR 0048, build spec §8). Both read the change log
 * (`sync.change_sets` and `sync.change_rows`): row images, never documents. Agent and system changes
 * are kept 2 years, the app's 90 days (owner's answer O1); past that a change can't be listed or undone.
 */
import { z } from 'zod';
import { AGGREGATE_OF_ROOT } from '../db/aggregates.ts';
import { OWNED_TABLES } from '../db/registry.ts';
import { SCOPE_OF_TABLE } from '../db/scopes.gen.ts';
import { SCHEMA } from '../db/schema.gen.ts';
import { SQL_IN_CHUNK, type Scalar } from '../db/sql.ts';
import { textInput } from '../db/limits.ts';
import { canonicalInstant } from '../db/time.ts';
import type { BaseTx, ChangeRowView, ChangeSetView } from '../db/tx.ts';
import { CommandError, WRITE_SCOPES, defineCommand, idempotencyKeySchema, noticeSchema } from './define.ts';
import { isHealthRow, requireHealthDataConsent } from './health.ts';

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
    clientId: textInput('access_grants', 'principal_id').optional().describe("Only this agent's changes (each change's clientId)."),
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

const AGGREGATE_TABLES = Object.fromEntries(OWNED_TABLES.map((t) => [t.name, true]));
type Fk = { columns: readonly string[]; refTable: string; refColumns: readonly string[]; onDelete: string };
const TABLES = SCHEMA as unknown as Record<string, { columns: readonly { name: string; type: string }[]; write: readonly string[]; primaryKey: readonly string[]; foreignKeys: readonly Fk[] }>;
const writeColumns = (t: string) => TABLES[t]!.write;
const pick = (r: Record<string, unknown>, cols: readonly string[]) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]]));
const label = (t: string) => t.replace(/_/g, ' ');
/** A row key as text, whatever order its columns come in (the log's keys are jsonb, ordered by Postgres). */
const keyText = (t: string, k: Record<string, unknown>) => `${t}|${JSON.stringify(Object.keys(k).sort().map((c) => [c, k[c]]))}`;

/**
 * The references that would take another row with them, or stop, when undo deletes a row of `t`: a
 * cascade deletes the referencing row, a no-action one refuses the delete. (A set-null reference only
 * loses its link, as a delete of the parent by hand does.)
 */
const HOLDING_REFS = new Map<string, { table: string; fk: Fk }[]>();
for (const [table, def] of Object.entries(TABLES))
  for (const fk of def.foreignKeys)
    if (fk.onDelete !== 'set null' && fk.onDelete !== 'set default' && fk.refTable in TABLES && table in AGGREGATE_TABLES)
      (HOLDING_REFS.get(fk.refTable) ?? HOLDING_REFS.set(fk.refTable, []).get(fk.refTable)!).push({ table, fk });

type Stored = Record<string, unknown>;
/** Values as text, to look a row of `table` up by several columns: the log and a read write a time in their own ways. */
const together = (table: string, r: Stored, columns: readonly string[]) => JSON.stringify(columns.map((c) => (r[c] != null && TABLES[table]!.columns.find((x) => x.name === c)!.type === 'timestamp with time zone' ? canonicalInstant(String(r[c])) : r[c])));
/** The rows of `table` with one of these sets of values in `columns`: read many at a time, by the column that tells them apart best; what is the same for all of them is asked for too. */
async function rowsWith(tx: BaseTx, table: string, columns: readonly string[], values: readonly Stored[]): Promise<Stored[]> {
  const wanted = new Set(values.map((v) => together(table, v, columns)));
  const best = columns.map((column) => ({ column, all: [...new Set(values.map((v) => v[column] as Scalar))] })).reduce((a, b) => (b.all.length > a.all.length ? b : a));
  const isTime = (column: string) => TABLES[table]!.columns.find((x) => x.name === column)!.type === 'timestamp with time zone';
  const same = Object.fromEntries(columns.filter((c) => c !== best.column && !isTime(c) && values.every((v) => v[c] != null && v[c] === values[0]![c])).map((c) => [c, values[0]![c]]));
  const out: Stored[] = [];
  for (let i = 0; i < best.all.length; i += SQL_IN_CHUNK) {
    const rows = (await tx.select(table as never, { ...same, [best.column]: { in: best.all.slice(i, i + SQL_IN_CHUNK) } } as never)) as Stored[];
    out.push(...rows.filter((r) => wanted.has(together(table, r, columns))));
  }
  return out;
}

/**
 * At most this many change sets are undone as one group. An editor save is one command per edited
 * row, so a save never comes near it; a bigger group is refused rather than undone in part.
 */
export const UNDO_GROUP_MAX = 1000;

export const undoChange = defineCommand({
  name: 'undo_change',
  title: 'Undo a change',
  description:
    "Puts every row a change wrote back as it was before it: created ones are deleted, changed ones get their old values, deleted ones come back (a deleted workout comes back with its shares, not friends' cheers and comments). An app edit saved in several steps is undone whole. It fails with `conflict`, writing nothing, if any of them changed since (on the phone or by another call), if something was added under a document it created, or if the change is older than the record of later edits (app edits are kept 90 days); then read them and fix by hand. Needs the write permission for each kind of row; bringing back food, body or sleep rows also needs the user's health-data consent. An undo can't itself be undone: make the change again instead.",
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
    let group = [change];
    if (change.groupId) {
      const all = await tx.changeSets({ limit: UNDO_GROUP_MAX + 1, groupId: change.groupId });
      if (all.length > UNDO_GROUP_MAX)
        throw new CommandError('conflict', `That change is one of more than ${UNDO_GROUP_MAX} saved together, too many to undo as one.`, { path: ['changeId'], id: change.id });
      group = all.filter((c) => !c.undoneById && !c.undoesId);
      // A member the actor can't read (an agent without read:health, a private change) would be left
      // done while the rest is undone: the save is undone whole or not at all.
      if (group.length < (await tx.groupUndoSize(change.groupId)))
        throw new CommandError('forbidden', "That change was saved together with changes you can't read, and a save is undone whole. The user can undo it in the app.", { path: ['changeId'], id: change.id });
    }
    group.sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
    const except = group.map((c) => c.id);
    const ownRows = new Map<string, ChangeRowView[]>();
    for (const c of group) {
      const rows = (await tx.changeRows(c.id)).filter((r) => !r.systemOnly);
      ownRows.set(c.id, rows);
      if (tx.actor.kind === 'agent')
        for (const r of rows) {
          const scope = (SCOPE_OF_TABLE as Record<string, string | null>)[r.tbl];
          if (!scope || !tx.actor.scopes.includes(scope as never))
            throw new CommandError('forbidden', `This change wrote ${label(r.tbl)}, which needs ${scope ?? 'the app itself'}.`, { needs: scope ? [scope] : [], table: r.tbl });
        }
    }
    const changedSince = (r: ChangeRowView, why: string) =>
      new CommandError('conflict', `The ${label(r.tbl)} row ${JSON.stringify(r.rowKey)} ${why}, so it can't be undone safely.`, { table: r.tbl, key: r.rowKey });
    const keyOf = (r: ChangeRowView) => Object.fromEntries(Object.entries(r.rowKey).filter(([k]) => k !== 'owner_id'));
    // The rows this undo deletes (the group's inserts), so a row inserted by the group under another is not someone else's.
    const deleting = new Set(group.flatMap((c) => ownRows.get(c.id)!.filter((r) => r.op === 'i').map((r) => keyText(r.tbl, r.rowKey))));
    // Past the horizon the log no longer holds every later edit: the stored rows answer instead, and a
    // deleted row (which leaves nothing stored) can't be told apart from one deleted again since.
    const horizon = await tx.logHorizon();
    const latest = Math.max(...group.map((c) => c.seq ?? 0));
    for (const c of group) {
      const seq = c.seq ?? 0;
      const rows = ownRows.get(c.id)!;
      const later = await tx.changedSince(rows, seq, except);
      if (later) throw changedSince(later, 'changed after this change');
      const byTable = new Map<string, ChangeRowView[]>();
      for (const r of rows) (byTable.get(r.tbl) ?? byTable.set(r.tbl, []).get(r.tbl)!).push(r);
      for (const [tbl, of] of byTable) {
        if (seq < horizon) {
          const gone = of.find((r) => r.op === 'd');
          if (gone) throw changedSince(gone, 'may have come back and changed after this change (edits older than 90 days are no longer recorded)');
          const key = Object.keys(keyOf(of[0]!));
          const stored = new Map((await rowsWith(tx, tbl, key.length ? key : ['owner_id'], of.map((r) => r.rowKey))).map((r) => [together(tbl, r, key), r]));
          const changed = of.find((r) => !(Number(stored.get(together(tbl, r.rowKey, key))?.seq) <= latest));
          if (changed) throw changedSince(changed, 'changed after this change (edits older than 90 days are no longer recorded)');
        }
        // Nothing another change put under a row this undo deletes may go with it (or stop it).
        const made = of.filter((r) => r.op === 'i');
        for (const { table, fk } of HOLDING_REFS.get(tbl) ?? []) {
          const parents = new Map(made.filter((r) => fk.refColumns.every((col) => r.after![col] != null)).map((r) => [together(tbl, r.after!, fk.refColumns), r]));
          if (!parents.size) continue;
          const values = [...parents.values()].map((r) => Object.fromEntries(fk.columns.map((col, i) => [col, r.after![fk.refColumns[i]!]])));
          for (const row of await rowsWith(tx, table, fk.columns, values)) {
            const key = Object.fromEntries(TABLES[table]!.primaryKey.map((col) => [col, row[col]]));
            if (!deleting.has(keyText(table, key))) throw changedSince(parents.get(together(table, row, fk.columns))!, `has ${label(table)} added under it since`);
          }
        }
      }
    }
    // Bringing back or restoring food, body or sleep rows records them again: it needs the consent.
    if (group.some((c) => ownRows.get(c.id)!.some((r) => r.op !== 'i' && isHealthRow(r.tbl, r.before)))) await requireHealthDataConsent(tx);
    for (const c of group)
      for (const r of [...ownRows.get(c.id)!].reverse()) {
        const key = keyOf(r);
        if (r.op === 'i') tx.delete(r.tbl as never, key as never);
        else if (r.op === 'd') tx.insert(r.tbl as never, pick(r.before!, writeColumns(r.tbl).filter((col) => col !== 'owner_id')) as never);
        else {
          const cols = (r.cols ?? []).filter((col) => writeColumns(r.tbl).includes(col));
          if (cols.length) tx.update(r.tbl as never, key as never, pick(r.before!, cols) as never);
        }
      }
    tx.undoes(...except);
    const all = group.flatMap((c) => ownRows.get(c.id)!);
    return { undone: changeSummary(change, all), notices: [] };
  },
});

export const ACCOUNT_COMMANDS = [listChanges, undoChange];
