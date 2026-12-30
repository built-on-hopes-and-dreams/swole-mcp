/**
 * The one small, portable SQL builder (build spec §7.2): selects, inserts, updates and deletes over
 * the generated schema, written for Postgres (`$1`, tables in schema `app`) or SQLite (`?`, the
 * phone's mirror). No ORM, no query language of its own: a `Where` is a conjunction of column
 * conditions, an `Order` a list of columns. `matches` and `compareBy` evaluate the same `Where` and
 * `Order` in TypeScript, for the in-memory Tx the shared tests use.
 *
 * Every value the SQLite dialect binds is the mirror's stored form (`sqliteValue`): a timestamptz as
 * its canonical instant, so the phone's text comparisons and orderings are by instant, as Postgres'
 * are; a boolean as 0/1. Postgres takes values as they are and compares instants itself.
 */
import { SCHEMA, type TableName } from './schema.gen.ts';
import { canonicalInstant } from './time.ts';

export type Dialect = 'pg' | 'sqlite';

/**
 * Ids bound in one `IN (…)` list. SQLite refuses a statement with more bound parameters than its
 * SQLITE_MAX_VARIABLE_NUMBER (999 in builds before 3.32), so a longer list is read in chunks of this
 * size, leaving room for the statement's other parameters. The shared Tx chunks by it too, so a read
 * behaves the same on the phone and the server.
 */
export const SQL_IN_CHUNK = 500;
export type Scalar = string | number | boolean | null;
/** A column condition: equal (null: is null), one of a list, or comparisons (several at once: a range). */
export type Cond = Scalar | { in: readonly Scalar[] } | { ne?: Scalar; lt?: Scalar; lte?: Scalar; gt?: Scalar; gte?: Scalar };
export type Where = Readonly<Record<string, Cond | undefined>>;
export type Order = readonly (readonly [string, 'asc' | 'desc'])[];
export type Rec = Record<string, unknown>;
export interface Query {
  text: string;
  params: Scalar[];
}

const OPS = { ne: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=' } as const;

const columnsOf = (table: string) => (SCHEMA as Record<string, { columns: readonly { name: string; type: string }[] }>)[table]?.columns;
const typeOf = (table: string, col: string) => columnsOf(table)?.find((c) => c.name === col)?.type;

function checkColumn(table: string, col: string) {
  if (!columnsOf(table)) throw new Error(`unknown table ${table}`);
  if (!typeOf(table, col)) throw new Error(`unknown column ${table}.${col}`);
}

const quote = (d: Dialect, id: string) => (d === 'pg' ? `"${id}"` : `"${id}"`);
/** Postgres tables live in schema `app`; on the phone a table is the mirror's, or an attached database's (`cat`). */
const tableRef = (d: Dialect, t: string, schema?: string) => (d === 'pg' ? `app.${quote(d, t)}` : schema ? `${schema}.${quote(d, t)}` : quote(d, t));

const TS = 'timestamp with time zone';

/**
 * A column value as the phone's SQLite mirror stores and compares it: null, a boolean as 0/1, a
 * timestamptz as its canonical instant (ISO 8601 UTC with milliseconds), anything else as it is.
 */
export function sqliteValue(table: string, col: string, v: unknown): string | number | null | Uint8Array {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeOf(table, col) === TS) return canonicalInstant(String(v));
  if (typeof v === 'object' && !(v instanceof Uint8Array)) throw new Error(`${table}.${col}: not a column value`);
  return v as string | number | Uint8Array;
}

class Params {
  readonly list: Scalar[] = [];
  private readonly d: Dialect;
  private readonly table: string;
  constructor(d: Dialect, table: string) {
    this.d = d;
    this.table = table;
  }
  /** Binds a value of column `col` (in SQLite, as the mirror stores it). */
  add(col: string, v: Scalar): string {
    this.list.push(this.d === 'sqlite' ? (sqliteValue(this.table, col, v) as Scalar) : v);
    return this.d === 'pg' ? `$${this.list.length}` : '?';
  }
}

function whereSql(d: Dialect, table: string, where: Where, p: Params, alias = 't'): string {
  const parts: string[] = [];
  for (const [col, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    checkColumn(table, col);
    const c = `${alias}.${quote(d, col)}`;
    if (cond === null) parts.push(`${c} is null`);
    else if (typeof cond !== 'object') parts.push(`${c} = ${p.add(col, cond)}`);
    else if ('in' in cond) parts.push(cond.in.length ? `${c} in (${cond.in.map((v) => p.add(col, v)).join(', ')})` : 'false');
    else
      for (const [op, v] of Object.entries(cond) as [keyof typeof OPS, Scalar | undefined][]) {
        if (v === undefined) continue;
        if (!(op in OPS)) throw new Error(`unknown condition ${op}`);
        if (v === null) {
          if (op !== 'ne') throw new Error(`${op} null`);
          parts.push(`${c} is not null`);
        } else parts.push(`${c} ${OPS[op]} ${p.add(col, v)}`);
      }
  }
  return parts.length ? parts.join(' and ') : 'true';
}

/** select <projection> from <table> t where … order by … limit … */
export function buildSelect(d: Dialect, table: string, where: Where, o: { order?: Order; limit?: number; projection?: string; schema?: string } = {}): Query {
  const p = new Params(d, table);
  const order = (o.order ?? []).map(([c, dir]) => (checkColumn(table, c), `t.${quote(d, c)} ${dir}`));
  const text =
    `select ${o.projection ?? (d === 'pg' ? 'to_jsonb(t) as r' : 't.*')} from ${tableRef(d, table, o.schema)} t where ${whereSql(d, table, where, p)}` +
    (order.length ? ` order by ${order.join(', ')}` : '') +
    (o.limit != null ? ` limit ${Math.max(0, Math.floor(o.limit))}` : '');
  return { text, params: p.list };
}

/** insert … returning the stored row. */
export const buildInsert = (d: Dialect, table: string, row: Rec): Query => insertSql(d, table, [row], d === 'pg' ? 'to_jsonb(t) as r' : '*');
/** One insert of many rows, which name the same columns. */
export const buildInserts = (table: string, rows: readonly Rec[]): Query => insertSql('pg', table, rows, '1 as stored');

function insertSql(d: Dialect, table: string, rows: readonly Rec[], returning: string): Query {
  const p = new Params(d, table);
  const cols = Object.keys(rows[0]!);
  cols.forEach((c) => checkColumn(table, c));
  const values = rows.map((row) => `(${cols.map((c) => p.add(c, row[c] as Scalar)).join(', ')})`);
  return { text: `insert into ${tableRef(d, table)}${d === 'pg' ? ' as t' : ''} (${cols.map((c) => quote(d, c)).join(', ')}) values ${values.join(', ')} returning ${returning}`, params: p.list };
}

/** update … set <changed columns> where <key> returning the stored row. */
export function buildUpdate(d: Dialect, table: string, key: Rec, patch: Rec): Query {
  const p = new Params(d, table);
  const sets = Object.keys(patch).map((c) => (checkColumn(table, c), `${quote(d, c)} = ${p.add(c, patch[c] as Scalar)}`));
  if (!sets.length) throw new Error(`update of ${table} with nothing to set`);
  const text =
    `update ${tableRef(d, table)}${d === 'pg' ? ' as t' : ''} set ${sets.join(', ')} where ${whereSql(d, table, key as Where, p, d === 'pg' ? 't' : quote(d, table))}` +
    (d === 'pg' ? ' returning to_jsonb(t) as r' : ' returning *');
  return { text, params: p.list };
}

/** delete … where <key> returning the key. */
export function buildDelete(d: Dialect, table: string, key: Rec): Query {
  const p = new Params(d, table);
  const alias = d === 'pg' ? 't' : quote(d, table);
  const text = `delete from ${tableRef(d, table)}${d === 'pg' ? ' as t' : ''} where ${whereSql(d, table, key as Where, p, alias)} returning ${Object.keys(key)
    .map((c) => `${alias}.${quote(d, c)}`)
    .join(', ')}`;
  return { text, params: p.list };
}

/** One delete of many rows by their keys, which name the same columns. */
export function buildDeletes(table: string, keys: readonly Rec[]): Query {
  const p = new Params('pg', table);
  const cols = Object.keys(keys[0]!);
  cols.forEach((c) => checkColumn(table, c));
  const values = keys.map((key) => `(${cols.map((c) => `${p.add(c, key[c] as Scalar)}::${typeOf(table, c)}`).join(', ')})`);
  const names = cols.map((c) => quote('pg', c));
  return { text: `delete from ${tableRef('pg', table)} as t using (values ${values.join(', ')}) as v (${names.join(', ')}) where ${names.map((c) => `t.${c} = v.${c}`).join(' and ')}`, params: p.list };
}

// ── the same semantics in TypeScript ───────────────────────────────────────────

/** A stored value as a comparable: timestamps as instants, everything else as is. */
function comparable(table: string, col: string, v: unknown): unknown {
  if (v == null) return null;
  return typeOf(table, col) === TS ? Date.parse(String(v)) : v;
}

const lt = (a: unknown, b: unknown) => (a as number | string) < (b as number | string);

/** Does a row satisfy a Where (SQL semantics: a comparison with null is false)? */
export function matches(table: TableName | string, row: Rec, where: Where): boolean {
  for (const [col, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    const v = comparable(table, col, row[col]);
    if (cond === null) {
      if (v !== null) return false;
      continue;
    }
    if (typeof cond !== 'object') {
      if (v === null || v !== comparable(table, col, cond)) return false;
      continue;
    }
    if ('in' in cond) {
      if (v === null || !cond.in.some((x) => comparable(table, col, x) === v)) return false;
      continue;
    }
    for (const [op, raw] of Object.entries(cond) as [keyof typeof OPS, Scalar | undefined][]) {
      if (raw === undefined) continue;
      const x = comparable(table, col, raw);
      if (op === 'ne' && x === null) {
        if (v === null) return false;
        continue;
      }
      if (v === null || x === null) return false;
      const ok = op === 'ne' ? v !== x : op === 'lt' ? lt(v, x) : op === 'lte' ? !lt(x, v) : op === 'gt' ? lt(x, v) : !lt(v, x);
      if (!ok) return false;
    }
  }
  return true;
}

/** A comparator for an Order (nulls last ascending, first descending, as Postgres). */
export function compareBy(table: string, order: Order): (a: Rec, b: Rec) => number {
  return (a, b) => {
    for (const [col, dir] of order) {
      const x = comparable(table, col, a[col]);
      const y = comparable(table, col, b[col]);
      if (x === y) continue;
      const c = x === null ? 1 : y === null ? -1 : lt(x, y) ? -1 : 1;
      return dir === 'asc' ? c : -c;
    }
    return 0;
  };
}

/** Two stored values are the same (timestamps compare as instants). */
export const sameCell = (table: string, col: string, a: unknown, b: unknown): boolean => comparable(table, col, a ?? null) === comparable(table, col, b ?? null);
