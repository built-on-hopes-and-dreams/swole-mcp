// The db generators (build spec §10, §14 "Structure" 7): every generated file is in sync, the phone
// mirror's DDL loads into SQLite, and every CHECK of a registered or catalogue table means the same
// in Postgres, in its SQLite form and in its TypeScript evaluator (rows.gen.ts), on rows drawn from
// each column's type and the literals the CHECK names. Skips the database parts without Postgres.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sql as sqlEval } from '../../packages/shared/src/db/sql-eval.ts';
import { PG_BIN, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { staleFiles } from './check.ts';
import { introspect, mirror, type Table } from './gen.ts';
import { columnsOf, parseCheck, regexToSqlite, toSqlite, toTs, type Node } from './pgexpr.ts';

const skip = PG_BIN ? false : 'no Postgres binaries (set PG_BIN)';

describe('regex patterns in SQLite', () => {
  const db = new DatabaseSync(':memory:');
  const corpus = [
    '', 'a', 'ab', 'abc', 'a1_', 'A1_', 'abcdefghijklmnopqrst', 'abcdefghijklmnopqrstu', '1abc', 'ab-c',
    'cat-bench-press', 'cat-', 'Cat-x', 'cat-a_b', 'cat-x.jpg', 'cat-x.jpeg', 'cat-x.gif', 'cat-x.JPG', 'cat-x.jpgx', 'cat-.png',
    'f-dal', 'f-', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000A', '00000000-0000-4000-8000-00000000000', 'g0000000-0000-4000-8000-000000000000',
    '12345678', '1234567', '12345678901234', '123456789012345', '1234567a', 'a0', '0aZ', 'aZ!', ' a',
  ];
  const patterns = [
    '^[a-z][a-z0-9_]{2,19}$',
    '^cat-[a-z0-9-]+$',
    '^f-[a-z0-9-]+$',
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
    '^cat-[a-z0-9-]+\\.(jpg|jpeg|png|webp)$',
    '^[0-9]{8,14}$',
    '^[0-9A-Za-z]+$',
  ];
  for (const p of patterns) {
    test(p, () => {
      const re = new RegExp(p);
      for (const s of corpus) {
        const got = (db.prepare(`select (${regexToSqlite('?1', p)}) as ok`).get(s) as { ok: number }).ok === 1;
        assert.equal(got, re.test(s), `${JSON.stringify(s)} against ${p}`);
      }
    });
  }
});

describe('generated schema files', { skip }, () => {
  let pg: Pg;
  let tables: Table[];
  before(async () => {
    pg = await startPg();
    tables = introspect(pg);
  });
  after(async () => {
    await pg?.stop();
  });

  test('db:check reports nothing stale', async () => {
    const { stale, skipped } = await staleFiles();
    assert.deepEqual(skipped, []);
    assert.deepEqual(stale, []);
  });

  test('the phone mirror DDL loads into SQLite with foreign keys on, and every table is there', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    const m = mirror(tables);
    for (const s of m.ddl) db.exec(s);
    const names = (db.prepare(`select name from sqlite_master where type = 'table' order by name`).all() as { name: string }[]).map((r) => r.name);
    assert.deepEqual(names, [...m.tables].sort());
  });

  test('every CHECK means the same in Postgres, SQLite and the TypeScript evaluator', () => {
    const db = new DatabaseSync(':memory:');
    let compared = 0;
    for (const t of tables.filter((x) => x.kind === 'owned' || x.kind === 'catalogue')) {
      const types = Object.fromEntries(t.columns.map((c) => [c.name, c.type]));
      const nullable = Object.fromEntries(t.columns.map((c) => [c.name, c.nullable]));
      for (const chk of t.checks) {
        const node = parseCheck(chk.def);
        const cols = columnsOf(node);
        const rows = sampleRows(node, cols, types, nullable);
        // Postgres: the constraint's own expression over typed literals.
        const pgExpr = chk.def.replace(/^CHECK \(/, '').replace(/\)$/, '');
        const values = rows.map((r) => `(${r.map((v, i) => pgLiteral(v, types[cols[i]!]!)).join(', ')})`).join(', ');
        const pgOut = pg.json<(boolean | null)[]>(
          `select json_agg(${pgExpr} order by ord) from (select row_number() over () ord, * from (values ${values}) v(${cols.map((c) => `"${c}"`).join(', ')})) r;`,
        );
        // SQLite: the generated form, the row bound through a CTE.
        const sqliteExpr = toSqlite(node);
        const stmt = db.prepare(`with r(${cols.map((c) => `"${c}"`).join(', ')}) as (select ${cols.map((_, i) => `?${i + 1}`).join(', ')}) select (${sqliteExpr}) as v from r`);
        // TypeScript: the generated evaluator.
        const fn = new Function('sql', 'r', `return ${toTs(node, (c) => `r[${JSON.stringify(c)}]`, types)};`) as (s: typeof sqlEval, r: Record<string, unknown>) => boolean | null;
        rows.forEach((r, i) => {
          const sqliteRow = r.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v)) as (string | number | null)[];
          const lite = (stmt.get(...sqliteRow) as { v: number | null }).v;
          const tsv = fn(sqlEval, Object.fromEntries(cols.map((c, j) => [c, r[j]])));
          const want = pgOut[i]!;
          const where = `${t.name}.${chk.name} on ${JSON.stringify(Object.fromEntries(cols.map((c, j) => [c, r[j]])))}`;
          // The mirror only ever holds canonical (lower-case) uuids, as the server and the phone write them.
          const canonical = r.every((v, j) => types[cols[j]!] !== 'uuid' || v === null || v === String(v).toLowerCase());
          if (canonical) assert.equal(lite == null ? null : lite === 1, want, `SQLite ${where}`);
          assert.equal(tsv, want, `TypeScript ${where}`);
          compared++;
        });
      }
    }
    assert.ok(compared > 1000, `only ${compared} comparisons`);
  });
});

type Value = string | number | boolean | null;

/** Literals a CHECK names, so the samples sit on both sides of every bound and inside every list. */
function literals(n: Node, out: { s: Set<string>; n: Set<number> }) {
  const walk = (x: Node) => {
    if (x.k === 'str') out.s.add(x.v);
    else if (x.k === 'num' && Number.isFinite(x.v)) out.n.add(x.v);
    for (const v of Object.values(x)) {
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) v.forEach((y) => (Array.isArray(y) ? y.forEach(walk) : walk(y as Node)));
        else if ('k' in v) walk(v as Node);
      }
    }
  };
  walk(n);
  return out;
}

const OWNER = '00000000-0000-4000-8000-00000000000a';
const CAT = '00000000-0000-0000-0000-0000000000ca';

function pool(type: string, lit: { s: Set<string>; n: Set<number> }, nullable: boolean): Value[] {
  const nums = [...lit.n].flatMap((x) => [x - 1, x, x + 0.5, x + 1]);
  const out: Value[] = [];
  switch (type) {
    case 'text':
      out.push('', 'a', ' a', 'own', 'x'.repeat(41), 'y'.repeat(81), 'z'.repeat(121), '💪'.repeat(40), '💪'.repeat(41), `${OWNER}/a.jpg`, `${OWNER}/${OWNER}.jpg`);
      for (const s of lit.s) out.push(s, `${s} `, s.toUpperCase(), `${s}x`, s.replace('%', 'abc'));
      break;
    case 'uuid':
      out.push(OWNER, CAT, OWNER.toUpperCase(), '00000000-0000-4000-8000-00000000000b');
      break;
    case 'smallint':
    case 'integer':
    case 'bigint':
      out.push(-1, 0, 1, 2, 3, 5, 9, 4096, ...nums.filter(Number.isInteger));
      break;
    case 'double precision':
    case 'real':
      out.push(-1, 0, 0.25, 0.5, 1, 1.0005, 1.2, 1.375, 2, 2.75, 400, ...nums);
      break;
    case 'boolean':
      out.push(true, false);
      break;
    case 'date':
      out.push('2026-12-19', '2026-12-20', '1899-12-31', '1900-01-01');
      break;
    case 'timestamp with time zone':
      out.push('2026-12-19T01:30:00.000Z', '2026-12-19T18:29:00.000Z', '2026-12-19T18:31:00.000Z', '2026-12-18T22:00:00.000Z');
      break;
    case 'time without time zone':
      out.push('07:00:00');
      break;
    default:
      throw new Error(`no samples for ${type}`);
  }
  if (nullable) out.push(null);
  return [...new Map(out.map((v) => [JSON.stringify(v), v])).values()];
}

/** Every value of each column alone (others at their first value), then a deterministic spread of combinations. */
function sampleRows(n: Node, cols: string[], types: Record<string, string>, nullable: Record<string, boolean>): Value[][] {
  const lit = literals(n, { s: new Set(), n: new Set() });
  const pools = cols.map((c) => pool(types[c]!, lit, nullable[c]!));
  const rows: Value[][] = [];
  pools.forEach((p, i) => p.forEach((v) => rows.push(pools.map((q, j) => (j === i ? v : q[0]!)))));
  let seed = 7;
  const rnd = (k: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % k);
  for (let i = 0; i < 60 && cols.length > 1; i++) rows.push(pools.map((p) => p[rnd(p.length)]!));
  return rows;
}

function pgLiteral(v: Value, type: string): string {
  if (v === null) return `null::${type}`;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return `(${v})::${type}`;
  return `'${v.replace(/'/g, "''")}'::${type}`;
}
