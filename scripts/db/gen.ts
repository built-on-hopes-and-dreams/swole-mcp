// npm run db:gen (build spec §10.2): introspects a throwaway Postgres with the baseline and seeds
// applied (apps/api/src/db/pg-harness.ts) and writes
//   packages/shared/src/db/schema.gen.ts   every table in app: columns, types, nullability, generated
//                                          expressions, keys, uniques, FKs and actions, CHECKs, indexes
//   packages/shared/src/db/rows.gen.ts     one zod row codec per registered and catalogue-only table,
//                                          its bounds and rules taken from the CHECKs (pgexpr.ts)
//   apps/mobile/src/data/mirror.gen.ts     the phone mirror: SQLite DDL of every registered table,
//                                          the FK graph and the phone indexes (rules: spec §6.2), and
//                                          the device catalogue's tables (catalog.db, spec §5.9)
// Hand-written DDL stays the truth for structure; these files only follow it.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { CATALOG_TABLES, OWNED_TABLES, REGISTRY, ownedTable, type TableDef } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { ROOT, SHARED_DB, main, type Output } from './lib.ts';
import { columnsOf, conjuncts, parse, parseCheck, sqliteId, toSqlite, toTs, type Node } from './pgexpr.ts';

export const SCHEMA_FILE = join(SHARED_DB, 'schema.gen.ts');
export const ROWS_FILE = join(SHARED_DB, 'rows.gen.ts');
export const MIRROR_FILE = join(ROOT, 'apps/mobile/src/data/mirror.gen.ts');

// ── introspection ─────────────────────────────────────────────────────────────

export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  generated: string | null;
  default: string | null;
}
export interface Unique {
  name: string;
  columns: string[];
  deferrable: boolean;
  nullsNotDistinct: boolean;
}
export type FkAction = 'no action' | 'restrict' | 'cascade' | 'set null' | 'set default';
export interface ForeignKey {
  name: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
  onDelete: FkAction;
  onUpdate: FkAction;
  setNullColumns: string[] | null;
  deferrable: boolean;
}
export interface Check {
  name: string;
  def: string;
}
export interface Index {
  name: string;
  unique: boolean;
  method: string;
  keys: string[];
  desc: boolean[];
  predicate: string | null;
  constraint: boolean;
  nullsNotDistinct: boolean;
}
export interface Table {
  name: string;
  kind: TableDef['kind'];
  columns: Column[];
  primaryKey: string[];
  uniques: Unique[];
  foreignKeys: ForeignKey[];
  checks: Check[];
  exclusions: string[];
  indexes: Index[];
}

const ACTIONS: Record<string, FkAction> = { a: 'no action', r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' };

export function introspect(pg: Pg): Table[] {
  const attnames = (rel: string, arr: string) =>
    `(select coalesce(json_agg(a.attname order by k.o), '[]') from unnest(${arr}) with ordinality k(n, o) join pg_attribute a on a.attrelid = ${rel} and a.attnum = k.n)`;
  const raw = pg.json<
    {
      name: string;
      columns: Column[];
      cons: { name: string; type: string; def: string; cols: string[]; ref_schema: string | null; ref_table: string | null; ref_cols: string[]; del: string; upd: string; set_null: string[] | null; deferrable: boolean; nnd: boolean | null }[];
      indexes: Index[];
    }[]
  >(`
    select coalesce(json_agg(t order by t.name), '[]') from (
      select c.relname as name,
        (select json_agg(json_build_object(
            'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'nullable', not a.attnotnull,
            'generated', case when a.attgenerated = 's' then pg_get_expr(d.adbin, d.adrelid) end,
            'default', case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end) order by a.attnum)
         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
        (select coalesce(json_agg(json_build_object(
            'name', x.conname, 'type', x.contype, 'def', pg_get_constraintdef(x.oid),
            'cols', ${attnames('x.conrelid', 'x.conkey')},
            'ref_schema', (select nspname from pg_class r join pg_namespace rn on rn.oid = r.relnamespace where r.oid = x.confrelid),
            'ref_table', (select relname from pg_class where oid = x.confrelid),
            'ref_cols', ${attnames('x.confrelid', 'x.confkey')},
            'del', x.confdeltype, 'upd', x.confupdtype,
            'set_null', case when x.confdelsetcols is not null then ${attnames('x.conrelid', 'x.confdelsetcols')} end,
            'deferrable', x.condeferrable,
            'nnd', (select indnullsnotdistinct from pg_index where indexrelid = x.conindid)) order by x.conname), '[]')
         from pg_constraint x where x.conrelid = c.oid) as cons,
        (select coalesce(json_agg(json_build_object(
            'name', ic.relname, 'unique', i.indisunique, 'method', am.amname,
            'keys', array(select pg_get_indexdef(i.indexrelid, k, true) from generate_series(1, i.indnkeyatts) k),
            'desc', array(select (i.indoption[k - 1] & 1) = 1 from generate_series(1, i.indnkeyatts) k),
            'predicate', pg_get_expr(i.indpred, i.indrelid),
            'constraint', exists (select 1 from pg_constraint where conindid = i.indexrelid and conrelid = c.oid),
            'nullsNotDistinct', i.indnullsnotdistinct) order by ic.relname), '[]')
         from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_am am on am.oid = ic.relam where i.indrelid = c.oid) as indexes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind = 'r') t;`);
  const kinds = new Map(REGISTRY.map((t) => [t.name, t.kind]));
  return raw.map((t) => {
    const kind = kinds.get(t.name);
    if (!kind) throw new Error(`app.${t.name} is not in the registry`);
    return {
      name: t.name,
      kind,
      columns: t.columns,
      primaryKey: t.cons.find((c) => c.type === 'p')?.cols ?? [],
      uniques: t.cons.filter((c) => c.type === 'u').map((c) => ({ name: c.name, columns: c.cols, deferrable: c.deferrable, nullsNotDistinct: c.nnd === true })),
      foreignKeys: t.cons
        .filter((c) => c.type === 'f')
        .map((c) => ({
          name: c.name,
          columns: c.cols,
          refSchema: c.ref_schema!,
          refTable: c.ref_table!,
          refColumns: c.ref_cols,
          onDelete: ACTIONS[c.del]!,
          onUpdate: ACTIONS[c.upd]!,
          setNullColumns: c.set_null,
          deferrable: c.deferrable,
        })),
      checks: t.cons.filter((c) => c.type === 'c').map((c) => ({ name: c.name, def: c.def })),
      exclusions: t.cons.filter((c) => c.type === 'x').map((c) => c.name),
      indexes: t.indexes,
    };
  });
}

// ── schema.gen.ts ─────────────────────────────────────────────────────────────

const ts = (v: unknown) => JSON.stringify(v);

export function schemaFile(tables: Table[]): string {
  const body = tables
    .map((t) => {
      const write = t.columns.filter((c) => !c.generated && c.name !== 'seq' && c.name !== 'version').map((c) => c.name);
      return `  ${t.name}: {
    kind: ${ts(t.kind)},
    columns: [
${t.columns.map((c) => `      { name: ${ts(c.name)}, type: ${ts(c.type)}, nullable: ${c.nullable}, generated: ${ts(c.generated)}, default: ${ts(c.default)} },`).join('\n')}
    ],
    /** Columns a write names: no generated column, no seq or version. */
    write: ${ts(write)},
    primaryKey: ${ts(t.primaryKey)},
    uniques: ${ts(t.uniques)},
    foreignKeys: ${ts(t.foreignKeys)},
    checks: ${ts(t.checks)},
    exclusions: ${ts(t.exclusions)},
    indexes: ${ts(t.indexes.map((i) => ({ name: i.name, unique: i.unique, method: i.method, keys: i.keys, desc: i.desc, predicate: i.predicate })))},
  },`;
    })
    .join('\n');
  return `// GENERATED by npm run db:gen from the baseline (supabase/migrations), introspected. Do not edit.
// The structure of every table in schema app, as Postgres reports it (ADR 0047).

export const SCHEMA = {
${body}
} as const;

export type TableName = keyof typeof SCHEMA;
export type TableSchema = (typeof SCHEMA)[TableName];
`;
}

// ── rows.gen.ts ───────────────────────────────────────────────────────────────

const ZOD_TYPES: Record<string, string> = {
  uuid: 'z.guid()',
  text: 'z.string()',
  date: 'z.iso.date()',
  'time without time zone': 'z.iso.time()',
  'timestamp with time zone': 'z.iso.datetime({ offset: true })',
  smallint: 'z.int().gte(-32768).lte(32767)',
  integer: 'z.int().gte(-2147483648).lte(2147483647)',
  bigint: 'z.int()',
  'double precision': 'z.number()',
  real: 'z.number()',
  boolean: 'z.boolean()',
  bytea: 'z.base64()',
};
const NUMERIC = new Set(['smallint', 'integer', 'bigint', 'double precision', 'real']);

interface ColumnCode {
  base: string;
  checks: string[];
  meta: Record<string, number>;
  refines: string[];
}

/** The codec of one table: per-column schemas (single-column CHECKs) and row-level rules (the rest). */
function tableCodec(t: Table): string {
  const types = Object.fromEntries(t.columns.map((c) => [c.name, c.type]));
  const cols = new Map<string, ColumnCode>();
  for (const c of t.columns) {
    const base = ZOD_TYPES[c.type];
    if (!base) throw new Error(`${t.name}.${c.name}: type ${c.type} has no codec`);
    cols.set(c.name, { base, checks: [], meta: {}, refines: [] });
  }
  const rowRules: { path: string; expr: string; name: string }[] = [];
  for (const chk of t.checks) {
    let node: Node;
    try {
      node = parseCheck(chk.def);
    } catch (e) {
      throw new Error(`${t.name}.${chk.name}: ${(e as Error).message}`);
    }
    const used = columnsOf(node);
    if (used.length === 1) {
      const col = used[0]!;
      const cc = cols.get(col)!;
      const parts = conjuncts(node);
      const rest: Node[] = [];
      for (const part of parts) if (!native(part, col, types[col]!, cc, parts.length)) rest.push(part);
      if (rest.length) {
        const expr = rest.map((r) => toTs(r, () => 'v', types)).reduce((a, b) => `sql.and(${a}, ${b})`);
        cc.refines.push(`.refine((v) => ${expr} !== false, { message: ${ts(`check ${chk.name}`)} })`);
      }
    } else {
      rowRules.push({ path: used[0] ?? '', expr: toTs(node, (c) => `r.${c}`, types), name: chk.name });
    }
  }
  const shape = t.columns
    .map((c) => {
      const cc = cols.get(c.name)!;
      const meta = Object.keys(cc.meta).length ? `.meta(${ts(cc.meta)})` : '';
      return `    ${c.name}: ${cc.base}${cc.checks.join('')}${cc.refines.join('')}${meta}${c.nullable ? '.nullable()' : ''},`;
    })
    .join('\n');
  const omit = t.columns.filter((c) => c.generated || c.name === 'seq' || c.name === 'version').map((c) => c.name);
  const refine = rowRules.length
    ? `(r: Record<string, unknown>, ctx: z.RefinementCtx) => {
${rowRules.map((r) => `    if (${r.expr} === false) ctx.addIssue({ code: 'custom', path: [${ts(r.path)}], message: ${ts(`check ${r.name}`)} });`).join('\n')}
  }`
    : null;
  return `const ${t.name}Shape = {
${shape}
};
${refine ? `const ${t.name}Rules = ${refine};\n` : ''}const ${t.name}Row = z.strictObject(${t.name}Shape)${refine ? `.superRefine(${t.name}Rules)` : ''};
const ${t.name}Write = z.strictObject(omit(${t.name}Shape, ${ts(omit)}))${refine ? `.superRefine(${t.name}Rules)` : ''};
`;
}

/** Single-column CHECK parts zod expresses directly. Returns false when the part needs a refine. */
function native(part: Node, col: string, type: string, cc: ColumnCode, nParts: number): boolean {
  const isCol = (n: Node) => n.k === 'col' && n.name === col;
  if (part.k === 'bin' && ['<', '>', '<=', '>='].includes(part.op) && NUMERIC.has(type)) {
    const [c, n, op] = isCol(part.l) && part.r.k === 'num' ? [part.l, part.r, part.op] : isCol(part.r) && part.l.k === 'num' ? [part.r, part.l, flip(part.op)] : [];
    if (c && n?.k === 'num') {
      if (!Number.isFinite(n.v)) return op === '<' || op === '>'; // zod numbers are finite already
      cc.checks.push(`.${({ '<': 'lt', '>': 'gt', '<=': 'lte', '>=': 'gte' } as Record<string, string>)[op!]}(${n.v})`);
      return true;
    }
  }
  if (part.k === 'any' && isCol(part.l) && type === 'text' && nParts === 1 && part.list.every((x) => x.k === 'str')) {
    cc.base = `z.enum(${ts(part.list.map((x) => (x as { v: string }).v))})`;
    return true;
  }
  if (part.k === 'bin' && part.op === '~' && isCol(part.l) && part.r.k === 'str') {
    cc.checks.push(`.regex(new RegExp(${ts(part.r.v)}))`);
    return true;
  }
  // char_length bounds: exact (code points) in a refine, and as minLength/maxLength for JSON schema.
  if (part.k === 'bin' && ['<', '>', '<=', '>='].includes(part.op) && part.l.k === 'call' && part.l.fn === 'char_length' && isCol(part.l.args[0]!) && part.r.k === 'num') {
    const n = part.r.v;
    if (part.op === '<=') cc.meta.maxLength = n;
    if (part.op === '<') cc.meta.maxLength = n - 1;
    if (part.op === '>=') cc.meta.minLength = n;
    if (part.op === '>') cc.meta.minLength = n + 1;
    return false;
  }
  return false;
}
const flip = (op: string) => ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=' })[op]!;

export function rowsFile(tables: Table[]): string {
  const coded = tables.filter((t) => t.kind === 'owned' || t.kind === 'catalogue');
  return `// GENERATED by npm run db:gen from the baseline's CHECK constraints (scripts/db/pgexpr.ts). Do not edit.
// One zod codec per registered and catalogue-only table: \`ROW\` reads a stored row (every column),
// \`WRITE\` checks a row before it is written (no generated column, no seq or version). Single-column
// CHECKs are column rules; the rest are row rules named after their constraint (ADR 0047).
import { z } from 'zod';
import { sql } from './sql-eval.ts';

function omit<S extends Record<string, z.ZodType>, K extends keyof S>(shape: S, keys: readonly K[]): Omit<S, K> {
  const out: Record<string, z.ZodType> = { ...shape };
  for (const k of keys) delete out[k as string];
  return out as Omit<S, K>;
}

${coded.map(tableCodec).join('\n')}
export const ROW = {
${coded.map((t) => `  ${t.name}: ${t.name}Row,`).join('\n')}
};
export const WRITE = {
${coded.map((t) => `  ${t.name}: ${t.name}Write,`).join('\n')}
};
export type RowTable = keyof typeof ROW;
export type Row<T extends RowTable> = z.infer<(typeof ROW)[T]>;
export type WriteRow<T extends RowTable> = z.infer<(typeof WRITE)[T]>;
`;
}

// ── mirror.gen.ts ─────────────────────────────────────────────────────────────

const SQLITE_TYPES: Record<string, string> = {
  uuid: 'TEXT',
  text: 'TEXT',
  date: 'TEXT',
  'time without time zone': 'TEXT',
  'timestamp with time zone': 'TEXT',
  'double precision': 'REAL',
  real: 'REAL',
  smallint: 'INTEGER',
  integer: 'INTEGER',
  bigint: 'INTEGER',
  boolean: 'INTEGER',
  bytea: 'BLOB',
};

/** A column default SQLite can hold as a literal; function defaults (now()) are left to the writer. */
function sqliteDefault(d: string | null): string | null {
  if (d == null) return null;
  if (d === 'true') return '1';
  if (d === 'false') return '0';
  if (/^-?[0-9]+(\.[0-9]+)?$/.test(d)) return d;
  const m = /^'((?:[^']|'')*)'::[a-z ]+$/.exec(d);
  return m ? `'${m[1]}'` : null;
}

export interface MirrorFk {
  table: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: FkAction;
  onUpdate: FkAction;
  setNullColumns: string[] | null;
  /** Points at a catalogue-capable reference (*_owner_id): the catalogue rows live in catalog.db. */
  catalogueRef: boolean;
  /** Written into the mirror DDL; otherwise only the engine and the server hold it. */
  inDdl: boolean;
}

/**
 * SQLite DDL of one table: its columns, keys, CHECKs, the FKs to tables in `within` (deferred), and
 * its indexes. `schema` qualifies the table and index names for an attached database (`cat`).
 */
function tableDdl(t: Table, within: Map<string, Table>, o: { schema?: string; phoneIndexes?: readonly (readonly string[])[] } = {}): { ddl: string[]; fks: MirrorFk[] } {
  const q = (name: string) => (o.schema ? `${o.schema}.${name}` : name);
  const ddl: string[] = [];
  const fks: MirrorFk[] = [];
  const keysOf = (x: Table) => [x.primaryKey, ...x.uniques.filter((u) => !u.deferrable && !u.nullsNotDistinct).map((u) => u.columns)];
  const generatedOwner = new Set(t.columns.filter((c) => c.generated && c.name.endsWith('_owner_id')).map((c) => c.name));
  const lines: string[] = [];
  for (const c of t.columns) {
    const type = SQLITE_TYPES[c.type];
    if (!type) throw new Error(`${t.name}.${c.name}: type ${c.type} has no SQLite form`);
    let line = `${sqliteId(c.name)} ${type}`;
    if (c.generated) line += ` GENERATED ALWAYS AS (${toSqlite(parse(c.generated))}) STORED`;
    if (!c.nullable) line += ' NOT NULL';
    const d = sqliteDefault(c.default);
    if (d != null && !c.generated) line += ` DEFAULT ${d}`;
    lines.push(line);
  }
  lines.push(`PRIMARY KEY (${t.primaryKey.map(sqliteId).join(', ')})`);
  for (const u of t.uniques) if (!u.deferrable && !u.nullsNotDistinct) lines.push(`CONSTRAINT ${u.name} UNIQUE (${u.columns.map(sqliteId).join(', ')})`);
  for (const chk of t.checks) lines.push(`CONSTRAINT ${chk.name} CHECK (${toSqlite(parseCheck(chk.def))})`);
  for (const fk of t.foreignKeys) {
    if (fk.refSchema !== 'app' || !within.has(fk.refTable)) continue;
    const catalogueRef = fk.columns.some((c) => generatedOwner.has(c));
    const partialSetNull = fk.onDelete === 'set null' && fk.setNullColumns != null && fk.setNullColumns.length < fk.columns.length;
    const inDdl = !catalogueRef;
    fks.push({ table: t.name, columns: fk.columns, refTable: fk.refTable, refColumns: fk.refColumns, onDelete: fk.onDelete, onUpdate: fk.onUpdate, setNullColumns: fk.setNullColumns, catalogueRef, inDdl });
    if (!inDdl) continue;
    const parent = within.get(fk.refTable)!;
    if (!keysOf(parent).some((k) => k.length === fk.refColumns.length && k.every((c) => fk.refColumns.includes(c)))) {
      throw new Error(`${t.name} -> ${fk.refTable} (${fk.refColumns}): no primary or unique key on those columns in the mirror`);
    }
    // SQLite's SET NULL nulls every FK column (owner_id included): a column-list SET NULL is left to the engine.
    const del = fk.onDelete === 'cascade' ? ' ON DELETE CASCADE' : fk.onDelete === 'restrict' ? ' ON DELETE RESTRICT' : fk.onDelete === 'set null' && !partialSetNull ? ' ON DELETE SET NULL' : '';
    const upd = fk.onUpdate === 'cascade' ? ' ON UPDATE CASCADE' : fk.onUpdate === 'restrict' ? ' ON UPDATE RESTRICT' : '';
    lines.push(`FOREIGN KEY (${fk.columns.map(sqliteId).join(', ')}) REFERENCES ${fk.refTable} (${fk.refColumns.map(sqliteId).join(', ')})${del}${upd} DEFERRABLE INITIALLY DEFERRED`);
  }
  ddl.push(`CREATE TABLE ${q(t.name)} (\n  ${lines.join(',\n  ')}\n)`);
  // Indexes: nulls-not-distinct uniques as unique indexes over ifnull(), partial and expression uniques,
  // deferrable uniques as plain indexes (SQLite can't defer a unique; the server enforces it), and
  // every server btree index; GIN, GiST and exclusion indexes stay on the server.
  const colType = Object.fromEntries(t.columns.map((c) => [c.name, c]));
  const seen: string[][] = [];
  const key = (cols: string[]) => cols.filter((c, i) => !(i === 0 && c === 'owner_id')).join(',');
  for (const u of t.uniques) {
    if (u.nullsNotDistinct) {
      const cols = u.columns.map((c) => (colType[c]!.nullable ? `ifnull(${sqliteId(c)}, '')` : sqliteId(c)));
      ddl.push(`CREATE UNIQUE INDEX ${q(u.name)} ON ${t.name} (${cols.join(', ')})`);
    } else if (u.deferrable) {
      ddl.push(`CREATE INDEX ${q(u.name)} ON ${t.name} (${u.columns.map(sqliteId).join(', ')})`);
      seen.push(u.columns);
    }
  }
  for (const i of t.indexes) {
    if (i.constraint || i.method !== 'btree') continue;
    const keys = i.keys.map((k, n) => `${toSqlite(parse(k))}${i.desc[n] ? ' DESC' : ''}`);
    const where = i.predicate ? ` WHERE ${toSqlite(parse(i.predicate))}` : '';
    ddl.push(`CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${q(i.name)} ON ${t.name} (${keys.join(', ')})${where}`);
    if (!i.predicate) seen.push(i.keys);
  }
  (o.phoneIndexes ?? []).forEach((cols, n) => {
    if (seen.some((s) => key(s) === key([...cols]))) return;
    ddl.push(`CREATE INDEX ${q(`${t.name}_phone_${n + 1}`)} ON ${t.name} (${cols.map(sqliteId).join(', ')})`);
  });
  return { ddl, fks };
}

export function mirror(tables: Table[]): { ddl: string[]; fks: MirrorFk[]; tables: string[] } {
  const registered = new Map(tables.filter((t) => t.kind === 'owned').map((t) => [t.name, t]));
  const order = OWNED_TABLES.map((t) => registered.get(t.name)!);
  const ddl: string[] = [];
  const fks: MirrorFk[] = [];
  for (const t of order) {
    const d = tableDdl(t, registered, { phoneIndexes: ownedTable(t.name)?.phoneIndexes });
    ddl.push(...d.ddl);
    fks.push(...d.fks);
  }
  return { ddl, fks, tables: order.map((t) => t.name) };
}

/**
 * The device-wide catalogue (ADR 0051, spec §5.9): the tables of every catalogue domain, parents
 * first, in the attached database `cat`. They hold catalogue-account rows only.
 */
export function catalogue(tables: Table[]): { ddl: string[]; tables: string[] } {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const names = Object.values(CATALOG_TABLES).flatMap((d) => [d.parent, ...d.children]);
  const within = new Map(names.map((n) => [n, byName.get(n)!]));
  const ddl = names.flatMap((n) => {
    const t = byName.get(n);
    if (!t) throw new Error(`catalogue table ${n} is not in the baseline`);
    return tableDdl(t, within, { schema: 'cat' }).ddl;
  });
  return { ddl, tables: names };
}

export function mirrorFile(tables: Table[]): string {
  const m = mirror(tables);
  const c = catalogue(tables);
  const hash = createHash('sha256').update(JSON.stringify(m)).digest('hex').slice(0, 16);
  const catHash = createHash('sha256').update(JSON.stringify(c)).digest('hex').slice(0, 16);
  return `// GENERATED by npm run db:gen from the baseline (scripts/db/gen.ts, build spec §6.2). Do not edit.
// The phone's mirror of every registered table: same names and columns (owner_id included), the
// CHECKs in SQLite form, FKs between mirror tables deferred, the server's btree indexes and the
// registry's phone indexes. Lookup and catalogue references, exclusion constraints and constraint
// triggers stay on the server; \`FK_GRAPH\` lists every FK between mirror tables for the engine.
// \`CATALOG_DDL\` creates the device-wide catalogue (catalog.db, attached as \`cat\`).

export interface MirrorFk {
  table: string;
  columns: readonly string[];
  refTable: string;
  refColumns: readonly string[];
  onDelete: 'no action' | 'restrict' | 'cascade' | 'set null' | 'set default';
  onUpdate: 'no action' | 'restrict' | 'cascade' | 'set null' | 'set default';
  setNullColumns: readonly string[] | null;
  catalogueRef: boolean;
  inDdl: boolean;
}

/** Changes whenever the mirror's structure does (kept in the database's _meta to detect an old file). */
export const MIRROR_SCHEMA_HASH = ${ts(hash)};

/** Mirror tables in registry rank order (parents first). */
export const MIRROR_TABLES: readonly string[] = ${ts(m.tables)};

export const MIRROR_DDL: readonly string[] = [
${m.ddl.map((s) => `  ${ts(s)},`).join('\n')}
];

export const FK_GRAPH: readonly MirrorFk[] = [
${m.fks.map((f) => `  ${ts(f)},`).join('\n')}
];

/** Changes whenever the device catalogue's structure does (kept in cat._meta: an old catalog.db is rebuilt). */
export const CATALOG_SCHEMA_HASH = ${ts(catHash)};

/** Tables of the device-wide catalog.db, attached as \`cat\` (parents first). */
export const CATALOG_DB_TABLES: readonly string[] = ${ts(c.tables)};

export const CATALOG_DDL: readonly string[] = [
${c.ddl.map((s) => `  ${ts(s)},`).join('\n')}
];
`;
}

// ── driver ────────────────────────────────────────────────────────────────────

export function genOutput(tables: Table[]): Output {
  return { files: { [SCHEMA_FILE]: schemaFile(tables), [ROWS_FILE]: rowsFile(tables), [MIRROR_FILE]: mirrorFile(tables) } };
}

export async function genFromHarness(): Promise<Output> {
  if (!PG_BIN) throw new Error('db:gen needs Postgres binaries (set PG_BIN)');
  const pg = await startPg();
  try {
    return genOutput(introspect(pg));
  } finally {
    await pg.stop();
  }
}

void main('db:gen', genFromHarness, import.meta.url);
