/**
 * Rows as the mirror stores them (build spec §6.2): the wire form of the generated row codecs, with
 * booleans as 0/1 and every timestamp as ISO 8601 UTC with milliseconds, so SQLite compares and
 * sorts them as text in time order. bytea stays base64 text. Keys are the registry key, written as
 * a JSON array in key order (`keyText`), so the server's jsonb row_key and the phone's own writes
 * name a row the same way.
 */
import { SCHEMA, ownedTable, type Rec, type Scalar, type Where } from '@swole/shared';
import type { SqlDb, SqlValue } from './sqlite';

interface ColumnDef {
  name: string;
  type: string;
  nullable: boolean;
  generated: string | null;
  default: string | null;
}
interface TableDef {
  columns: readonly ColumnDef[];
  write: readonly string[];
  primaryKey: readonly string[];
}
const S = SCHEMA as unknown as Record<string, TableDef>;

export const tableDef = (t: string): TableDef => {
  const d = S[t];
  if (!d) throw new Error(`unknown table ${t}`);
  return d;
};

const TS = 'timestamp with time zone';
const typeOf = (t: string, c: string) => tableDef(t).columns.find((x) => x.name === c)?.type;

/** Columns a stored row holds that a write may name: every column but the generated ones (seq and version included). */
const storable = new Map<string, readonly string[]>();
export const storableColumns = (t: string): readonly string[] => {
  let cols = storable.get(t);
  if (!cols) storable.set(t, (cols = tableDef(t).columns.filter((c) => !c.generated).map((c) => c.name)));
  return cols;
};

/** One value as SQLite stores it. */
export function storeValue(t: string, c: string, v: unknown): SqlValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const type = typeOf(t, c);
  if (type === TS) return new Date(String(v)).toISOString();
  if (typeof v === 'object' && !(v instanceof Uint8Array)) throw new Error(`${t}.${c}: not a column value`);
  return v as SqlValue;
}

/** A row's named columns as stored (only columns the table has and a write may name). */
export function toStored(t: string, row: Rec): Rec {
  const out: Rec = {};
  const cols = storableColumns(t);
  for (const c of cols) if (c in row) out[c] = storeValue(t, c, row[c]);
  return out;
}

/** A stored row as the codecs read it: booleans back to true/false. */
export function fromStored(t: string, row: Rec): Rec {
  const out: Rec = { ...row };
  for (const c of tableDef(t).columns) if (c.type === 'boolean' && out[c.name] != null) out[c.name] = out[c.name] === 1 || out[c.name] === true;
  return out;
}

/** A Where's values as stored, so SQLite compares like with like (timestamps as UTC text, booleans as 0/1). */
export function storedWhere(t: string, where: Where): Where {
  const out: Record<string, Where[string]> = {};
  const v = (c: string, x: Scalar | undefined) => (x === undefined ? undefined : (storeValue(t, c, x) as Scalar));
  for (const [c, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (cond === null || typeof cond !== 'object') out[c] = v(c, cond as Scalar);
    else if ('in' in cond) out[c] = { in: cond.in.map((x) => v(c, x) as Scalar) };
    else out[c] = Object.fromEntries(Object.entries(cond).map(([op, x]) => [op, v(c, x as Scalar)])) as Where[string];
  }
  return out;
}

/** The registry key of a table (owned tables), else its primary key (catalogue tables). */
export const keyColumns = (t: string): readonly string[] => ownedTable(t)?.key ?? tableDef(t).primaryKey;

/** A row's key (owner_id included) with stored values. */
export const keyOf = (t: string, row: Rec): Rec => Object.fromEntries(keyColumns(t).map((c) => [c, storeValue(t, c, row[c])]));

/** The key as one string: a JSON array of stored values in key order. */
export const keyText = (t: string, keyOrRow: Rec): string => JSON.stringify(keyColumns(t).map((c) => storeValue(t, c, keyOrRow[c])));

/** The key a keyText names, as an object. */
export const keyFromText = (t: string, text: string): Rec => {
  const vals = JSON.parse(text) as unknown[];
  return Object.fromEntries(keyColumns(t).map((c, i) => [c, vals[i]]));
};

const id = (c: string) => `"${c}"`;
const ref = (t: string, schema?: string) => (schema ? `${schema}.${id(t)}` : id(t));

/** The stored row with this key, or null. */
export function storedRow(sql: SqlDb, t: string, key: Rec, schema?: string): Rec | null {
  const cols = keyColumns(t);
  return sql.getFirstSync<Rec>(`SELECT * FROM ${ref(t, schema)} WHERE ${cols.map((c) => `${id(c)} = ?`).join(' AND ')}`, ...cols.map((c) => storeValue(t, c, key[c])));
}

/** Writes a whole row (insert, or update every named column of the row with its key). Never REPLACE: that would cascade deletes. */
export function upsertStored(sql: SqlDb, t: string, row: Rec, schema?: string): void {
  const s = toStored(t, row);
  const cols = Object.keys(s);
  const key = keyColumns(t);
  const rest = cols.filter((c) => !key.includes(c));
  sql.runSync(
    `INSERT INTO ${ref(t, schema)} (${cols.map(id).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})` +
      ` ON CONFLICT (${key.map(id).join(', ')}) DO ${rest.length ? `UPDATE SET ${rest.map((c) => `${id(c)} = excluded.${id(c)}`).join(', ')}` : 'NOTHING'}`,
    ...cols.map((c) => s[c] as SqlValue),
  );
}

export function insertStored(sql: SqlDb, t: string, row: Rec): void {
  const s = toStored(t, row);
  const cols = Object.keys(s);
  sql.runSync(`INSERT INTO ${id(t)} (${cols.map(id).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => s[c] as SqlValue));
}

export function updateStored(sql: SqlDb, t: string, key: Rec, patch: Rec): void {
  const s = toStored(t, patch);
  const cols = Object.keys(s);
  if (!cols.length) return;
  const k = keyColumns(t);
  sql.runSync(
    `UPDATE ${id(t)} SET ${cols.map((c) => `${id(c)} = ?`).join(', ')} WHERE ${k.map((c) => `${id(c)} = ?`).join(' AND ')}`,
    ...cols.map((c) => s[c] as SqlValue),
    ...k.map((c) => storeValue(t, c, key[c])),
  );
}

export function deleteStored(sql: SqlDb, t: string, key: Rec, schema?: string): void {
  const k = keyColumns(t);
  sql.runSync(`DELETE FROM ${ref(t, schema)} WHERE ${k.map((c) => `${id(c)} = ?`).join(' AND ')}`, ...k.map((c) => storeValue(t, c, key[c])));
}

/** Values of two stored rows are the same (timestamps compare as instants because both are stored normalized). */
export const sameStored = (t: string, c: string, a: unknown, b: unknown): boolean => storeValue(t, c, a ?? null) === storeValue(t, c, b ?? null);

/** A column's default as SQLite stores it (a function default such as now() has none here: the writer fills it). */
function defaultValue(t: string, c: ColumnDef): SqlValue {
  const d = c.default;
  if (d == null) return null;
  if (d === 'true') return 1;
  if (d === 'false') return 0;
  if (/^-?[0-9]+(\.[0-9]+)?$/.test(d)) return Number(d);
  const m = /^'((?:[^']|'')*)'::[a-z ]+$/.exec(d);
  return m ? m[1]!.replace(/''/g, "'") : null;
}

/** A whole stored row: every storable column, the row's value or else the column's default (what an INSERT would have stored). */
export function completeRow(t: string, row: Rec): Rec {
  const out: Rec = {};
  for (const c of tableDef(t).columns) {
    if (c.generated) continue;
    out[c.name] = c.name in row ? storeValue(t, c.name, row[c.name]) : defaultValue(t, c);
  }
  return out;
}
