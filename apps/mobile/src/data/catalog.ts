/**
 * The device-wide catalogue `catalog.db` (ADR 0051, build spec §5.9), attached to each user's
 * database as `cat`. It holds catalogue-account rows only: the exercise catalogue (and foods once
 * phase 2 releases them), each domain at a release number. On first launch it is filled from the
 * release bundled with the app; afterwards `GET /v1/catalog/:domain?since=<rev>` deltas replace each
 * changed item whole (the parent row and all of its children). Features read it and never write it;
 * the engine applies releases. `cat.exercise_search` (FTS5) follows every release.
 *
 * Foods come from the food pack (ADR 0053): a read-only SQLite file in the app holding the food tables
 * of this layout, filled, at a release. A fresh catalogue copies them in (one INSERT … SELECT per
 * table), so 26,000 foods are not parsed from JSON; later releases arrive as deltas like exercises.
 * `cat.food_search` (words) and `cat.food_trigram` (letter trigrams, for spellings) follow every release.
 */
import {
  CATALOG_TABLES,
  CATALOGUE_ACCOUNT,
  exerciseAggregate,
  type CatalogDomain,
  type Exercise,
  type Rec,
} from '@swole/shared';
import { CATALOG_DDL, CATALOG_DB_TABLES, CATALOG_SCHEMA_HASH } from './mirror.gen';
import { upsertStored } from './rows';
import type { SqlDb, SqlValue } from './sqlite';

/** A catalogue release as the API sends it (exerciseReleaseSchema, generic over domains). */
export interface CatalogRelease {
  domain: CatalogDomain;
  rev: number;
  since: number;
  tables: Record<string, readonly Rec[]>;
}

const CAT_META = `CREATE TABLE IF NOT EXISTS cat._meta (key TEXT PRIMARY KEY, value TEXT)`;
const SEARCH = `CREATE VIRTUAL TABLE cat.exercise_search USING fts5(exercise_id UNINDEXED, name, aliases)`;
const FOOD_SEARCH = `CREATE VIRTUAL TABLE cat.food_search USING fts5(food_id UNINDEXED, name, aliases, tokenize = 'unicode61 remove_diacritics 2')`;
const FOOD_TRIGRAM = `CREATE VIRTUAL TABLE cat.food_trigram USING fts5(food_id UNINDEXED, text, tokenize = 'trigram')`;
const SEARCH_TABLES = ['exercise_search', 'food_search', 'food_trigram'];

/** A pack file bundled with the app (scripts/foods/build.ts writes it): its tables are catalogue tables of one domain. */
export interface CatalogPack {
  path: string;
}

const catMeta = (sql: SqlDb, key: string) => sql.getFirstSync<{ value: string | null }>('SELECT value FROM cat._meta WHERE key = ?', key)?.value ?? null;
const setCatMeta = (sql: SqlDb, key: string, value: string) =>
  sql.runSync('INSERT INTO cat._meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);

/** Each connection's catalogue releases, read once and kept by every release applied (screens ask on every render). */
const revs = new WeakMap<SqlDb, Map<CatalogDomain, number>>();

/** The release of a domain this device holds (0: none). */
export function catalogRev(sql: SqlDb, domain: CatalogDomain): number {
  let held = revs.get(sql);
  if (!held) revs.set(sql, (held = new Map()));
  let rev = held.get(domain);
  if (rev === undefined) held.set(domain, (rev = Number(catMeta(sql, `rev:${domain}`) ?? 0)));
  return rev;
}

/** Forgets what was kept (a transaction that applied a release rolled back): the next read asks the file. */
export const forgetCatalogRevs = (sql: SqlDb): void => void revs.delete(sql);

function setCatalogRev(sql: SqlDb, domain: CatalogDomain, rev: number): void {
  setCatMeta(sql, `rev:${domain}`, String(rev));
  revs.get(sql)?.set(domain, rev);
}

/** This device's id (registered with each sync client; survives switching accounts). */
export function deviceId(sql: SqlDb, uuid: () => string): string {
  const id = catMeta(sql, 'device_id');
  if (id) return id;
  const made = uuid();
  setCatMeta(sql, 'device_id', made);
  return made;
}

/**
 * Makes `cat` what this build expects (it must already be attached). A catalogue of another layout
 * is rebuilt; an empty one takes the bundled release. Returns the catalogue tables it filled.
 */
export function prepareCatalog(sql: SqlDb, bundled: () => readonly CatalogRelease[], packs: readonly CatalogPack[]): string[] {
  sql.execSync(CAT_META);
  if (catMeta(sql, 'schema_hash') === CATALOG_SCHEMA_HASH) return [];
  // SQLite attaches only outside a transaction: the packs are attached first, read inside it, detached after.
  packs.forEach((p, i) => sql.runSync(`ATTACH DATABASE ? AS pack${i}`, p.path));
  try {
    sql.execSync('BEGIN');
    try {
      for (const t of [...SEARCH_TABLES, ...[...CATALOG_DB_TABLES].reverse()]) sql.execSync(`DROP TABLE IF EXISTS cat."${t}"`);
      sql.runSync(`DELETE FROM cat._meta WHERE key LIKE 'rev:%'`);
      revs.delete(sql);
      for (const s of CATALOG_DDL) sql.execSync(s);
      for (const s of [SEARCH, FOOD_SEARCH, FOOD_TRIGRAM]) sql.execSync(s);
      for (const r of bundled()) applyRelease(sql, r);
      packs.forEach((_, i) => importPack(sql, `pack${i}`));
      setCatMeta(sql, 'schema_hash', CATALOG_SCHEMA_HASH);
      sql.execSync('COMMIT');
    } catch (e) {
      sql.execSync('ROLLBACK');
      forgetCatalogRevs(sql);
      throw e;
    }
  } finally {
    packs.forEach((_, i) => sql.execSync(`DETACH DATABASE pack${i}`));
  }
  return [...CATALOG_DB_TABLES];
}

/** Copies an attached pack's tables into the catalogue and indexes them for search. */
function importPack(sql: SqlDb, alias: string): void {
  const meta = Object.fromEntries(sql.getAllSync<{ key: string; value: string }>(`SELECT key, value FROM ${alias}.pack_meta`).map((m) => [m.key, m.value]));
  // The pack was built for this layout (the build checks it): another layout is a build fault.
  if (meta.schema_hash !== CATALOG_SCHEMA_HASH) throw new Error(`The ${meta.domain} pack was built for catalogue layout ${meta.schema_hash}, this app has ${CATALOG_SCHEMA_HASH}`);
  const domain = meta.domain as CatalogDomain;
  const { parent, children } = CATALOG_TABLES[domain];
  for (const t of [parent, ...children]) {
    // Stored columns only: generated ones (a catalogue reference's owner) are computed again.
    const cols = sql.getAllSync<{ name: string }>(`SELECT name FROM pragma_table_xinfo(?, 'cat') WHERE hidden = 0`, t).map((c) => `"${c.name}"`).join(', ');
    sql.execSync(`INSERT INTO cat."${t}" (${cols}) SELECT ${cols} FROM ${alias}."${t}"`);
  }
  if (domain === 'foods') indexFoods(sql, null);
  setCatalogRev(sql, domain, Number(meta.rev));
}

/** Rebuilds the food search rows of some foods (null: all). Archived foods are not searched. */
function indexFoods(sql: SqlDb, ids: readonly string[] | null): void {
  const where = ids ? `AND f.id IN (SELECT value FROM json_each(?))` : '';
  const params: SqlValue[] = ids ? [JSON.stringify(ids)] : [];
  if (ids) {
    sql.runSync('DELETE FROM cat.food_search WHERE food_id IN (SELECT value FROM json_each(?))', ...params);
    sql.runSync('DELETE FROM cat.food_trigram WHERE food_id IN (SELECT value FROM json_each(?))', ...params);
  }
  const rows = `SELECT f.id AS id, r.name AS name, coalesce((SELECT group_concat(a.alias, char(10)) FROM cat.food_aliases a WHERE a.owner_id = f.owner_id AND a.food_id = f.id), '') AS aliases
    FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
    WHERE f.archived_at IS NULL ${where}`;
  sql.runSync(`INSERT INTO cat.food_search (food_id, name, aliases) SELECT id, name, aliases FROM (${rows})`, ...params);
  sql.runSync(`INSERT INTO cat.food_trigram (food_id, text) SELECT id, name || char(10) || aliases FROM (${rows})`, ...params);
}

/**
 * Applies one release inside the caller's transaction: each changed item is replaced whole (its old
 * children go, the release's come in). Returns the tables it wrote. A release no newer than what
 * the device holds changes nothing.
 */
export function applyRelease(sql: SqlDb, r: CatalogRelease): string[] {
  const { parent, key, children } = CATALOG_TABLES[r.domain];
  if (r.rev <= catalogRev(sql, r.domain) && !(r.tables[parent]?.length ?? 0)) return [];
  const parents = r.tables[parent] ?? [];
  for (const p of parents) {
    for (const child of children) sql.runSync(`DELETE FROM cat."${child}" WHERE owner_id = ? AND "${key}" = ?`, CATALOGUE_ACCOUNT, p.id as SqlValue);
    upsertStored(sql, parent, p, 'cat');
  }
  for (const child of children) for (const row of r.tables[child] ?? []) upsertStored(sql, child, row, 'cat');
  if (r.domain === 'foods' && parents.length) indexFoods(sql, parents.map((p) => String(p.id)));
  if (r.domain === 'exercises') {
    for (const p of parents) {
      sql.runSync('DELETE FROM cat.exercise_search WHERE exercise_id = ?', p.id as SqlValue);
      const aliases = (r.tables.exercise_aliases ?? []).filter((a) => a.exercise_id === p.id).map((a) => String(a.alias));
      sql.runSync('INSERT INTO cat.exercise_search (exercise_id, name, aliases) VALUES (?, ?, ?)', p.id as SqlValue, p.name as SqlValue, aliases.join('\n'));
    }
  }
  setCatalogRev(sql, r.domain, Math.max(r.rev, catalogRev(sql, r.domain)));
  return parents.length ? [parent, ...children] : [];
}

// ── the bundled release ─────────────────────────────────────────────────────────────────────────

/** The exercise catalogue as the app bundles it (scripts/catalog/build.ts writes it). */
export interface BundledExercises {
  version: number;
  exercises: readonly Exercise[];
  /** Left the catalogue in an earlier release: kept, archived, so old workouts still name them. */
  retired?: readonly Exercise[];
}
/** Meaning-search vectors made for the bundled release (scripts/catalog/vectors.ts). */
export interface BundledVectors {
  model: string;
  version: number;
  rows: Readonly<Record<string, { scale: number; data: string; textHash: string }>>;
}

/**
 * The archive time a bundled retired exercise carries: the server stamps the seed's run time, which
 * the bundle can't know; the next release from the server brings the real one if the row changes.
 */
const BUNDLED_ARCHIVE_TIME = '1970-01-01T00:00:00.000Z';

/** The bundled exercise catalogue as release `version` since 0, in the API's row shape (the same rows the seed writes). */
export function bundledExerciseRelease(base: BundledExercises, vectors: BundledVectors | null): CatalogRelease {
  const tables: Record<string, Rec[]> = Object.fromEntries([CATALOG_TABLES.exercises.parent, ...CATALOG_TABLES.exercises.children].map((t) => [t, []]));
  const add = (doc: Exercise, retired: boolean) => {
    const rows = exerciseAggregate.toRows(CATALOGUE_ACCOUNT, doc, {});
    const e = rows.exercises![0]!;
    tables.exercises!.push({
      ...e,
      image_path: doc.imagePath,
      replaced_by_id: doc.replacedBy ?? null,
      catalog_rev: base.version,
      archived_at: retired ? BUNDLED_ARCHIVE_TIME : null,
      seq: 0,
      version: 0,
    });
    for (const [t, list] of Object.entries(rows)) if (t !== 'exercises') tables[t]!.push(...list.map((r) => ({ ...r, seq: 0 })));
    const v = vectors?.rows[doc.id];
    if (v && !retired) tables.exercise_search_vectors!.push({ owner_id: CATALOGUE_ACCOUNT, exercise_id: doc.id, model: vectors!.model, text_hash: v.textHash, scale: v.scale, data: v.data });
  };
  for (const d of base.exercises) add(d, false);
  for (const d of base.retired ?? []) add(d, true);
  return { domain: 'exercises', rev: base.version, since: 0, tables };
}
