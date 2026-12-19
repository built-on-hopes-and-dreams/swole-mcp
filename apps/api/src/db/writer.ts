// The generic commit (build spec §7.4): applies a command's staged writes in registry rank order
// (deletes children first, then parents first) with one statement per row, and reads every written
// row back: what Postgres stored must be what the handler staged, or the unit rolls back with
// `integrity`. No per-table code: column lists come from schema.gen.ts, keys from the registry.
import {
  CommandError,
  SCHEMA,
  buildDelete,
  buildInsert,
  buildSelect,
  buildUpdate,
  registered,
  sameCell,
  writeOrder,
  type BaseTx,
  type Notice,
  type Query,
  type Rec,
  type RowOp,
  type RowTable,
  type Where,
} from '@swole/shared';
import type { Sql } from './unit.js';
import { toWire } from './wire.js';

const columnsOf = (t: string) => (SCHEMA as Record<string, { columns: readonly { name: string; type: string }[] }>)[t]!.columns;

/** Values as postgres.js sends them: bytea from the codec's base64. */
function bind(table: string, row: Rec): Rec {
  const out: Rec = { ...row };
  for (const c of columnsOf(table)) if (c.type === 'bytea' && typeof out[c.name] === 'string') out[c.name] = Buffer.from(out[c.name] as string, 'base64');
  return out;
}

const run = (sql: Sql, q: Query) => sql.unsafe<{ r: Rec }[]>(q.text, q.params as never[]);

/** The registry key of a row as the change log writes it (`row_key`). */
const logKey = (table: string, row: Rec): Rec => Object.fromEntries(registered(table).key.map((c) => [c, row[c]]));

function mismatch(table: string, key: Rec, column: string): never {
  throw new CommandError('integrity', 'What Swole stored differs from what was sent, so nothing was kept. Read the data again and tell the user.', {
    table,
    key,
    column,
    kept: false,
  });
}

/** Every value the handler set is what the row holds now. */
function readBack(table: string, key: Rec, sent: Rec, stored: Rec): void {
  for (const [c, v] of Object.entries(sent)) if (!sameCell(table, c, v, stored[c])) mismatch(table, key, c);
}

export interface FlushOptions {
  /** App commands: the pull cursor the command was made against, for `overwrote` notices (§5.6). */
  baseSeq?: number | null;
  /** The app's own sync client: its own earlier writes are not someone else's. */
  clientId?: string | null;
}

/**
 * Writes `tx.staged` and checks each row. An update the stamp trigger skips as a no-op returns no row:
 * the row is read again, and an absent one is `not_found`. A delete of a row already gone (a cascade
 * from a parent deleted in the same command) is nothing to do.
 */
export async function flush(sql: Sql, tx: BaseTx, o: FlushOptions = {}): Promise<Notice[]> {
  const notices: Notice[] = [];
  for (const op of writeOrder(tx.staged)) {
    if (op.op === 'insert') {
      const [r] = await run(sql, buildInsert('pg', op.table, bind(op.table, op.row)));
      if (!r) mismatch(op.table, logKey(op.table, op.row), '*');
      readBack(op.table, logKey(op.table, op.row), op.row, toWire(op.table as RowTable, r.r));
    } else if (op.op === 'update') {
      if (o.baseSeq != null) notices.push(...(await overwritten(sql, tx.owner, op, o.baseSeq, o.clientId ?? null)));
      const [r] = await run(sql, buildUpdate('pg', op.table, op.key, bind(op.table, op.patch)));
      const stored = r?.r ?? (await run(sql, buildSelect('pg', op.table, op.key as Where, { limit: 1 })))[0]?.r;
      if (!stored) throw new CommandError('not_found', `That ${op.table.replace(/_/g, ' ').replace(/s$/, '')} no longer exists`, { table: op.table, key: op.key });
      readBack(op.table, op.key, op.patch, toWire(op.table as RowTable, stored));
    } else {
      await run(sql, buildDelete('pg', op.table, op.key));
    }
  }
  return notices;
}

/**
 * Conflict notices (§5.6): an app command changes a column that another writer changed after the
 * cursor the command was made against. Server order wins; the notice names what was replaced and
 * by whom, so the app can offer Undo.
 */
async function overwritten(sql: Sql, owner: string, op: Extract<RowOp, { op: 'update' }>, baseSeq: number, clientId: string | null): Promise<Notice[]> {
  const key = logKey(op.table, op.key);
  const rows = await sql<{ cols: string[] | null; actor_name: string }[]>`
    select r.cols, s.actor_name from sync.change_rows r
    join sync.change_sets s on s.owner_id = r.owner_id and s.id = r.change_set_id
    where r.owner_id = ${owner} and r.tbl = ${op.table} and r.row_key = ${sql.json(key as never)}::jsonb
      and r.seq > ${baseSeq} and r.op = 'u' and not r.system_only
      and (s.actor_kind <> 'app' or s.client_id is distinct from ${clientId}::uuid)
    order by r.seq desc, r.ord desc`;
  if (!rows.length) return [];
  const changed = new Map<string, string>();
  for (const r of rows) for (const c of r.cols ?? []) if (c in op.patch && !changed.has(c)) changed.set(c, r.actor_name);
  if (!changed.size) return [];
  const [cur] = await run(sql, buildSelect('pg', op.table, op.key as Where, { limit: 1 }));
  if (!cur) return [];
  const before = toWire(op.table as RowTable, cur.r) as Rec;
  const out: Notice[] = [];
  for (const [column, by] of changed) {
    if (sameCell(op.table, column, before[column], op.patch[column])) continue;
    out.push({
      code: 'overwrote',
      message: `Your change replaced ${by}'s edit to ${op.table.replace(/_/g, ' ')}.${column}.`,
      path: [op.table, column],
      detail: { table: op.table, key, column, previous: before[column] ?? null, by },
    });
  }
  return out;
}
