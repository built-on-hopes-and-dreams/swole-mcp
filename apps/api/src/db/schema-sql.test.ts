// Structure of the baseline (build spec §14 "Structure"): on a throwaway Postgres with the baseline
// and seeds applied (pg-harness.ts). Every table is classified and the registry agrees with
// sync.tables; every registered table has the keys, columns, triggers, RLS and grants the generic
// paths rely on; foreign keys carry the owner and are indexed; generated columns and lookups equal
// the TS sources. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { METRICS, NUTRIENTS, OWNED_TABLES, REGISTRY, audienceRules, lookups, tablesOfKind } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from './pg-harness.ts';

interface Fk {
  tbl: string;
  ref: string;
  cols: string[];
  ref_cols: string[];
  ref_schema: string;
  schema: string;
}

describe('baseline structure', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const rows = <T>(sql: string) => pg.json<T[]>(`select coalesce(json_agg(_r), '[]') from (${sql}) _r;`);
  const registered = new Set(OWNED_TABLES.map((t) => t.name));
  const lookupTables = new Set(tablesOfKind('lookup'));

  before(async () => {
    pg = await startPg();
  });
  after(async () => {
    await pg?.stop();
  });

  test('every table in app is registered, catalogue-only, a lookup or server-owned, and sync.tables equals the registry', () => {
    const inDb = rows<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'app' order by 1`).map((r) => r.t);
    assert.deepEqual(inDb, REGISTRY.map((t) => t.name).sort());
    assert.equal(new Set(REGISTRY.map((t) => t.name)).size, REGISTRY.length, 'a table is listed twice');
    const sync = rows<Record<string, unknown>>(
      `select name, rank, root, root_fk, root_key, root_key_type, key_cols, read_class, write_scope, delete_mode, holds_catalogue from sync.tables order by rank`,
    );
    assert.deepEqual(
      sync,
      OWNED_TABLES.map((t) => ({
        name: t.name,
        rank: t.rank,
        root: t.root ?? null,
        root_fk: t.rootFk ?? null,
        root_key: t.rootKey ?? null,
        root_key_type: t.root ? (t.rootKeyType ?? 'uuid') : null,
        key_cols: t.key,
        read_class: t.readClass,
        write_scope: t.writeScope,
        delete_mode: t.deleteMode,
        holds_catalogue: t.holdsCatalogue ?? false,
      })),
    );
    const writers = rows<{ t: string; c: string; k: string }>(`select table_name t, column_name c, actor_kind k from sync.column_writers order by 1, 2, 3`);
    const want = OWNED_TABLES.flatMap((t) => Object.entries(t.writers ?? {}).flatMap(([c, ks]) => ks.map((k) => ({ t: t.name, c, k })))).sort(
      (a, b) => `${a.t}.${a.c}.${a.k}`.localeCompare(`${b.t}.${b.c}.${b.k}`),
    );
    assert.deepEqual(writers, want);
    const scopes = new Set(rows<{ id: string }>(`select id from app.agent_scopes`).map((r) => r.id));
    for (const t of OWNED_TABLES) if (t.writeScope) assert.ok(scopes.has(t.writeScope), `${t.name}: write scope ${t.writeScope} is not an agent scope`);
  });

  test('every registered table: owner_id leads the key, seq, version on roots, the sync triggers, RLS and its four policies, no Supabase grants', () => {
    const pk = new Map(
      rows<{ t: string; cols: string[] }>(`
        select c.relname t, (select array_agg(a.attname order by k.o) from unnest(x.conkey) with ordinality k(a, o)
                             join pg_attribute a on a.attrelid = x.conrelid and a.attnum = k.a) cols
        from pg_constraint x join pg_class c on c.oid = x.conrelid join pg_namespace n on n.oid = c.relnamespace
        where x.contype = 'p' and n.nspname = 'app'`).map((r) => [r.t, r.cols]),
    );
    const cols = new Map<string, Set<string>>();
    for (const r of rows<{ t: string; c: string }>(`select table_name t, column_name c from information_schema.columns where table_schema = 'app'`)) {
      if (!cols.has(r.t)) cols.set(r.t, new Set());
      cols.get(r.t)!.add(r.c);
    }
    const triggers = new Set(
      rows<{ x: string }>(`select c.relname || '.' || t.tgname x from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and not t.tgisinternal`).map((r) => r.x),
    );
    const rls = new Set(rows<{ t: string }>(`select relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and relrowsecurity`).map((r) => r.t));
    const policies = new Map<string, string[]>();
    for (const r of rows<{ t: string; p: string }>(`select tablename t, policyname p from pg_policies where schemaname = 'app' order by 2`)) {
      policies.set(r.t, [...(policies.get(r.t) ?? []), r.p]);
    }
    const grants = rows<{ t: string; g: string }>(
      `select table_name t, grantee g from information_schema.role_table_grants where table_schema in ('app', 'sync', 'private') and grantee in ('authenticated', 'anon', 'public')`,
    );
    assert.deepEqual(grants, [], 'Supabase roles have no table grants in app, sync or private');
    for (const t of OWNED_TABLES) {
      assert.deepEqual(pk.get(t.name), [...t.key], `${t.name}: primary key`);
      assert.equal(pk.get(t.name)![0], 'owner_id', `${t.name}: owner_id first`);
      assert.ok(cols.get(t.name)!.has('seq'), `${t.name}: seq`);
      assert.equal(cols.get(t.name)!.has('version'), !t.root, `${t.name}: version only on roots`);
      for (const trg of ['zz_sync_stamp', 'zz_sync_log', ...(t.root ? ['zy_sync_bump'] : [])]) assert.ok(triggers.has(`${t.name}.${trg}`), `${t.name}: ${trg}`);
      assert.equal(triggers.has(`${t.name}.a_sync_guard_columns`), t.writers != null, `${t.name}: column guard`);
      assert.ok(rls.has(t.name), `${t.name}: RLS`);
      assert.deepEqual(policies.get(t.name), ['own_delete', 'own_insert', 'own_read', 'own_update'], `${t.name}: policies`);
    }
    for (const t of tablesOfKind('server')) if (t !== 'accounts') assert.ok(rls.has(t) || !policies.has(t), `${t}: server table with policies has RLS`);
  });

  const fks = () =>
    rows<Fk>(`
      select n.nspname as schema, c.relname as tbl, rn.nspname as ref_schema, r.relname as ref,
             (select array_agg(a.attname order by k.o) from unnest(x.conkey) with ordinality k(a, o) join pg_attribute a on a.attrelid = x.conrelid and a.attnum = k.a) as cols,
             (select array_agg(a.attname order by k.o) from unnest(x.confkey) with ordinality k(a, o) join pg_attribute a on a.attrelid = x.confrelid and a.attnum = k.a) as ref_cols
      from pg_constraint x join pg_class c on c.oid = x.conrelid join pg_namespace n on n.oid = c.relnamespace
           join pg_class r on r.oid = x.confrelid join pg_namespace rn on rn.oid = r.relnamespace
      where x.contype = 'f' and n.nspname in ('app', 'sync', 'private')`);

  test('every foreign key between two owned tables includes the owner (owner_id or a generated *_owner_id)', () => {
    const generated = new Set(
      rows<{ x: string }>(`select table_name || '.' || column_name x from information_schema.columns where table_schema = 'app' and is_generated = 'ALWAYS'`).map((r) => r.x),
    );
    for (const fk of fks()) {
      if (fk.schema !== 'app' || fk.ref_schema !== 'app' || !registered.has(fk.tbl) || !registered.has(fk.ref)) continue;
      const owner = fk.cols.includes('owner_id') || fk.cols.some((c) => c.endsWith('_owner_id') && generated.has(`${fk.tbl}.${c}`));
      assert.ok(owner, `${fk.tbl} (${fk.cols}) -> ${fk.ref}: no owner column`);
    }
  });

  test('every foreign key to a table whose rows can be deleted has an index that finds the referencing rows', () => {
    // An index finds the rows referencing one parent when its leading columns are the FK's columns,
    // or a part of them that, through some FK of the child, names one row of that FK's parent (a unique
    // key there): then the rows it finds all hang off one aggregate node (one instance's sets, one
    // parent's children), a bounded group. A unique key of the child itself also qualifies. Lookups
    // (rows never deleted) and sync.tables (generated metadata) need none.
    const idx = rows<{ t: string; s: string; cols: string[]; uniq: boolean }>(`
      select c.relname t, n.nspname s, i.indisunique uniq,
             array(select a.attname from unnest(i.indkey::int2[]) with ordinality k(a, o) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.a order by k.o) cols
      from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('app', 'sync', 'private')`);
    const all = fks();
    const uniques = (s: string, t: string) => idx.filter((i) => i.s === s && i.t === t && i.uniq).map((i) => i.cols);
    const within = (lead: string[], cols: string[]) => lead.length > 0 && lead.every((c) => cols.includes(c));
    const namesOneParentRow = (fk: Fk, lead: string[]) =>
      all
        .filter((g) => g.schema === fk.schema && g.tbl === fk.tbl && within(lead, g.cols))
        .some((g) => {
          const onParent = lead.map((c) => g.ref_cols[g.cols.indexOf(c)]!);
          return uniques(g.ref_schema, g.ref).some((u) => u.every((c) => onParent.includes(c)));
        });
    const missing: string[] = [];
    for (const fk of all) {
      if (fk.ref_schema === 'app' && lookupTables.has(fk.ref)) continue;
      if (fk.ref_schema === 'sync' && fk.ref === 'tables') continue;
      const childUniques = uniques(fk.schema, fk.tbl);
      const found = idx
        .filter((i) => i.s === fk.schema && i.t === fk.tbl)
        .some((i) =>
          [...Array(i.cols.length).keys()].some((n) => {
            const lead = i.cols.slice(0, n + 1);
            if (!within(lead, fk.cols)) return false;
            return lead.length === fk.cols.length || namesOneParentRow(fk, lead) || childUniques.some((u) => u.every((c) => lead.includes(c)));
          }),
        );
      if (!found) missing.push(`${fk.schema}.${fk.tbl} (${fk.cols}) -> ${fk.ref}`);
    }
    assert.deepEqual(missing, []);
  });

  test('nutrient columns equal NUTRIENTS; m_* columns and metric bits equal METRICS', () => {
    const colsOf = (t: string) =>
      rows<{ c: string; ty: string }>(`select column_name c, data_type ty from information_schema.columns where table_schema = 'app' and table_name = '${t}' order by ordinal_position`);
    const nutrientIds = NUTRIENTS.map((n) => n.id);
    for (const t of ['food_revisions', 'food_entry_quick_values']) {
      const c = colsOf(t);
      const run = c.slice(c.findIndex((x) => x.c === nutrientIds[0]), c.findIndex((x) => x.c === 'seq'));
      assert.deepEqual(run.map((x) => x.c), nutrientIds, t);
      assert.ok(run.every((x) => x.ty === 'double precision'), t);
    }
    assert.deepEqual(
      rows<{ id: string; position: number; unit: string }>(`select id, position, unit from app.nutrients order by position`),
      NUTRIENTS.map((n, i) => ({ id: n.id, position: i, unit: n.unit })),
    );
    for (const t of ['template_sets', 'workout_sets']) {
      assert.deepEqual(colsOf(t).filter((x) => x.c.startsWith('m_')).map((x) => x.c), METRICS.map((m) => `m_${m.id}`), t);
    }
    assert.deepEqual(rows<{ id: string; bit: number }>(`select id, bit from app.metrics order by bit`), METRICS.map((m, bit) => ({ id: m.id, bit })));
  });

  test('every lookup equals its TS vocabulary, and audience_rules equals audienceAllows', () => {
    for (const l of lookups()) {
      const hasRetired = l.retire ? ' where retired_at is null' : '';
      const got = rows<Record<string, unknown>>(`select ${l.cols.join(', ')} from app.${l.table}${hasRetired}`).map((r) => JSON.stringify(l.cols.map((c) => r[c])));
      const want = l.rows.map((r) => JSON.stringify(r));
      assert.deepEqual(got.sort(), want.sort(), l.table);
    }
    const rules = rows<{ a: string; t: string; v: string; m: boolean; ok: boolean }>(
      `select audience a, viewer_tier t, account_visibility v, owner_minor m, allowed ok from app.audience_rules`,
    );
    assert.equal(rules.length, 48);
    for (const r of audienceRules()) {
      const row = rules.find((x) => x.a === r.audience && x.t === r.viewerTier && x.v === r.accountVisibility && x.m === r.ownerMinor);
      assert.equal(row?.ok, r.allowed, JSON.stringify(r));
    }
  });
});
