// The generic commit (build spec §7.4): applies a command's staged writes in registry rank order
// (deletes children first, then parents first), rows of one table together. The database decides what
// is stored: its types, checks and keys refuse a row, and nothing here compares what it stored with
// what was sent (ADR 0062). No per-table code: column lists come from schema.gen.ts, keys from the registry.
import {
  CommandError,
  SCHEMA,
  buildDeletes,
  buildInserts,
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

/** Values bound in one statement: Postgres takes 65,535. */
const MOST_VALUES = 30_000;
/**
 * Rows in one statement. Each child row's trigger finds its root by a query planned from the table's statistics; while
 * those don't know the owner's new rows yet, it can read all of the owner's roots for every row. So a statement's time
 * grows with both, and the database allows it 15 s: a large import undone in a few statements could run out of them.
 */
const MOST_ROWS = 1000;
/** Runs of inserts, or of deletes, into one table with the same columns, to go in one statement. An update goes by itself. */
function* batches(ops: readonly RowOp[]): Generator<RowOp[]> {
  let run: RowOp[] = [];
  let shape = '';
  let values = 0;
  for (const op of ops) {
    const columns = op.op === 'insert' ? Object.keys(op.row) : op.op === 'delete' ? Object.keys(op.key) : [];
    const own = `${op.op} ${op.table} ${columns.join()}`;
    if (run.length && (op.op === 'update' || own !== shape || run.length === MOST_ROWS || values + columns.length > MOST_VALUES)) {
      yield run;
      run = [];
      values = 0;
    }
    run.push(op);
    shape = own;
    values += columns.length;
  }
  if (run.length) yield run;
}

export interface FlushOptions {
  /** App commands: the pull cursor the command was made against, for `overwrote` notices (§5.6). */
  baseSeq?: number | null;
  /** The app's own sync client: its own earlier writes are not someone else's. */
  clientId?: string | null;
}

/**
 * Writes `tx.staged`. An update the stamp trigger skips as a no-op returns no row: the row is looked
 * for, and an absent one is `not_found`. A delete of a row already gone (a cascade
 * from a parent deleted in the same command) is nothing to do.
 */
export async function flush(sql: Sql, tx: BaseTx, o: FlushOptions = {}): Promise<Notice[]> {
  const notices: Notice[] = [];
  for (const ops of batches(writeOrder(tx.staged))) {
    const op = ops[0]!;
    if (op.op === 'insert') {
      const rows = (ops as (typeof op)[]).map((o) => bind(o.table, o.row));
      const stored = await run(sql, buildInserts(op.table, rows));
      if (stored.length !== rows.length) throw new Error(`An insert of ${rows.length} rows into ${op.table} stored ${stored.length}`);
    } else if (op.op === 'update') {
      if (o.baseSeq != null) notices.push(...(await overwritten(sql, tx.owner, op, o.baseSeq, o.clientId ?? null)));
      const [r] = await run(sql, buildUpdate('pg', op.table, op.key, bind(op.table, op.patch)));
      if (!r && !(await run(sql, buildSelect('pg', op.table, op.key as Where, { limit: 1 }))).length) throw new CommandError('not_found', `That ${op.table.replace(/_/g, ' ').replace(/s$/, '')} no longer exists`, { table: op.table, key: op.key });
    } else {
      await run(sql, buildDeletes(op.table, (ops as (typeof op)[]).map((o) => o.key)));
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
