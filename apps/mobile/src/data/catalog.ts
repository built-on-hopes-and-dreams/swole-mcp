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
import { keyColumns, toStored, upsertStored } from './rows';
import type { AsyncSqlDb, SqlDb, SqlValue } from './sqlite';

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

// ── preparing the catalogue ────────────────────────────────────────────────────────────────────
//
// A fresh catalogue (first launch, or a new layout) is made from what the app bundles: the exercise
// release (JSON) and the food pack (a SQLite file). That is some 24,000 rows and three search indexes,
// seconds of work on a phone, so it is done once per layout, on its own connection with the async API
// before anyone signs in (data/deviceCatalog.ts), never while a screen waits on the JS thread.
//
// The work is one list of steps, each one transaction that records itself done in `cat._meta`
// (`prepare:<layout>` = steps done), so a launch killed halfway goes on from the step it was on, and
// the catalogue counts as ready only once its last step wrote `schema_hash`. A domain's tables refer
// to each other (a food to its current revision), so the steps write with foreign keys off and the
// last step checks every reference at once. Steps yield their
// statements; an executor runs them on a synchronous connection (Node: tests, scripts) or an async
// one (the phone): the same steps either way.

/** A pack file bundled with the app (scripts/foods/build.ts writes it): its tables are catalogue tables of one domain. */
export interface CatalogPack {
  path: string;
  domain: CatalogDomain;
}

/** One statement of a step: a write, or a read whose rows go back to the step. */
export interface CatalogStatement {
  sql: string;
  params?: readonly SqlValue[];
  read?: true;
}

export interface CatalogStep {
  name: string;
  /** Files the step reads, attached before its transaction and detached after (SQLite attaches only outside one). */
  attach?: readonly { alias: string; path: string }[];
  statements: () => Generator<CatalogStatement, void, Rec[]>;
}

const PREPARED = `prepare:${CATALOG_SCHEMA_HASH}`;
/** Rows per statement when the bundled release is written: one JSON array each, so a step is a few statements, not thousands. */
const ROWS_PER_STATEMENT = 1000;

/**
 * What is left to make the catalogue this build's: null when it is (its `schema_hash` is this
 * build's), else the steps and how many of them a run cut short already did. `meta` is `cat._meta`.
 */
export function catalogWork(meta: ReadonlyMap<string, string>, bundled: () => readonly CatalogRelease[], packs: readonly CatalogPack[]): { steps: CatalogStep[]; done: number } | null {
  if (meta.get('schema_hash') === CATALOG_SCHEMA_HASH) return null;
  const steps: CatalogStep[] = [resetStep()];
  for (const r of bundled()) steps.push(...releaseSteps(r));
  packs.forEach((p, i) => steps.push(...packSteps(p, `pack${i}`)));
  steps.push({
    name: 'ready',
    *statements() {
      // Steps commit apart, so references are checked here, once, over the whole catalogue (the executors write with foreign keys off).
      const broken = yield { sql: 'PRAGMA cat.foreign_key_check', read: true };
      if (broken.length) throw new Error(`The catalogue's rows refer to rows it lacks: ${JSON.stringify(broken.slice(0, 5))}`);
      yield { sql: `DELETE FROM cat._meta WHERE key LIKE 'prepare:%'` };
      yield setMetaStatement('schema_hash', CATALOG_SCHEMA_HASH);
    },
  });
  // Every step but the last records itself done in its own transaction; the last clears the record.
  const marked = steps.map((s, i) => (i === steps.length - 1 ? s : markedDone(s, i + 1)));
  const done = Number(meta.get(PREPARED) ?? 0);
  return { steps: marked, done: Number.isInteger(done) && done > 0 && done < steps.length ? done : 0 };
}

/** The step with its last statement recording it done (`done` steps of the list are). */
function markedDone(step: CatalogStep, done: number): CatalogStep {
  return {
    ...step,
    *statements() {
      yield* step.statements();
      yield setMetaStatement(PREPARED, String(done));
    },
  };
}
export const READ_CAT_META: CatalogStatement = { sql: 'SELECT key, value FROM cat._meta', read: true };

const setMetaStatement = (key: string, value: string): CatalogStatement => ({
  sql: 'INSERT INTO cat._meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  params: [key, value],
});

/** Drops whatever layout was there and makes this build's, empty (the device id in `_meta` stays). */
function resetStep(): CatalogStep {
  return {
    name: 'layout',
    *statements() {
      for (const t of [...SEARCH_TABLES, ...[...CATALOG_DB_TABLES].reverse()]) yield { sql: `DROP TABLE IF EXISTS cat."${t}"` };
      yield { sql: `DELETE FROM cat._meta WHERE key = 'schema_hash' OR key LIKE 'rev:%' OR (key LIKE 'prepare:%' AND key <> ?)`, params: [PREPARED] };
      for (const s of CATALOG_DDL) yield { sql: s };
      for (const s of [SEARCH, FOOD_SEARCH, FOOD_TRIGRAM]) yield { sql: s };
    },
  };
}

/** A bundled release, one step per table, then its search index and its release number: what applyRelease writes, in a few statements. */
function releaseSteps(r: CatalogRelease): CatalogStep[] {
  const { parent, children } = CATALOG_TABLES[r.domain];
  const tables = [parent, ...children].filter((t) => (r.tables[t]?.length ?? 0) > 0);
  return [
    ...tables.map((t) => ({ name: `${r.domain}:${t}`, statements: () => upsertRows(t, r.tables[t]!) })),
    {
      name: `${r.domain}:search`,
      *statements() {
        if (r.domain === 'exercises') yield* indexExercisesStatements();
        else yield* indexFoodsStatements();
        yield setMetaStatement(`rev:${r.domain}`, String(r.rev));
      },
    },
  ];
}

/** Rows written as applyRelease's upsertStored writes them, ROWS_PER_STATEMENT at a time (rows naming the same columns share a statement). */
function* upsertRows(t: string, rows: readonly Rec[]): Generator<CatalogStatement, void, Rec[]> {
  const key = keyColumns(t);
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    const groups = new Map<string, { cols: string[]; values: SqlValue[][] }>();
    for (const row of rows.slice(i, i + ROWS_PER_STATEMENT)) {
      const s = toStored(t, row);
      const cols = Object.keys(s);
      const sig = cols.join(',');
      let g = groups.get(sig);
      if (!g) groups.set(sig, (g = { cols, values: [] }));
      g.values.push(cols.map((c) => s[c] as SqlValue));
    }
    for (const { cols, values } of groups.values()) {
      const rest = cols.filter((c) => !key.includes(c));
      yield {
        sql:
          `INSERT INTO cat."${t}" (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${cols.map((_, j) => `json_extract(value, '$[${j}]')`).join(', ')} FROM json_each(?) WHERE true` +
          ` ON CONFLICT (${key.map((c) => `"${c}"`).join(', ')}) DO ${rest.length ? `UPDATE SET ${rest.map((c) => `"${c}" = excluded."${c}"`).join(', ')}` : 'NOTHING'}`,
        params: [JSON.stringify(values)],
      };
    }
  }
}

/** The exercise search rows of every exercise (applyRelease's, for all at once). */
function* indexExercisesStatements(): Generator<CatalogStatement, void, Rec[]> {
  yield { sql: 'DELETE FROM cat.exercise_search' };
  yield {
    sql: `INSERT INTO cat.exercise_search (exercise_id, name, aliases)
      SELECT e.id, e.name, coalesce((SELECT group_concat(a.alias, char(10)) FROM cat.exercise_aliases a WHERE a.exercise_id = e.id), '') FROM cat.exercises e`,
  };
}

/** A pack copied in: one step per table (the first checks the pack is this layout's), then its search indexes and release number. */
function packSteps(p: CatalogPack, alias: string): CatalogStep[] {
  const { parent, children } = CATALOG_TABLES[p.domain];
  const attach = [{ alias, path: p.path }];
  const tables = [parent, ...children];
  return [
    ...tables.map((t, i) => ({
      name: `${p.domain}:${t}`,
      attach,
      *statements(): Generator<CatalogStatement, void, Rec[]> {
        if (i === 0) {
          const meta = Object.fromEntries((yield { sql: `SELECT key, value FROM ${alias}.pack_meta`, read: true }).map((m) => [m.key, m.value]));
          // The pack was built for this layout (the build checks it): another layout, or another domain, is a build fault.
          if (meta.schema_hash !== CATALOG_SCHEMA_HASH) throw new Error(`The ${String(meta.domain)} pack was built for catalogue layout ${String(meta.schema_hash)}, this app has ${CATALOG_SCHEMA_HASH}`);
          if (meta.domain !== p.domain) throw new Error(`The pack at ${p.path} holds ${String(meta.domain)}, not ${p.domain}`);
        }
        // Stored columns only: generated ones (a catalogue reference's owner) are computed again.
        const cols = (yield { sql: `SELECT name FROM pragma_table_xinfo(?, 'cat') WHERE hidden = 0`, params: [t], read: true }).map((c) => `"${String(c.name)}"`).join(', ');
        yield { sql: `INSERT INTO cat."${t}" (${cols}) SELECT ${cols} FROM ${alias}."${t}"` };
      },
    })),
    {
      name: `${p.domain}:search`,
      attach,
      *statements(): Generator<CatalogStatement, void, Rec[]> {
        const [rev] = yield { sql: `SELECT value FROM ${alias}.pack_meta WHERE key = 'rev'`, read: true };
        if (p.domain === 'foods') yield* indexFoodsStatements();
        else yield* indexExercisesStatements();
        yield setMetaStatement(`rev:${p.domain}`, String(Number(rev?.value)));
      },
    },
  ];
}

function* indexFoodsStatements(): Generator<CatalogStatement, void, Rec[]> {
  yield { sql: 'DELETE FROM cat.food_search' };
  yield { sql: 'DELETE FROM cat.food_trigram' };
  yield { sql: `INSERT INTO cat.food_search (food_id, name, aliases) SELECT id, name, aliases FROM (${foodSearchRows('')})` };
  yield { sql: `INSERT INTO cat.food_trigram (food_id, text) SELECT id, name || char(10) || aliases FROM (${foodSearchRows('')})` };
}

/**
 * Runs the steps left on a synchronous connection with `cat` attached (Node: tests and scripts; the
 * phone uses prepareCatalogAsync, the same steps). Returns the catalogue tables it filled ([] when the
 * catalogue was this build's already).
 */
export function prepareCatalogSync(sql: SqlDb, bundled: () => readonly CatalogRelease[], packs: readonly CatalogPack[]): string[] {
  sql.execSync(CAT_META);
  const meta = new Map(sql.getAllSync<{ key: string; value: string }>(READ_CAT_META.sql).map((m) => [m.key, m.value]));
  const work = catalogWork(meta, bundled, packs);
  if (!work) return [];
  const run = (s: CatalogStatement): Rec[] => {
    if (s.read) return sql.getAllSync<Rec>(s.sql, ...(s.params ?? []));
    sql.runSync(s.sql, ...(s.params ?? []));
    return [];
  };
  const fk = sql.getFirstSync<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys ?? 0;
  sql.execSync('PRAGMA foreign_keys = OFF');
  try {
    for (const step of work.steps.slice(work.done)) runStepSync(sql, step, run);
  } finally {
    sql.execSync(`PRAGMA foreign_keys = ${fk ? 'ON' : 'OFF'}`);
  }
  return [...CATALOG_DB_TABLES];
}

function runStepSync(sql: SqlDb, step: CatalogStep, run: (s: CatalogStatement) => Rec[]): void {
  for (const a of step.attach ?? []) sql.runSync(`ATTACH DATABASE ? AS ${a.alias}`, a.path);
  try {
    sql.execSync('BEGIN');
    try {
      const g = step.statements();
      for (let r = g.next([]); !r.done; r = g.next(run(r.value)));
      sql.execSync('COMMIT');
    } catch (e) {
      sql.execSync('ROLLBACK');
      throw e;
    }
  } finally {
    forgetCatalogRevs(sql);
    for (const a of step.attach ?? []) sql.execSync(`DETACH DATABASE ${a.alias}`);
  }
}

/**
 * The same steps with expo-sqlite's async API (the phone): each statement runs on the module's
 * thread and the JS thread only builds the next batch, so screens keep drawing. `db` has `cat`
 * attached and nothing else uses it meanwhile. `packs` is asked for only when there is work. Hears
 * each step done (`done` of `total`).
 */
export async function prepareCatalogAsync(
  db: AsyncSqlDb,
  bundled: () => readonly CatalogRelease[],
  packs: () => Promise<readonly CatalogPack[]>,
  progress: (p: { done: number; total: number; step: string }) => void = () => {},
): Promise<string[]> {
  await db.execAsync(CAT_META);
  const meta = new Map((await db.getAllAsync<{ key: string; value: string }>(READ_CAT_META.sql)).map((m) => [m.key, m.value]));
  if (meta.get('schema_hash') === CATALOG_SCHEMA_HASH) return [];
  // Only now are the bundled files read: a made catalogue never needs them.
  const work = catalogWork(meta, bundled, await packs())!;
  const run = async (s: CatalogStatement): Promise<Rec[]> => {
    if (s.read) return db.getAllAsync<Rec>(s.sql, ...(s.params ?? []));
    await db.runAsync(s.sql, ...(s.params ?? []));
    return [];
  };
  const total = work.steps.length;
  progress({ done: work.done, total, step: work.steps[work.done]!.name });
  const fk = (await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys'))?.foreign_keys ?? 0;
  await db.execAsync('PRAGMA foreign_keys = OFF');
  try {
    for (let i = work.done; i < total; i++) await runStepAsync(db, work.steps[i]!, run, () => progress({ done: i + 1, total, step: work.steps[i]!.name }));
  } finally {
    await db.execAsync(`PRAGMA foreign_keys = ${fk ? 'ON' : 'OFF'}`);
  }
  return [...CATALOG_DB_TABLES];
}

async function runStepAsync(db: AsyncSqlDb, step: CatalogStep, run: (s: CatalogStatement) => Promise<Rec[]>, heard: () => void): Promise<void> {
  for (const a of step.attach ?? []) await db.runAsync(`ATTACH DATABASE ? AS ${a.alias}`, a.path);
  try {
    await db.execAsync('BEGIN');
    try {
      const g = step.statements();
      for (let r = g.next([]); !r.done; r = g.next(await run(r.value)));
      await db.execAsync('COMMIT');
    } catch (e) {
      await db.execAsync('ROLLBACK');
      throw e;
    }
  } finally {
    for (const a of step.attach ?? []) await db.execAsync(`DETACH DATABASE ${a.alias}`);
  }
  heard();
}

/** Whether `cat` is this build's catalogue, made to the end (a user's file opens only over one). */
export function catalogReady(sql: SqlDb): boolean {
  return catMeta(sql, 'schema_hash') === CATALOG_SCHEMA_HASH;
}

/** The food search rows (archived foods are not searched), of the foods `where` picks ('' for all). */
const foodSearchRows = (where: string) => `SELECT f.id AS id, r.name AS name, coalesce((SELECT group_concat(a.alias, char(10)) FROM cat.food_aliases a WHERE a.owner_id = f.owner_id AND a.food_id = f.id), '') AS aliases
    FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
    WHERE f.archived_at IS NULL ${where}`;

/** Rebuilds the food search rows of these foods (a release's changed items). */
function indexFoods(sql: SqlDb, ids: readonly string[]): void {
  const where = `AND f.id IN (SELECT value FROM json_each(?))`;
  const list = JSON.stringify(ids);
  sql.runSync('DELETE FROM cat.food_search WHERE food_id IN (SELECT value FROM json_each(?))', list);
  sql.runSync('DELETE FROM cat.food_trigram WHERE food_id IN (SELECT value FROM json_each(?))', list);
  sql.runSync(`INSERT INTO cat.food_search (food_id, name, aliases) SELECT id, name, aliases FROM (${foodSearchRows(where)})`, list);
  sql.runSync(`INSERT INTO cat.food_trigram (food_id, text) SELECT id, name || char(10) || aliases FROM (${foodSearchRows(where)})`, list);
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
